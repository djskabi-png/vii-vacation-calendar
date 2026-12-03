import test from "node:test";
import assert from "node:assert/strict";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";
import { holidayDiscoveryFreshness } from "../app/lib/holiday-discovery-freshness.ts";
import { isFreshHomeOffer } from "../app/lib/home-offer-freshness.ts";

test("a managed holiday reads the scheduled exact window and excludes other dates", async () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const holiday = { id: 9, name: "Holiday", from: "2026-12-14", till: "2026-12-20", nights: 2 };
  const managed = { ...holiday, from: "2026-12-16", till: "2026-12-18", exactStay: true };
  const available = { siteID: 101, priceGuests: 2, from: managed.from, till: managed.till };
  const differentDates = { ...available, siteID: 102, from: "2026-12-15", till: "2026-12-17" };
  const db = {};
  const savedWindow = [];
  const load = createSourceLoader({
    "./published-supplier-ids.ts": { runtimeCatalogDatabase: async () => db },
    "./runtime-database.ts": { runtimeDatabase: async () => null },
    "./discovery-holidays.ts": { readDiscoveryHolidays: async () => [holiday] },
    "./discovery-public-index.ts": { publicDiscoveryCatalogIndex: async () => ({ publishedIds: new Set([101, 102]) }) },
    "./home-display-settings.ts": {
      readHomeDisplaySettings: async () => ({}),
      applyHolidayDisplaySettings: () => [managed],
    },
    "./holiday-world.ts": { holidayWorldPath: () => "/holiday/9" },
    "./search-opportunities.ts": { legacyHolidaySearchPath: () => null },
    "./warm-holiday-discovery-cache.ts": {
      holidayDiscoveryKey: input => { savedWindow.push(input); return ["holiday", input.id]; },
      HOLIDAY_DISCOVERY_POLICY: {},
    },
    "./discovery-offer-cache.ts": {
      readCachedDiscovery: async () => ({
        value: { deals: [available, differentDates] },
        cache: { status: "fresh", checkedAt: now.toISOString() },
      }),
    },
  });
  const { readHomeHolidayTabs } = load("app/lib/home-holiday-snapshot.ts");
  const [result] = await readHomeHolidayTabs({ guests: 2, locale: "he", now });
  assert.equal(savedWindow.length, 1);
  assert.equal(savedWindow[0].from, holiday.from);
  assert.equal(savedWindow[0].till, holiday.till);
  assert.equal(savedWindow[0].requestedFrom, managed.from);
  assert.equal(savedWindow[0].requestedTill, managed.till);
  assert.equal(result.holiday.href, "/holiday/9");
  assert.equal(result.deals.length, 1);
  assert.equal(result.deals[0].siteID, available.siteID);
});

test("a distant holiday still renders after 61 minutes, while a near holiday must be refreshed", () => {
  const checked = new Date("2026-12-03T10:00:00Z");
  const now = checked.getTime() + 61 * 60_000;
  const row = { cache: { checkedAt: checked.toISOString() } };
  const withExpiry = arrival => ({
    ...row,
    expiresAt: new Date(checked.getTime() + holidayDiscoveryFreshness(arrival, checked).staleMs).toISOString(),
  });
  assert.equal(holidayDiscoveryFreshness("2026-12-09", checked).freshMs, 5 * 60_000);
  assert.equal(holidayDiscoveryFreshness("2026-12-10", checked).freshMs, 60 * 60_000);
  assert.equal(holidayDiscoveryFreshness("2027-01-01", checked).freshMs, 60 * 60_000);
  assert.equal(holidayDiscoveryFreshness("2027-01-02", checked).freshMs, 180 * 60_000);
  assert.equal(isFreshHomeOffer(withExpiry("2026-12-09"), now), false);
  assert.equal(isFreshHomeOffer(withExpiry("2026-12-10"), now), true);
  assert.equal(isFreshHomeOffer(withExpiry("2027-01-02"), now), true);
  assert.equal(isFreshHomeOffer(withExpiry("2027-01-02"), checked.getTime() + 210 * 60_000), false);
});
