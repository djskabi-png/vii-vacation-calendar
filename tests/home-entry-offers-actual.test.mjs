import assert from "node:assert/strict";
import test from "node:test";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";

const now = new Date();
const checkedAt = new Date(+now - 60_000).toISOString();
const day = now.toISOString().slice(0, 10);
const nextDay = new Date(+now + 86_400_000).toISOString().slice(0, 10);
const worlds = { vacation: true, spa: true, events: true };
const near = {
  period: "tomorrow", display: { defaultPeriod: "tomorrow" }, clockKey: "test",
  cache: { checkedAt }, deals: Array.from({ length: 4 }, (_, index) => ({
    siteID: index + 1, from: day, till: nextDay, priceGuests: 2, roomID: 22,
    name: "A stay", image: "/media/stay.jpg", city: "A city",
  })),
};
const spa = {
  days: [day], clockKey: "test", checkedAt, offers: {
    [day]: { single: [], couple: [
      { siteId: 1, packageId: 2, title: "A package", city: "A city", image: "/api/vii/supplier-media/example", href: `/discover/place/spa-1?date=${day}&package=2` },
    ], group: [] },
  },
};
const event = {
  checkedAt, clockKey: "test", guests: 20,
  offers: [{ siteID: 13, from: day, slot: "evening", roomID: 2 }],
  places: [{ slug: "event-13", name: "A venue", image: "/media/venue.jpg", location: "A city" }],
};

function fixture({ nearby = async () => [], spaReader = async () => spa, eventsReader = async () => [event] } = {}) {
  return createSourceLoader({
    "./home-deals-snapshot": { readHomeDealsTabs: nearby },
    "./home-holiday-snapshot": { readHomeHolidayTabs: async () => [] },
    "./home-spa-snapshot": { readHomeSpaOffers: spaReader },
    "./home-event-snapshot": { readHomeEventTabs: eventsReader },
  })("app/lib/home-entry-offers.ts").readHomeEntryDeals;
}

test("prepared home entry preserves the leading vacation rail's exact offer links", async () => {
  const seed = await fixture({ nearby: async () => [near] })("he", Promise.resolve(worlds));
  assert.equal(seed.kind, "nearby");
  assert.equal(seed.deals.length, 3);
  const href = new URL(seed.deals[0].href, "https://example.test");
  assert.equal(href.pathname, "/business");
  assert.equal(href.searchParams.get("roomID"), "22");
  assert.equal(href.searchParams.get("from"), day);
  assert.equal(href.searchParams.get("till"), nextDay);
});

test("prepared home entry uses verified spa and event cards when vacation is empty", async () => {
  const read = fixture();
  const seed = await read("he", Promise.resolve(worlds));
  assert.equal(seed.kind, "spa");
  assert.equal(seed.deals[0].href, spa.offers[day].couple[0].href);
  assert.equal(seed.deals[0].image, "/api/vii/supplier-media/example?stored=1");
  const eventSeed = await read("he", Promise.resolve({ ...worlds, spa: false }));
  assert.equal(eventSeed.kind, "events");
  assert.equal(eventSeed.deals[0].href, `/events/place/event-13?from=${day}&guests=20&slot=evening&roomID=2`);
  assert.equal(await read("he", Promise.resolve({ ...worlds, spa: false, events: false })), null);
});

test("a blocked reader cannot prevent a verified prepared card from another rail", async () => {
  let complete;
  const hold = new Promise(resolve => { complete = resolve; });
  const read = fixture({ nearby: () => hold, spaReader: async () => null });
  try {
    const seed = await read("he", Promise.resolve(worlds));
    assert.equal(seed.kind, "events");
  } finally {
    complete([]);
  }
});
