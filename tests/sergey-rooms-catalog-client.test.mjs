import assert from "node:assert/strict";
import { test } from "node:test";
import { createSergeyRoomsCatalogClient } from "../app/lib/sergey-rooms-catalog-client.ts";

function client(detailOverride = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const path = new URL(url).pathname.replace("/api/ai/vii", "");
    calls.push(path);
    assert.equal(options.headers.Authorization, "Bearer test-secret");
    if (path === "/rooms") return Response.json({ places: [{ siteID: 17, active: true }] });
    if (path === "/rooms/locations") return Response.json({
      cities: [{ id: 1, title: "חיפה", area: 2 }], areas: [{ id: 2, title: "חיפה והקריות" }],
    });
    if (path === "/rooms/types") return Response.json({
      roomTypes: [{ id: 3, title: "חדר לפי שעה" }],
      amenity_categories: [{ categoryID: 1, categoryName: "אבזור" }],
      amenities: [{ id: 31, categoryID: 1, title: "חניה פרטית" }, { id: 32, categoryID: 1, title: "סאונה" }],
    });
    if (path === "/rooms/17") return Response.json({
      id: 17, active: true, name: "חדר בדיקה", location: { city: 1 },
      galleries: { main: { pictures: ["/gallery/room.jpg"] }, unit: { roomID: 71, pictures: ["/gallery/unit.jpg"] } },
      rooms: [{ roomID: 71, roomName: "סוויטה", maxGuests: 2, roomCount: 1,
        basePrices: { hourPriceWeekday: 280, hourPriceWeekend: 340, overnightPriceWeekday: 620, overnightPriceWeekend: 740 },
        spaces: [{ features: [{ description: "<p>ג'קוזי</p>" }] }],
      }],
      ...detailOverride,
    });
    return new Response("", { status: 404 });
  };
  return { client: createSergeyRoomsCatalogClient({ apiKey: "test-secret", fetchImpl }), calls };
}

test("fetches and normalizes hourly rooms and their base rates", async () => {
  const subject = client();
  const result = await subject.client.fetchCandidate();
  assert.deepEqual(subject.calls.sort(), ["/rooms", "/rooms/17", "/rooms/locations", "/rooms/types"].sort());
  assert.equal(result.entries.length, 1);
  const place = result.entries[0].summary;
  assert.equal(place.name, "חדר בדיקה");
  assert.equal(place.location, "חיפה");
  assert.equal(place.images[0], "/api/vii/media/room.jpg");
  assert.equal(place.rooms[0].rates[0].weekday, 280);
  assert.deepEqual(place.rooms[0].images, ["/api/vii/media/unit.jpg"]);
  assert.deepEqual(place.rooms[0].rates.at(-1), { duration: "לילה", weekday: 620, weekend: 740 });
  assert.equal(place.rooms[0].features[0], "ג'קוזי");
  assert.equal(Object.hasOwn(place, "availability"), false);
  assert.equal(Object.hasOwn(place, "highlights"), false);
});

test("hourly mapping keeps official shared amenities, room amenities and party fields", async () => {
  const subject = client({
    shared_amenities: [{ id: 31, description: "" }],
    rooms: [{ roomID: 71, roomName: "סוויטה", roomType: 3, maxGuests: 4, maxAdults: 2, maxKids: 2,
      showKidsAndAdults: 1, basisGuests: 2, roomCount: 1, amenities: [{ id: 32, shown: true, description: "" }], basePrices: {} }],
  });
  const place = (await subject.client.fetchCandidate()).entries[0].summary;
  assert.deepEqual(place.features, ["חניה פרטית"]);
  assert.equal(place.rooms[0].roomType, "חדר לפי שעה");
  assert.equal(place.rooms[0].basisGuests, 2);
  assert.equal(place.rooms[0].maxAdults, 2);
  assert.equal(place.rooms[0].maxKids, 2);
  assert.ok(place.rooms[0].features.includes("סאונה"));
});

test("hourly mapping keeps selected site highlights in supplier order, separate from amenities", async () => {
  const subject = client({
    highlights: ["  כניסה עצמאית ", "חצר פרטית", "כניסה עצמאית", "", null, "חניה צמודה", "נטפליקס", "ג׳קוזי", "מעבר למגבלה"],
    shared_amenities: [31],
  });
  const place = (await subject.client.fetchCandidate()).entries[0].summary;
  assert.deepEqual(place.highlights, ["כניסה עצמאית", "חצר פרטית", "חניה צמודה", "נטפליקס", "ג׳קוזי"]);
  assert.deepEqual(place.features, ["חניה פרטית"]);
  assert.deepEqual(place.rooms[0].features, ["ג'קוזי"]);
});

test("hourly mapping preserves unit galleries supplied as arrays and string IDs", async () => {
  const subject = client({
    galleries: [{ roomID: "71", pictures: ["/gallery/string-id-unit.jpg"] }],
    rooms: [{ roomID: "71", roomName: "סוויטה", roomCount: 1, basePrices: {} }],
  });
  const place = (await subject.client.fetchCandidate()).entries[0].summary;
  assert.deepEqual(place.rooms[0].images, ["/api/vii/media/string-id-unit.jpg"]);
});

test("hourly mapping keeps a scalar room-level night price without fabricating other rates", async () => {
  const subject = client({
    rooms: [{ roomID: 71, roomName: "סוויטה", roomCount: 1,
      basePrices: { hourPriceWeekday: 250, hourPriceWeekend: 250 }, nightPrice: 550 }],
  });
  const rates = (await subject.client.fetchCandidate()).entries[0].summary.rooms[0].rates;
  assert.deepEqual(rates, [
    { duration: "שעה", weekday: 250, weekend: 250 },
    { duration: "לילה", weekday: 550, weekend: 550 },
  ]);
});

test("hourly catalog maps documented weekday1 and weekend1 night prices", async () => {
  const subject = client({
    rooms: [{ roomID: 71, roomName: "סוויטה", roomCount: 1,
      basePrices: { hourPriceWeekday: 250, hourPriceWeekend: 250, weekday1: 550, weekend1: 700 } }],
  });
  const rates = (await subject.client.fetchCandidate()).entries[0].summary.rooms[0].rates;
  assert.deepEqual(rates, [
    { duration: "שעה", weekday: 250, weekend: 250 },
    { duration: "לילה", weekday: 550, weekend: 700 },
  ]);
});

test("rejects mismatched supplier identity and malformed room inventory", async () => {
  await assert.rejects(() => client({ id: 18 }).client.fetchCandidate(), /invalid_room_identity/);
  await assert.rejects(() => client({ rooms: [{ roomID: null, roomName: "חדר" }] }).client.fetchCandidate(), /invalid_room_inventory/);
});
