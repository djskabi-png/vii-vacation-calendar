import test from "node:test";
import assert from "node:assert/strict";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";
import { currentDealDate, eventDealDate } from "../app/lib/event-deal-dates.ts";

const now = new Date("2026-12-03T10:00:00Z");
const cache = { status: "fresh", checkedAt: now.toISOString() };
const dates = ["2026-12-03", "2026-12-04", "2026-12-05"];
const db = {};

test("home events preserve offers on all three dates when their venues total more than twenty", async () => {
  const presets = dates.map((date, index) => ({ id: ["lastminute", "thursday", "friday"][index], date }));
  const visibleVenueIds = new Set(Array.from({ length: 36 }, (_, index) => index + 1));
  let bulkIds;
  const load = createSourceLoader({
    "./published-supplier-ids.ts": { runtimeCatalogDatabase: async () => db, publishedSupplierIds: async () => visibleVenueIds },
    "./discovery-offer-cache.ts": {
      readCachedDiscovery: async ({ key }) => {
        const index = dates.indexOf(key[1]);
        return { cache, value: { eventSlots: Array.from({ length: 12 }, (_, offer) => ({ siteID: index * 12 + offer + 1 })) } };
      },
    },
    "./event-deal-dates.ts": { currentDealDate, eventDealDate, eventDealPresets: () => presets },
    "./event-discovery-offers.ts": {
      EVENT_DISCOVERY_POLICY: { staleMs: 60 * 60_000 },
      eventDiscoveryKey: (date, guests) => ["events", date, guests],
      eventDiscoveryValidator: () => () => true,
      eventOffersForSlot: offers => offers,
    },
    "./public-catalog-read.ts": {
      publicCatalogSelectedSummaries: () => assert.fail("Use the bulk reader when IDs exceed the point-reader cap"),
      publicEventResultSummaries: async ids => {
        bulkIds = ids;
        return ids.map(id => ({ slug: `event-${id}`, image: "/venue.jpg" }));
      },
    },
  });
  const { readHomeEventTabs } = load("app/lib/home-event-snapshot.ts");
  const prepared = await readHomeEventTabs(now);
  assert.equal(bulkIds.length, 36);
  assert.deepEqual(Array.from(prepared, tab => tab.date), dates);
  for (const [index, tab] of prepared.entries()) {
    assert.equal(tab.offers.length, 6);
    assert.equal(tab.offers[0].siteID, index * 12 + 1);
    assert.equal(tab.places[0].slug, `event-${index * 12 + 1}`);
  }
});

test("home spa tabs use date and audience matches and hide sold out dates", async () => {
  const catalog = [6, 7].map(id => ({
    id, title: `Fixture ${id}`, city: "תל אביב", image: "https://www.spaplus.co.il/gallery/fixture.jpg",
    packages: [{ id: 1, title: "Single fixture", price: 200, people: 1 }, { id: 2, title: "Couple fixture", price: 600, people: 2 }],
  }));
  const load = createSourceLoader({
    "./published-supplier-ids.ts": { runtimeCatalogDatabase: async () => db },
    "./public-catalog-read.ts": { publicCatalogSummaries: async () => catalog },
    "./discovery-offer-cache.ts": {
      readCachedDiscovery: async () => ({
        cache, value: [
          { siteID: 6, date: dates[0], available: 1 },
          { siteID: 7, date: dates[0], available: 0 },
          { siteID: 6, date: dates[1], available: 0 },
        ],
      }),
    },
  });
  const { readHomeSpaOffers } = load("app/lib/home-spa-snapshot.ts");
  const prepared = await readHomeSpaOffers(now);
  assert.deepEqual(Array.from(prepared.days), dates.slice(0, 1));
  assert.deepEqual(Array.from(prepared.offers[dates[0]].single, offer => offer.price), [200]);
  assert.deepEqual(Array.from(prepared.offers[dates[0]].couple, offer => offer.price), [600]);
  assert.equal(prepared.offers[dates[0]].group.length, 0);
});
