import { publicDiscoveryCatalogIndex } from "./discovery-public-index.ts";
import { homeDealDates, type HomeDeal, type HomeDealPeriod } from "./vii-home-deals.ts";
import { curateHomeDeals } from "./home-deal-curation.ts";
import { readHomeDisplaySettings } from "./home-display-settings.ts";
import { regionalAvailabilityRegion, selectRegionalOffers } from "./regional-availability.ts";
import { eligibleDealDate } from "./deal-clock.ts";
import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { prioritizeOnlineFirst, isHomeDealOnlineEligible } from "./vacation-online-first.ts";
import { compareVacationPriority } from "./vacation-priority.ts";
import { runtimeDatabase } from "./runtime-database.ts";
import { VACATION_DISCOVERY_POLICY, validVacationDiscoverySnapshot } from "./warm-vacation-discovery-cache.ts";
import type { SiteLanguage } from "../i18n/locale-routing";
import { dealClockKey } from "./deal-clock.ts";

export type HomeDealsSnapshotResponse = {
  cache?: { status: "fresh" | "refreshed" | "stale"; checkedAt: string };
  availabilityStatus: "verified" | "refreshing";
  period: HomeDealPeriod; requestedPeriod: HomeDealPeriod;
  locale: SiteLanguage;
  clockKey: string;
  renderedAt: string;
  guests: number;
  dates: { from: string; till: string; nights: number };
  deals: HomeDeal[];
  region?: string; expandedRegion?: boolean; regionalOrder?: number[];
  display: { periods: Awaited<ReturnType<typeof readHomeDisplaySettings>>["periods"]; defaultPeriod: HomeDealPeriod };
};

export async function applyHomeDealsCuration(deals: readonly HomeDeal[], period: HomeDealPeriod) {
  try { const db = await runtimeDatabase(); return db ? await curateHomeDeals(db, [...deals], period) : [...deals]; }
  catch { return [...deals]; }
}

export function selectHomeDeals(deals: readonly HomeDeal[], index: Awaited<ReturnType<typeof publicDiscoveryCatalogIndex>>, dates: { from: string; till: string }, guests: number, now: Date, region?: string | null, period: HomeDealPeriod = "tomorrow") {
  const publicIds = index.publishedIds;
  const publicSummaryIds = new Set(index.places.map(place => place.supplierId));
  const prepared = deals.filter(deal => publicIds.has(deal.siteID) && publicSummaryIds.has(deal.siteID) && deal.priceGuests === guests && deal.from === dates.from && deal.till === dates.till && eligibleDealDate(deal.from, now));
  const ordered = prioritizeOnlineFirst(prepared, deal => isHomeDealOnlineEligible(deal), (a, b) => compareVacationPriority(a, b, a.siteID, b.siteID, `home-deals:${period}`));
  const area = regionalAvailabilityRegion(region);
  const selected = area ? selectRegionalOffers(ordered, index.places.filter(place => publicIds.has(place.supplierId)), area.label, { placeId: deal => deal.siteID, key: deal => String(deal.siteID) }) : null;
  return { deals: prioritizeOnlineFirst(selected?.offers ?? ordered, deal => isHomeDealOnlineEligible(deal), (a, b) => compareVacationPriority(a, b, a.siteID, b.siteID, `home-deals:${period}`)), expanded: Boolean(selected?.expanded) };
}

type HomeDealsSnapshotOptions = { guests: number; locale: SiteLanguage; now?: Date };

async function homeDealsSnapshotSources(locale: SiteLanguage) {
  const dbPromise = runtimeCatalogDatabase();
  const primary = runtimeDatabase().catch(() => null);
  return Promise.all([
    primary.then(database => readHomeDisplaySettings(database ?? undefined, locale)).catch(() => readHomeDisplaySettings(undefined, locale)),
    dbPromise,
    dbPromise.then(database => publicDiscoveryCatalogIndex("vacations", database)),
    primary,
  ]);
}

/** Read accepted availability without starting another refresh. */
async function homeDealsSnapshotForPeriod(
  options: HomeDealsSnapshotOptions, now: Date, requestedPeriod: HomeDealPeriod,
  [display, db, index, primary]: Awaited<ReturnType<typeof homeDealsSnapshotSources>>,
): Promise<HomeDealsSnapshotResponse | null> {
  if (!db) return null;
  const dates = homeDealDates(requestedPeriod, now);
  let cached: Awaited<ReturnType<typeof readCachedDiscovery<{ dates: typeof dates; checkedAt: string | null; deals: HomeDeal[] }>>>;
  try {
    cached = await readCachedDiscovery({ key: ["vacation-near", dates.from, dates.till, options.guests], db, policy: VACATION_DISCOVERY_POLICY, validate: value => validVacationDiscoverySnapshot(value, dates) });
  } catch { return null; }
  // Anonymous home HTML can live for five minutes. Leave six minutes of
  // headroom so a stored document never extends the one-hour offer window.
  const checkedAt = Date.parse(cached.cache.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now.getTime() || now.getTime() - checkedAt >= 54 * 60_000) return null;
  const curated = primary
    ? await curateHomeDeals(primary, cached.value.deals, requestedPeriod).catch(() => cached.value.deals)
    : cached.value.deals;
  const selectedDeals = selectHomeDeals(curated, index, dates, options.guests, now, null, requestedPeriod);
  const deals = selectedDeals.deals;
  return { ...cached.value, period: requestedPeriod, requestedPeriod, locale: options.locale, guests: options.guests, clockKey: dealClockKey(now), renderedAt: now.toISOString(), dates, cache: cached.cache, availabilityStatus: "verified", deals, display: { periods: display.periods, defaultPeriod: display.defaultPeriod } };
}

export async function readHomeDealsTabs(options: HomeDealsSnapshotOptions) {
  const now = options.now ?? new Date();
  const sources = await homeDealsSnapshotSources(options.locale);
  const display = sources[0];
  const snapshots = await Promise.all(display.periods.map(({ id }) => homeDealsSnapshotForPeriod(options, now, id, sources)));
  const active = snapshots.filter((snapshot): snapshot is HomeDealsSnapshotResponse => Boolean(snapshot?.deals.length));
  const activePeriods = display.periods.filter(({ id }) => active.some(snapshot => snapshot.period === id));
  if (!activePeriods.length) return [];
  const defaultPeriod = activePeriods.some(({ id }) => id === display.defaultPeriod) ? display.defaultPeriod : activePeriods[0].id;
  return active.map(snapshot => ({
    ...snapshot,
    deals: snapshot.deals.slice(0, 6),
    display: { periods: activePeriods, defaultPeriod },
  }));
}

/** A small, verified model for the routes whose logo opens the interactive home preview. */
export async function readHomeEntryDeals(options: HomeDealsSnapshotOptions) {
  const now = options.now ?? new Date();
  const sources = await homeDealsSnapshotSources(options.locale);
  const selected = await homeDealsSnapshotForPeriod(options, now, sources[0].defaultPeriod, sources);
  if (!selected?.deals.length) return null;
  const { period, dates, clockKey, cache } = selected;
  return { period, dates, clockKey, cache, deals: selected.deals.slice(0, 3).map(({ siteID, name, image, city, priceGuests, roomID }) => ({ siteID, name, image, city, priceGuests, roomID })) };
}

export type HomeEntryDeals = NonNullable<Awaited<ReturnType<typeof readHomeEntryDeals>>>;
