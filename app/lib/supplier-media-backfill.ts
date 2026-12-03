import type { D1Database, R2Bucket } from "../../types/cloudflare-runtime";
import { collectSupplierMediaSources } from "./supplier-media-candidate-archive.ts";
import { SUPPLIER_MEDIA_OBJECT_PREFIX } from "./supplier-media-identity.ts";
import { archiveSupplierMedia } from "./supplier-media-store.ts";

const STATE_KEY = `${SUPPLIER_MEDIA_OBJECT_PREFIX}operations/spa-backfill.json`;
const READY_KEY = `${SUPPLIER_MEDIA_OBJECT_PREFIX}operations/spa-ready.json`;
export type SupplierMediaBackfillState = { version: 1; inventorySha256: string; catalogGeneration?: string; total: number; cursor: number; status: "running" | "complete" | "blocked"; failures: Array<{ source: string; code: string }>; updatedAt: string };
type BackfillOptions = { fetchImpl?: typeof fetch; limit?: number; retryBlocked?: boolean };

async function digest(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function readSupplierMediaBackfillState(bucket: R2Bucket): Promise<SupplierMediaBackfillState | null> {
  const object = await bucket.get(STATE_KEY);
  if (!object || object.size > 64_000) return null;
  try {
    const state = JSON.parse(await object.text()) as SupplierMediaBackfillState;
    return state.version === 1 && /^[a-f0-9]{64}$/.test(state.inventorySha256)
      && Number.isSafeInteger(state.total) && Number.isSafeInteger(state.cursor)
      && ["running", "complete", "blocked"].includes(state.status) && Array.isArray(state.failures) ? state : null;
  } catch { return null; }
}

async function writeState(bucket: R2Bucket, state: SupplierMediaBackfillState) {
  await bucket.put(STATE_KEY, JSON.stringify(state), { httpMetadata: { contentType: "application/json" }, customMetadata: { inventorySha256: state.inventorySha256, status: state.status } });
}

async function applyBackfill(sources: string[], bucket: R2Bucket, existing: SupplierMediaBackfillState | null,
  input: BackfillOptions, catalogGeneration?: string) {
  const inventorySha256 = await digest(sources.join("\n"));
  let state: SupplierMediaBackfillState = existing && existing.inventorySha256 === inventorySha256
    ? existing
    : { version: 1, inventorySha256, total: sources.length, cursor: 0, status: "running", failures: [], updatedAt: new Date().toISOString() };
  if (state.status === "complete" || state.status === "blocked" && !input.retryBlocked) {
    if (catalogGeneration && state.catalogGeneration !== catalogGeneration) {
      state = { ...state, catalogGeneration };
      await writeState(bucket, state);
    }
    return state;
  }
  if (state.status === "blocked") state = { ...state, status: "running" };
  const limit = Math.max(1, Math.min(32, input.limit || 20));
  const retrySources = state.cursor >= sources.length && state.failures.length
    ? state.failures.map((failure) => failure.source)
    : null;
  const end = retrySources ? state.cursor : Math.min(sources.length, state.cursor + limit);
  const selected = (retrySources || sources.slice(state.cursor, end)).slice(0, limit);
  const failures: SupplierMediaBackfillState["failures"] = [];
  // A verified image can be 12 MB before the storage API makes its copy.
  for (const source of selected) {
    try { await archiveSupplierMedia(source, bucket, input.fetchImpl); }
    catch (error) { failures.push({ source, code: error instanceof Error && /^[a-z0-9_]{3,100}$/.test(error.message) ? error.message : "supplier_media_backfill_failed" }); }
  }
  const attempted = new Set(selected);
  const retainedFailures = state.failures.filter((failure) => !attempted.has(failure.source));
  const nextFailures = [...retainedFailures, ...failures];
  const nextCursor = retrySources ? state.cursor : end;
  state = {
    ...state,
    catalogGeneration,
    cursor: nextCursor,
    status: nextCursor < sources.length ? "running" : nextFailures.length ? "blocked" : "complete",
    failures: nextFailures,
    updatedAt: new Date().toISOString(),
  };
  await writeState(bucket, state);
  if (state.status === "complete") await bucket.put(READY_KEY, JSON.stringify({ version: 1, inventorySha256, total: sources.length, completedAt: state.updatedAt }), {
    httpMetadata: { contentType: "application/json" }, customMetadata: { inventorySha256, total: String(sources.length) },
  });
  return state;
}

export async function runSupplierMediaBackfill(entries: unknown, bucket: R2Bucket, input: BackfillOptions = {}) {
  const sources = [...collectSupplierMediaSources({ summary: { rooms: entries } })].sort();
  return applyBackfill(sources, bucket, await readSupplierMediaBackfillState(bucket), input);
}

export async function runScheduledSpaMediaBackfill(db: D1Database, bucket: R2Bucket, loadBaseline: () => Promise<unknown>) {
  const [accepted, existing] = await Promise.all([
    db.prepare("SELECT active_run_id AS activeRunId, active_count AS activeCount FROM supplier_catalog_state WHERE world = 'spa'")
      .first<{ activeRunId: string | null; activeCount: number }>(),
    readSupplierMediaBackfillState(bucket),
  ]);
  const generation = accepted?.activeRunId;
  if (!generation || !accepted?.activeCount) return runSupplierMediaBackfill(await loadBaseline(), bucket, { limit: 8 });
  if (existing && existing.catalogGeneration === generation && existing.status !== "running") return existing;

  // Pin the accepted generation and collect only URLs across pages. Retaining
  // all the spa, package and review records through the hash wastes the heap.
  const sources = new Set<string>();
  let seen = 0;
  let lastId = 0;
  while (seen < accepted.activeCount) {
    const page = await db.prepare(`SELECT supplier_id AS supplierId, summary_json AS summaryJson, detail_json AS detailJson
      FROM supplier_catalog_entries WHERE world = 'spa' AND run_id = ? AND supplier_id > ? ORDER BY supplier_id LIMIT 8`)
      .bind(generation, lastId).all<{ supplierId: number; summaryJson: string; detailJson: string | null }>();
    if (!page.results.length) throw new Error("catalog_active_generation_incomplete");
    for (const row of page.results) {
      collectSupplierMediaSources({ summary: JSON.parse(row.summaryJson), detail: row.detailJson ? JSON.parse(row.detailJson) : null }, sources);
      lastId = row.supplierId;
    }
    seen += page.results.length;
  }
  if (seen !== accepted.activeCount) throw new Error("catalog_active_generation_incomplete");
  return applyBackfill([...sources].sort(), bucket, existing, { limit: 8 }, generation);
}

export const supplierMediaBackfillStateKey = STATE_KEY;
export const supplierMediaReadyKey = READY_KEY;

