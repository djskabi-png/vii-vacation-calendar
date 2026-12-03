import { eligibleDealDate, dealClockKey } from "./deal-clock.ts";
import { publicDiscoveryCatalogIndex } from "./discovery-public-index.ts";
import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { applyHolidayDisplaySettings, readHomeDisplaySettings } from "./home-display-settings.ts";
import { holidayDiscoveryKey } from "./warm-holiday-discovery-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { runtimeDatabase } from "./runtime-database.ts";
import { curateHomeDeals } from "./home-deal-curation.ts";
import { prioritizeOnlineFirst, isHomeDealOnlineEligible } from "./vacation-online-first.ts";
import { compareVacationPriority } from "./vacation-priority.ts";
import { holidayWorldPath } from "./holiday-world.ts";
import { legacyHolidaySearchPath } from "./search-opportunities.ts";
import { readDiscoveryHolidays } from "./discovery-holidays.ts";
import { holidayDiscoveryFreshness } from "./holiday-discovery-freshness.ts";
import type { HomeDeal } from "./vii-home-deals.ts";
import type { HomeHoliday } from "./vii-home-holidays.ts";
import type { SiteLanguage } from "../i18n/locale-routing.ts";

export type HomeHolidaySnapshotResponse = {
  cache: { status: "fresh" | "refreshed" | "stale"; checkedAt: string };
  availabilityStatus: "verified";
  locale: SiteLanguage;
  clockKey: string;
  renderedAt: string;
  expiresAt: string;
  guests: number;
  holiday: HomeHoliday;
  holidays: HomeHoliday[];
  dates: { from: string; till: string; nights: number };
  deals: HomeDeal[];
};

/** Read the exact window accepted by the scheduled holiday refresh. */
export async function readHomeHolidayTabs(options: { guests: number; locale: SiteLanguage; now?: Date }) {
  const now = options.now ?? new Date();
  const dbPromise = runtimeCatalogDatabase();
  const primaryPromise = runtimeDatabase().catch(() => null);
  const [db, primary] = await Promise.all([dbPromise, primaryPromise]);
  if (!db) return [];
  const [calendar, settings, index] = await Promise.all([
    readDiscoveryHolidays(db, now).catch(() => null),
    readHomeDisplaySettings(primary ?? undefined, options.locale).catch(() => readHomeDisplaySettings(undefined, options.locale)),
    publicDiscoveryCatalogIndex("vacations", db),
  ]);
  if (!calendar) return [];
  const holidays = applyHolidayDisplaySettings(calendar, settings).map(holiday => ({
    ...holiday,
    href: holidayWorldPath(holiday.name, holiday.id) || legacyHolidaySearchPath(holiday.name) || undefined,
  }));
  const snapshots = await Promise.all(holidays.map(async (holiday): Promise<HomeHolidaySnapshotResponse | null> => {
    const supplierWindow = calendar.find(item => item.id === holiday.id);
    if (!supplierWindow) return null;
    const policy = holidayDiscoveryFreshness(holiday.from, now);
    const cached = await readCachedDiscovery<{ deals: HomeDeal[] }>({
      key: holidayDiscoveryKey({
        id: holiday.id,
        from: supplierWindow.from,
        till: supplierWindow.till,
        guests: options.guests,
        part: "all",
        requestedFrom: holiday.exactStay ? holiday.from : undefined,
        requestedTill: holiday.exactStay ? holiday.till : undefined,
        now,
      }),
      db,
      policy,
      validate: value => Boolean(value && typeof value === "object" && Array.isArray((value as { deals?: unknown }).deals)),
    }).catch(() => null);
    if (!cached) return null;
    const checkedAt = Date.parse(cached.cache.checkedAt);
    const expiresAt = checkedAt + policy.staleMs;
    if (!Number.isFinite(checkedAt) || checkedAt > now.getTime() || expiresAt <= now.getTime() + 6 * 60_000) return null;
    const curated = primary ? await curateHomeDeals(primary, cached.value.deals, "holidays").catch(() => cached.value.deals) : cached.value.deals;
    const deals = prioritizeOnlineFirst(curated.filter(deal => index.publishedIds.has(deal.siteID)
      && deal.priceGuests === options.guests && eligibleDealDate(deal.from, now)
      && deal.from >= holiday.from && deal.till <= holiday.till
      && (!holiday.exactStay || (deal.from === holiday.from && deal.till === holiday.till))),
    deal => isHomeDealOnlineEligible(deal),
    (a, b) => compareVacationPriority(a, b, a.siteID, b.siteID, `holiday:${holiday.id}:all`));
    if (!deals.length) return null;
    return {
      holiday,
      holidays: [],
      dates: { from: holiday.from, till: holiday.till, nights: holiday.nights },
      deals: deals.slice(0, 6),
      cache: cached.cache,
      availabilityStatus: "verified",
      locale: options.locale,
      guests: options.guests,
      clockKey: dealClockKey(now),
      renderedAt: now.toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }));
  const active = snapshots.filter((snapshot): snapshot is HomeHolidaySnapshotResponse => snapshot !== null);
  const activeHolidays = active.map(snapshot => snapshot.holiday);
  return active.map(snapshot => ({ ...snapshot, holidays: activeHolidays }));
}
