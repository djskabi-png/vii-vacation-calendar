import type { D1Database } from "../../types/cloudflare-runtime";
import { getRequestExecutionContext } from "vinext/shims/request-context";
import type { requestStageTiming } from "./request-stage-timing.ts";

export type DiscoveryCacheResult<T> = { value: T; cache: { status: "fresh" | "refreshed" | "stale"; checkedAt: string } };
export class DiscoverySnapshotMissingError extends Error {
  readonly code = "discovery_snapshot_missing";
  constructor() { super("discovery_unavailable"); this.name = "DiscoverySnapshotMissingError"; }
}
type Options<T> = { key: readonly unknown[]; load: (previous?: T) => Promise<T>; db?: D1Database | null; now?: () => number; validate?: (value: unknown) => boolean; policy?: { freshMs: number; staleMs: number }; waitForRefresh?: boolean; deferCleanup?: boolean; requireDurable?: boolean; keepHomeSnapshot?: boolean; timing?: ReturnType<typeof requestStageTiming> };
type Row = { payload: string | null; checked_at: number; stale_until: number; retry_after: number; lease_until: number };
const TABLE = "vii_discovery_offer_cache_v1";
const FRESH = 900_000, STALE = 86_400_000, COOLDOWN = 120_000, LEASE = 60_000, MAX_BYTES = 1_048_576;
const retained = "(stale_until > ? AND (stale_until - checked_at > ? OR home_snapshot_until > ?))";
const memory = new Map<string, Row>();
const flights = new WeakMap<D1Database, Map<string, Promise<DiscoveryCacheResult<unknown>>>>();
const localFlights = new Map<string, Promise<DiscoveryCacheResult<unknown>>>();
function policy<T>(options: Options<T>) {
  const value = options.policy ?? { freshMs: FRESH, staleMs: STALE };
  if (!Number.isSafeInteger(value.freshMs) || value.freshMs < 1 || !Number.isSafeInteger(value.staleMs)
    || value.staleMs < value.freshMs || value.staleMs > 30 * 86_400_000) return unavailable();
  return value;
}

function unavailable(): never { throw new Error("discovery_unavailable"); }
function result<T>(value: T, row: Row, status: "fresh" | "refreshed" | "stale"): DiscoveryCacheResult<T> {
  return { value: structuredClone(value), cache: { status, checkedAt: new Date(row.checked_at).toISOString() } };
}
function parse<T>(row: Row | null | undefined, options: Options<T>, now: number): T | undefined {
  const selected = policy(options);
  if (!row?.payload || row.checked_at > now || row.stale_until <= now || row.checked_at + selected.staleMs <= now || row.payload.length > MAX_BYTES) return undefined;
  try { const value = JSON.parse(row.payload); return value !== null && (!options.validate || options.validate(value)) ? value as T : undefined; } catch { return undefined; }
}
function payload<T>(value: T, options: Options<T>) {
  if (value === null || value === undefined || options.validate && !options.validate(value)) return unavailable();
  const encoded = JSON.stringify(value);
  if (!encoded || new TextEncoder().encode(encoded).length > MAX_BYTES) return unavailable();
  return encoded;
}
export async function discoveryCacheIdentity(key: readonly unknown[]) {
  const encoded = JSON.stringify(["discovery", 2, key]);
  if (encoded.length > 4096) return unavailable();
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded))), n => n.toString(16).padStart(2, "0")).join("");
}
function remember(key: string, row: Row) {
  memory.delete(key); memory.set(key, row);
  while (memory.size > 16) memory.delete(memory.keys().next().value!);
}
async function read(db: D1Database, key: string) {
  return db.prepare(`SELECT payload, checked_at, stale_until, retry_after, lease_until FROM ${TABLE} WHERE cache_key = ?`).bind(key).first<Row>();
}

export async function readDiscoveryObservations(db: D1Database, keys: readonly string[]) {
  const ids = [...new Set(keys)];
  if (!ids.length) return new Map<string, Omit<Row, "payload">>();
  const result = await db.prepare(`SELECT cache_key, checked_at, stale_until, retry_after, lease_until
    FROM ${TABLE} WHERE cache_key IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<Omit<Row, "payload"> & { cache_key: string }>();
  if (!result.success) throw new Error("discovery_observations_unavailable");
  return new Map(result.results.map(row => [row.cache_key, row]));
}

export async function retainHomeDiscoverySnapshots(db: D1Database, keys: readonly string[], now: number) {
  for (let index = 0; index < keys.length; index += 90) {
    const batch = keys.slice(index, index + 90);
    await db.prepare(`UPDATE ${TABLE} SET home_snapshot_until = stale_until
      WHERE cache_key IN (${batch.map(() => "?").join(",")})
        AND payload IS NOT NULL AND checked_at > 0 AND stale_until > ? AND home_snapshot_until < stale_until`)
      .bind(...batch, now).run();
  }
}

export async function readAvailableDiscoveryValues<T>(
  db: D1Database, keys: readonly string[],
  options: Pick<Options<T>, "policy" | "validate">, now = Date.now(),
) {
  const queries = [];
  for (let index = 0; index < keys.length; index += 90) {
    const chunk = keys.slice(index, index + 90);
    queries.push(db.prepare(`SELECT cache_key AS key, payload, checked_at, stale_until, retry_after, lease_until
      FROM ${TABLE} WHERE cache_key IN (${chunk.map(() => "?").join(", ")}) AND stale_until > ?`).bind(...chunk, now));
  }
  const values = new Map<string, T>();
  if (!queries.length) return values;
  const readOptions: Options<T> = { ...options, key: keys, load: async () => unavailable() };
  const results = await db.batch<Row & { key: string }>(queries);
  for (const query of results) {
    if (!query.success) throw new Error("discovery_cache_read_failed");
    for (const row of query.results) {
      const value = parse(row, readOptions, now);
      if (value !== undefined) values.set(row.key, value);
    }
  }
  return values;
}
async function localRead<T>(key: string, options: Options<T>): Promise<DiscoveryCacheResult<T>> {
  const clock = options.now ?? Date.now, now = clock(), row = memory.get(key);
  const value = parse(row, options, now);
  if (value !== undefined && row && now < row.checked_at + policy(options).freshMs) return result(value, row, "fresh");
  if (row && now < row.retry_after) return value !== undefined ? result(value, row, "stale") : unavailable();
  try {
    const fresh = await options.load(value), checked = clock();
    const next = { payload: payload(fresh, options), checked_at: checked, stale_until: checked + policy(options).staleMs, retry_after: 0, lease_until: 0 };
    remember(key, next); return result(fresh, next, "refreshed");
  } catch {
    const failed = { ...(row ?? { payload: null, checked_at: 0, stale_until: 0, lease_until: 0 }), retry_after: clock() + COOLDOWN };
    remember(key, failed);
    const previous = parse(failed, options, clock());
    return previous !== undefined ? result(previous, failed, "stale") : unavailable();
  }
}
async function durableRead<T>(db: D1Database, key: string, options: Options<T>): Promise<DiscoveryCacheResult<T>> {
  const clock = options.now ?? Date.now;
  const measure = options.timing?.measure ?? ((_name, work) => work());
  let row = await measure("availability_cache_read", () => read(db, key));
  let now = clock(), value = parse(row, options, now);
  if (row && value !== undefined && now < row.checked_at + policy(options).freshMs) return result(value, row, "fresh");
  if (row && now < row.retry_after) return value !== undefined ? result(value, row, "stale") : unavailable();
  const token = crypto.randomUUID();
  const claimed = await measure("availability_cache_lease", async () => {
    if (row) {
      const leased = await db.prepare(`UPDATE ${TABLE} SET lease_until = ?, lease_token = ? WHERE cache_key = ? AND lease_until <= ? AND retry_after <= ? AND checked_at = ?`).bind(now + LEASE, token, key, now, now, row.checked_at).run();
      return Boolean(leased.meta.changes);
    }
    // Count every row against the cap, including active leases. Evict only
    // unlocked rows, least valuable first, then insert the already leased key
    // in the same transaction. A concurrent admission of this key makes both
    // statements a no-op, so the other caller can wait for its result.
    const [, inserted] = await measure("availability_cache_admission", () => db.batch([
      db.prepare(`DELETE FROM ${TABLE}
        WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE cache_key = ?)
        AND cache_key IN (SELECT cache_key FROM ${TABLE} WHERE lease_until <= ?
          ORDER BY ${retained} ASC, checked_at ASC, cache_key DESC
          LIMIT (SELECT CASE WHEN COUNT(*) >= 512 THEN COUNT(*) - 511 ELSE 0 END FROM ${TABLE}))`).bind(key, now, now, STALE, now),
      db.prepare(`INSERT OR IGNORE INTO ${TABLE} (cache_key, lease_until, lease_token)
        SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM ${TABLE}) < 512`).bind(key, now + LEASE, token),
    ]));
    return Boolean(inserted.meta.changes);
  });
  if (!claimed) {
    if (row && value !== undefined) return result(value, row, "stale");
    return measure("availability_cache_wait", async () => {
      for (const delay of [100, 200, 400, 800, 1600, 3200, 6400, 6400]) {
        row = await read(db, key); now = clock(); value = parse(row, options, now);
        if (row && value !== undefined) return result(value, row, now < row.checked_at + policy(options).freshMs ? "fresh" : "stale");
        if (!row || row.retry_after > now || row.lease_until <= now) return unavailable();
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      return unavailable();
    });
  }
  const context = getRequestExecutionContext();
  const refresh = async (): Promise<DiscoveryCacheResult<T>> => { try {
    const fresh = await options.load(value), checked = clock(), encoded = payload(fresh, options);
    const staleUntil = checked + policy(options).staleMs;
    // Home's scheduled refresh can protect its accepted row from churn.
    // The protection expires no later than the offer's own freshness.
    const saved = await measure("availability_cache_write", () => db.prepare(`UPDATE ${TABLE}
      SET payload = ?, checked_at = ?, stale_until = ?, retry_after = 0, lease_until = 0, lease_token = NULL,
        home_snapshot_until = CASE WHEN ? = 1 THEN ? ELSE MIN(home_snapshot_until, ?) END
      WHERE cache_key = ? AND lease_token = ?`).bind(encoded, checked, staleUntil, options.keepHomeSnapshot ? 1 : 0, staleUntil, staleUntil, key, token).run());
    if (!saved.meta.changes) {
      const current = await read(db, key), currentValue = parse(current, options, clock());
      return current && currentValue !== undefined ? result(currentValue, current, "fresh") : unavailable();
    }
    const cleanup = db.prepare(`DELETE FROM ${TABLE} WHERE cache_key IN (SELECT cache_key FROM ${TABLE}
      WHERE lease_until <= ? ORDER BY ${retained} DESC, checked_at DESC, cache_key LIMIT 512 OFFSET 512)`).bind(checked, checked, STALE, checked).run().catch(() => {});
    // Admission remains synchronous. After writing a verified quote, pruning
    // the table is housekeeping and need not delay an exact search response.
    if (options.deferCleanup && context) context.waitUntil(cleanup);
    else await cleanup;
    return result(fresh, { payload: encoded, checked_at: checked, stale_until: staleUntil, retry_after: 0, lease_until: 0 }, "refreshed");
  } catch {
    await db.prepare(`UPDATE ${TABLE} SET retry_after = ?, lease_until = 0, lease_token = NULL WHERE cache_key = ? AND lease_token = ?`).bind(clock() + COOLDOWN, key, token).run().catch(() => {});
    const current = await read(db, key), previous = parse(current, options, clock());
    return current && previous !== undefined ? result(previous, current, "stale") : unavailable();
  } };
  if (row && value !== undefined && context && !options.waitForRefresh) {
    context.waitUntil(refresh().catch(() => {}));
    return result(value, row, "stale");
  }
  return refresh();
}
export async function cachedDiscovery<T>(options: Options<T>): Promise<DiscoveryCacheResult<T>> {
  policy(options);
  const key = await discoveryCacheIdentity(options.key), db = options.db;
  let group = db ? flights.get(db) : localFlights;
  if (!group) { group = new Map(); flights.set(db!, group); }
  const pending = group.get(key);
  if (pending) return structuredClone(await pending) as DiscoveryCacheResult<T>;
  const operation = db ? durableRead(db, key, options).catch((error: unknown) => {
    // A transient cache-infrastructure failure must not prevent the underlying
    // discovery check. Expected provider/cooldown failures already collapse to
    // discovery_unavailable and must not be retried through the local path.
    if (options.requireDurable || error instanceof Error && error.message === "discovery_unavailable") throw error;
    return localRead(key, options);
  }) : localRead(key, options);
  group.set(key, operation as Promise<DiscoveryCacheResult<unknown>>);
  try { return await operation; } finally { if (group.get(key) === operation) group.delete(key); }
}

/** Read the last accepted discovery value without ever calling its provider. */
export async function readCachedDiscovery<T>(options: Omit<Options<T>, "load">): Promise<DiscoveryCacheResult<T>> {
  const selectedPolicy = policy({ ...options, load: async () => unavailable() });
  const key = await discoveryCacheIdentity(options.key);
  const now = (options.now ?? Date.now)();
  const row = options.db ? await read(options.db, key) : memory.get(key);
  const value = parse(row, { ...options, load: async () => unavailable() }, now);
  if (!row || value === undefined) throw new DiscoverySnapshotMissingError();
  return result(value, row, now < row.checked_at + selectedPolicy.freshMs ? "fresh" : "stale");
}
