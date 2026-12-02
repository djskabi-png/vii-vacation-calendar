import assert from "node:assert/strict";
import { test } from "node:test";
import { liveSupplierSearch, validDate } from "../app/lib/vii-live-search.ts";
import { vacationRoomsFromSearchParams } from "../app/lib/vacation-party.ts";
import { requestStageTiming } from "../app/lib/request-stage-timing.ts";

test("live vacation search keeps available, unavailable and unknown distinct", async () => {
  const calls = [];
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-10-10", till: "2026-10-12", guests: 4,
    token: "test-token", publishedIds: new Set([1, 2, 3]),
    fetchImpl: async (url, init = {}) => {
      calls.push({ url, init });
      if (url.endsWith("/vacations")) return Response.json({ places: [
        { siteID: 1, rooms: [{ roomID: 11, basisGuests: 2 }] },
      ] });
      return Response.json({ created: "2026-10-06T10:00:00+03:00", sites: [
        { siteID: 1, available: true, onlineBooking: false, minTotal: 1200, cheapest: { from: "2026-10-10", till: "2026-10-12", rooms: [{ slot: 0, roomID: 11, total: 1200 }] } },
        { siteID: 2, available: false, minTotal: 1 },
        { siteID: 3, available: null, reason: "no_availability" },
        { siteID: 4, available: true, minTotal: 100 },
      ] });
    },
  });
  assert.equal(calls.length, 2);
  const searchCall = calls.find((call) => call.url.endsWith("/vacations/search"));
  assert.deepEqual(JSON.parse(searchCall.init.body), { from: "2026-10-10", nights: 2, rooms: [{ adults: 4 }] });
  assert.deepEqual(result.results.map(({ siteID, available, total }) => [siteID, available, total]), [[1, true, 1200], [2, false, null], [3, null, null]]);
  assert.equal(result.results[0].onlineBooking, false);
  assert.equal(result.results[0].priceGuests, 2);
  assert.equal(result.results[0].priceMode, "nightly_average");
  assert.equal(result.results[0].roomID, 11);
});

test("exact quote timing separates supplier availability from the room price basis without changing the offer", async () => {
  const from = "2027-02-10", till = "2027-02-12";
  const quotation = Promise.withResolvers();
  const roomBasis = Promise.withResolvers();
  let now = 0;
  const timing = requestStageTiming(() => now);
  const pending = liveSupplierSearch({
    world: "vacations", from, till, guests: 4, token: "synthetic-test", publishedIds: new Set([1]), timing,
    fetchImpl: url => url.endsWith("/vacations") ? roomBasis.promise : quotation.promise,
  });
  now = 40;
  quotation.resolve(Response.json({ sites: [{ siteID: 1, available: true, onlineBooking: true, minTotal: 1200, cheapest: { from, till, rooms: [{ roomID: 11 }] } }] }));
  await new Promise(resolve => setImmediate(resolve));
  now = 400;
  roomBasis.resolve(Response.json({ places: [{ siteID: 1, rooms: [{ roomID: 11, basisGuests: 6 }] }] }));
  const { total, available, priceGuests } = (await pending).results[0];
  assert.deepEqual({ total, available, priceGuests }, { total: 1200, available: true, priceGuests: 6 });
  assert.match(timing.header(), /availability_supplier_quote;dur=40\.0/);
  assert.match(timing.header(), /availability_room_basis;dur=400\.0/);
});

test("exact vacation search preserves confirmed availability when the supplier has no price", async () => {
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-11-12", till: "2026-11-15", guests: 2,
    token: "test-token", publishedIds: new Set([738]),
    fetchImpl: async (url) => url.endsWith("/vacations")
      ? Response.json({ places: [] })
      : Response.json({ sites: [{ siteID: 738, available: true, onlineBooking: false, cheapest: {} }] }),
  });
  assert.deepEqual(result.results[0], {
    siteID: 738, available: true, onlineBooking: false, total: null,
    from: "2026-11-12", till: "2026-11-15", start: null, reason: null,
    roomCount: 1, priceGuests: null, priceMode: "nightly_average",
  });
});

test("one-night vacation search keeps a stay total instead of claiming a nightly average", async () => {
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-11-17", till: "2026-11-18", guests: 2,
    token: "test-token", publishedIds: new Set([9]),
    fetchImpl: async (url) => url.endsWith("/vacations")
      ? Response.json({ places: [] })
      : Response.json({ sites: [{ siteID: 9, available: true, minTotal: 950, cheapest: { from: "2026-11-17", till: "2026-11-18", total: 950 } }] }),
  });
  assert.equal(result.results[0].priceMode, "stay_total");
});

test("one-night vacation search preserves a supplier minimum-stay restriction", async () => {
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-12-31", till: "2027-01-01", guests: 2,
    token: "test-token", publishedIds: new Set([14, 15]),
    fetchImpl: async (url) => url.endsWith("/vacations")
      ? Response.json({ places: [] })
      : Response.json({ sites: [
        { siteID: 14, available: false, reason: "not_sellable", details: { reasons: ["min_nights"], minimumNights: 2 } },
        { siteID: 15, available: false, reason: "min_nights", details: { minimumNights: 1 } },
      ] }),
  });
  assert.deepEqual(result.results.map(({ siteID, available, reason, minimumNights }) => ({ siteID, available, reason, minimumNights })), [
    { siteID: 14, available: false, reason: "min_nights", minimumNights: 2 },
    { siteID: 15, available: false, reason: "min_nights", minimumNights: undefined },
  ]);
});

test('infants are preserved separately and provider receives kids, never children',async()=>{
 const rooms=vacationRoomsFromSearchParams(new URLSearchParams('adults=2&children=1&infants=1&rooms=1'));
 assert.deepEqual(rooms,[{adults:2,children:1,infants:1}]);const calls=[];
 await liveSupplierSearch({world:'vacations',from:'2026-11-01',till:'2026-11-04',guests:3,rooms,token:'test',publishedIds:new Set(),fetchImpl:async(url,init)=>{if(init?.body)calls.push(JSON.parse(init.body));return Response.json(url.endsWith('/vacations')?{places:[]}:{sites:[]});}});
 assert.deepEqual(calls[0].rooms,[{adults:2,kids:1,infants:1}]);
});

test("multi-room vacation search preserves room composition and marks the price as a nightly average", async () => {
  const calls = [];
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-11-01", till: "2026-11-04", guests: 7,
    rooms: [{ adults: 2, children: 1 }, { adults: 3, children: 1 }],
    token: "test-token", publishedIds: new Set([8]),
    fetchImpl: async (url, init = {}) => {
      calls.push({ url, init });
      if (url.endsWith("/vacations")) return Response.json({ places: [{ siteID: 8, rooms: [{ roomID: 81, basisGuests: 2 }, { roomID: 82, basisGuests: 4 }] }] });
      return Response.json({ sites: [{ siteID: 8, available: true, minTotal: 4500, cheapest: { from: "2026-11-01", till: "2026-11-04", rooms: [{ slot: 0, roomID: 81, total: 1800 }, { slot: 1, roomID: 82, total: 2700 }] } }] });
    },
  });
  const searchCall = calls.find((call) => call.url.endsWith("/vacations/search"));
  assert.deepEqual(JSON.parse(searchCall.init.body), { from: "2026-11-01", nights: 3, rooms: [{ adults: 2, kids: 1 }, { adults: 3, kids: 1 }] });
  assert.equal(result.results[0].total, 4500);
  assert.equal(result.results[0].priceGuests, 6);
  assert.equal(result.results[0].roomCount, 2);
  assert.equal(result.results[0].roomID, undefined);
  assert.equal(result.results[0].priceMode, "nightly_average");
});

test("flexible vacation search sends one provider window and keeps only an allowed candidate stay", async () => {
  const calls = [];
  const candidates = [
    { from: "2026-11-05", till: "2026-11-08" },
    { from: "2026-11-12", till: "2026-11-15" },
  ];
  const result = await liveSupplierSearch({
    world: "vacations", from: "2026-11-05", till: "2026-11-15", guests: 2, candidates,
    token: "test-token", publishedIds: new Set([11, 12]),
    fetchImpl: async (url, init = {}) => {
      if (url.endsWith("/vacations")) return Response.json({ places: [] });
      calls.push(JSON.parse(init.body));
      return Response.json({ sites: [
        { siteID: 11, available: true, onlineBooking: true, minTotal: 1800, cheapest: { from: "2026-11-06", till: "2026-11-09", total: 1800 }, alternatives: [{ from: "2026-11-05", till: "2026-11-08", total: 2100 }] },
        { siteID: 12, available: true, onlineBooking: true, minTotal: 1700, cheapest: { from: "2026-11-06", till: "2026-11-09", total: 1700 } },
      ] });
    },
  });
  assert.deepEqual(calls, [{ window: { from: "2026-11-05", till: "2026-11-15" }, nights: 3, rooms: [{ adults: 2 }] }]);
  assert.deepEqual(result.results.map(({ siteID, available, total, from, till }) => [siteID, available, total, from, till]), [
    [11, true, 2100, "2026-11-05", "2026-11-08"],
    [12, null, null, null, null],
  ]);
});

test("event search splits a 60-day window and never treats a partial unknown as unavailable", async () => {
  const calls = [];
  const result = await liveSupplierSearch({
    world: "events", from: "2026-10-10", till: "2026-12-09", guests: 20, hours: 3,
    token: "test-token", publishedIds: new Set([11, 12, 13]),
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      const first = body.window.from === "2026-10-10";
      return Response.json({ sites: first ? [
        { siteID: 11, available: false }, { siteID: 12, available: null, reason: "no_availability" }, { siteID: 13, available: true, minPrice: 900, cheapest: { date: "2026-10-11", slot: "morning", roomID: 130, price: 900 } },
      ] : [
        { siteID: 11, available: false }, { siteID: 12, available: false }, { siteID: 13, available: true, minPrice: 700, cheapest: { date: "2026-11-17", slot: "evening", roomID: 130, price: 700 } },
      ] });
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].window.till, "2026-11-09");
  assert.equal(calls[1].window.from, "2026-11-10");
  assert.equal(calls[0].guests, 20);
  assert.equal(calls[0].hours, undefined);
  assert.equal(calls[0].rooms, undefined);
  assert.deepEqual(result.results.map(({ siteID, available, total }) => [siteID, available, total]), [[11, false, null], [12, null, null], [13, true, 700]]);
});

test("invalid dates, duration and supplier failures fail closed", async () => {
  assert.equal(validDate("2026-02-30"), false);
  await assert.rejects(liveSupplierSearch({ world: "vacations", from: "2026-02-30", till: "2026-03-01", guests: 2, token: "x", publishedIds: new Set() }), /invalid_search/);
  await assert.rejects(liveSupplierSearch({ world: "events", from: "2026-10-10", till: "2026-10-10", guests: 2, slot: "afternoon", token: "x", publishedIds: new Set() }), /invalid_search/);
  await assert.rejects(liveSupplierSearch({ world: "vacations", from: "2026-10-10", till: "2026-10-11", guests: 2, token: "x", publishedIds: new Set(), fetchImpl: async (url) => url.endsWith("/vacations") ? Response.json({ places: [] }) : new Response(null, { status: 503 }) }), /supplier_unavailable/);
});
