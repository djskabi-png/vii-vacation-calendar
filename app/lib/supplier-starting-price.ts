import type { D1Database } from "../../types/cloudflare-runtime";
import { readSupplierCatalogState, readSupplierCatalogSummaries } from "./supplier-catalog-store.ts";
import { firstDealDate } from "./deal-clock.ts";
import { liveSupplierSearch } from "./vii-live-search.ts";

/** Catalog advertising prices are not a quote or evidence of availability. */
export type SeasonalStartingPrices = { startPriceWinter?: number; startPriceSummer?: number; sampledNightlyPrice?: number };
export type StartingPriceWorld = "vacations" | "events";
export type StartingPriceMap = Record<string, SeasonalStartingPrices>;

function positive(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

export function startingPriceFields(value: unknown): SeasonalStartingPrices {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    ...(positive(row.startPriceWinter) ? { startPriceWinter: row.startPriceWinter } : {}),
    ...(positive(row.startPriceSummer) ? { startPriceSummer: row.startPriceSummer } : {}),
  };
}

export function supplierStartingPrice(value: unknown): number | null {
  const prices = Object.values(startingPriceFields(value));
  if (prices.length) return Math.min(...prices);
  const sampled = (value as SeasonalStartingPrices | null | undefined)?.sampledNightlyPrice;
  return positive(sampled) ? sampled : null;
}

/** One read per stay length, restricted to published places with online prices
 * but no explicit price floor. The result advertises an observed nightly rate. */
export async function sampleVacationStartingPrices(ids: readonly number[], token: string, now = new Date(), fetcher = fetch): Promise<StartingPriceMap> {
  if (!ids.length) return {};
  if (!token) throw new Error("starting_prices_unavailable");
  const start = Date.parse(firstDealDate(now) + "T00:00:00Z");
  const dateAt = (day: number) => new Date(start + day * 86_400_000).toISOString().slice(0, 10);
  const publishedIds = new Set(ids);
  const results = await Promise.allSettled([1, 2].map(async nights => {
    const candidates = Array.from({ length: 8 - nights }, (_, i) => ({ from: dateAt(i), till: dateAt(i + nights) }));
    const { results } = await liveSupplierSearch({
      world: "vacations", from: dateAt(0), till: dateAt(7), guests: 2, token, publishedIds, candidates,
      preferLowestCandidatePrice: true, includeVacationsRoomBasis: false, providerTimeoutMs: 10000,
      fetchImpl: fetcher,
    });
    return results.flatMap((site): [number, number][] => site.available && positive(site.total) ? [[site.siteID, Math.ceil(site.total / nights)]] : []);
  }));
  const verified = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
  if (verified.length === 0 && results.some(result => result.status === "rejected")) throw new Error("starting_prices_unavailable");
  const prices: StartingPriceMap = {};
  for (const [id, nightlyPrice] of verified) {
    const slug = `vacation-${id}`;
    prices[slug] = { sampledNightlyPrice: Math.min(nightlyPrice, prices[slug]?.sampledNightlyPrice ?? nightlyPrice) };
  }
  return prices;
}

export function hasSearchDate(params: Pick<URLSearchParams, "get">): boolean {
  // Half-filled/invalid/flexible date selections must never look like undated browsing.
  return params.get("dateMode") === "flexible" || ["from", "till", "to", "dates", "date"].some(key => Boolean(params.get(key)?.trim()));
}

export function startingPriceCatalog(world: StartingPriceWorld, value: unknown): StartingPriceMap {
  const body = value as { places?: unknown; error?: unknown } | null;
  if (!body || body.error || !Array.isArray(body.places) || !body.places.length || body.places.length > 10_000) throw new Error("starting_prices_unavailable");
  const result: StartingPriceMap = {};
  const seen = new Set<number>();
  for (const value of body.places) {
    const row = value as Record<string, unknown> | null;
    if (!row || row.active !== true) continue;
    if (!positive(row.siteID) || seen.has(row.siteID)) throw new Error("starting_prices_unavailable");
    seen.add(row.siteID);
    const fields = startingPriceFields(row);
    if (supplierStartingPrice(fields) !== null) result[`${world === "vacations" ? "vacation" : "event"}-${row.siteID}`] = fields;
  }
  if (!seen.size) throw new Error("starting_prices_unavailable");
  return result;
}

export function validStartingPriceMap(world: StartingPriceWorld, value: unknown): value is StartingPriceMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  const prefix = world === "vacations" ? "vacation" : "event";
  return entries.length <= 10_000 && entries.every(([key, fields]) => {
    if (!new RegExp(`^${prefix}-[1-9]\\d*$`).test(key) || !fields || typeof fields !== "object" || Array.isArray(fields)) return false;
    return Object.keys(fields).length > 0 && Object.entries(fields).every(([name, price]) => (name === "startPriceWinter" || name === "startPriceSummer" || name === "sampledNightlyPrice" && world === "vacations") && positive(price));
  });
}

export function publishedStartingPrices(world: StartingPriceWorld, prices: StartingPriceMap, ids: ReadonlySet<number>): StartingPriceMap {
  const prefix = world === "vacations" ? "vacation-" : "event-";
  return Object.fromEntries(Object.entries(prices).filter(([slug]) => slug.startsWith(prefix) && ids.has(Number(slug.slice(prefix.length)))));
}

/**
 * Read only the two approved seasonal fields from the accepted supplier
 * generation. The catalog generation itself is populated by the supplier API,
 * so public browsing does not need to download the multi-megabyte raw feed on
 * every cache refresh.
 */
export async function readAcceptedStartingPriceCatalog(db: D1Database, world: StartingPriceWorld, loadFallback?: (ids: number[]) => Promise<StartingPriceMap>): Promise<StartingPriceMap> {
  const state = await readSupplierCatalogState(db, world);
  if (!state?.activeRunId) throw new Error("starting_prices_unavailable");
  // Keep this projection portable across both the legacy D1 runtime and the
  // Aurora bridge. The old SQLite-only json_extract query fails once Aurora is
  // primary, which made the otherwise valid cached price catalog return 503.
  const catalog = await readSupplierCatalogSummaries(db, world, state);
  if (!catalog) throw new Error("starting_prices_unavailable");
  const prefix = world === "vacations" ? "vacation" : "event";
  const prices: StartingPriceMap = {};
  const missing: number[] = [];
  for (const entry of catalog.entries) {
    if (!positive(entry.supplierId)) throw new Error("starting_prices_unavailable");
    const fields = startingPriceFields(entry.summary);
    if (supplierStartingPrice(fields) !== null) prices[`${prefix}-${entry.supplierId}`] = fields;
    else if (world === "vacations" && (entry.summary as { onlinePrices?: unknown })?.onlinePrices === true) missing.push(entry.supplierId);
  }
  if (!loadFallback || !missing.length) return prices;
  const sampled = await loadFallback(missing).catch(() => ({}));
  return { ...sampled, ...prices };
}

export async function fetchStartingPriceCatalog(world: StartingPriceWorld, token: string, fetchImpl: typeof fetch = fetch): Promise<StartingPriceMap> {
  if (!token) throw new Error("starting_prices_unavailable");
  const response = await fetchImpl(`https://bizonline.co.il/api/ai/vii/${world}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok || !response.body) throw new Error("starting_prices_unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      // The supplier list includes galleries and room summaries even though
      // this projection retains only two numeric price fields. Keep the read
      // bounded, but above the documented full-list payload size.
      if (size > 32 * 1024 * 1024) throw new Error("starting_prices_unavailable");
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
    return startingPriceCatalog(world, JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } finally { await reader.cancel().catch(() => {}); }
}
