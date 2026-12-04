import type { D1Database } from "../../types/cloudflare-runtime";
import { publicCatalogSummaries } from "./public-catalog-read.ts";
import { publishedSupplierIds } from "./published-supplier-ids.ts";
import { supplierToken } from "./vii-supplier-token.ts";
import { discoveryVacationCatalog, type DiscoveryVacationPlace } from "./discovery-vacation-catalog.ts";
import { cachedDiscovery } from "./discovery-offer-cache.ts";
import { getHomeDeals, homeDealDates, homeDealPeriods } from "./vii-home-deals.ts";

export const VACATION_DISCOVERY_POLICY = { freshMs: 5 * 60_000, staleMs: 60 * 60_000 } as const;
type VacationDiscoveryPeriod = (typeof homeDealPeriods)[number]["id"];

export function vacationPeriodRefreshPolicy(period: VacationDiscoveryPeriod) {
  return period === "thursday" || period === "friday"
    ? { ...VACATION_DISCOVERY_POLICY, freshMs: 15 * 60_000 }
    : VACATION_DISCOVERY_POLICY;
}

export function validVacationDiscoverySnapshot(value: unknown, expected?: { from: string; till: string; nights: number }): value is Awaited<ReturnType<typeof getHomeDeals>> {
  if (!value || typeof value !== "object" || !Array.isArray((value as { deals?: unknown }).deals)) return false;
  const dates = (value as { dates?: unknown }).dates;
  if (!dates || typeof dates !== "object" || Array.isArray(dates)) return false;
  const actual = dates as { from?: unknown; till?: unknown; nights?: unknown };
  if (typeof actual.from !== "string" || typeof actual.till !== "string" || typeof actual.nights !== "number" || !Number.isSafeInteger(actual.nights) || actual.nights < 1 || actual.nights > 31) return false;
  return !expected || (actual.from === expected.from && actual.till === expected.till && actual.nights === expected.nights);
}

async function vacationDiscoveryInputs(db: D1Database | null) {
  const [places, publicSiteIds, token] = await Promise.all([
    publicCatalogSummaries<DiscoveryVacationPlace>("vacations"),
    publishedSupplierIds("vacations", db),
    supplierToken(),
  ]);
  return { token, publicSiteIds, publicNames: new Map(places.map(place => [place.supplierId, place.name])),
    resolveCatalog: discoveryVacationCatalog(places, db ?? undefined) };
}

export async function refreshVacationDiscoveryPeriod(db: D1Database | null, period: VacationDiscoveryPeriod, guests = 2, now = new Date(), scheduledPolicy?: { freshMs: number; staleMs: number }) {
  const dates = homeDealDates(period, now);
  return cachedDiscovery({
    key: ["vacation-near", dates.from, dates.till, guests],
    db,
    policy: scheduledPolicy ?? vacationPeriodRefreshPolicy(period),
    ...(scheduledPolicy ? { waitForRefresh: true, requireDurable: true, keepHomeSnapshot: true } : {}),
    load: async () => getHomeDeals({ period, now, guests, ...await vacationDiscoveryInputs(db) }),
    validate: value => validVacationDiscoverySnapshot(value, dates),
  });
}

export async function warmVacationDiscoveryCache(db: D1Database, now = new Date()) {
  // The normal tick reads fresh snapshots. Prepare the catalog once, and only
  // if the shared cache awards this caller a refresh.
  let inputs: ReturnType<typeof vacationDiscoveryInputs> | undefined;
  const warmed: Array<{ period: string; status: "fresh" | "refreshed" | "stale" | "unavailable"; count: number }> = [];
  // Warm the five keys visitors can select now, with the default rail first.
  // The previous seven-day cross product could occupy the scheduled worker
  // for minutes, so today's visible keys stayed cold while distant dates were
  // processed. The ten-minute cron refreshes the active set again after every
  // Israel date boundary; durable stale snapshots cover a supplier incident.
  const orderedPeriods = ["tomorrow", ...homeDealPeriods.map(item => item.id).filter(id => id !== "tomorrow")] as VacationDiscoveryPeriod[];
  const seen = new Set<string>();
  for (const period of orderedPeriods) {
    const dates = homeDealDates(period, now);
    const key = `${dates.from}:${dates.till}:2`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const cached = await cachedDiscovery({
        key: ["vacation-near", dates.from, dates.till, 2], db, policy: vacationPeriodRefreshPolicy(period),
        load: async () => getHomeDeals({ period, now, guests: 2, ...await (inputs ??= vacationDiscoveryInputs(db)) }),
        validate: value => validVacationDiscoverySnapshot(value, dates),
      });
      warmed.push({ period, status: cached.cache.status, count: cached.value.deals.length });
    } catch {
      // One unavailable date must not prevent the other rails from refreshing.
      warmed.push({ period, status: "unavailable", count: 0 });
    }
  }
  return warmed;
}
