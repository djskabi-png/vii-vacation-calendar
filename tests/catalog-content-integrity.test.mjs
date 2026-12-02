import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogContentIntegrityIssues } from "../app/lib/supplier-catalog-sync.ts";

function entry() {
  return {
    supplierId: 17,
    summary: { slug: "vacation-17", name: "מתחם בדיקה" },
    detail: {
      images: ["/api/vii/media/a.jpg", "/api/vii/media/b.jpg"],
      galleryGroups: [
        { title: "המתחם", images: ["/api/vii/media/a.jpg"] },
        { title: "הסוויטה", images: ["/api/vii/media/b.jpg"] },
      ],
      features: ["בריכה", "חניה"],
      featureGroups: [{ title: "מתקני חוץ", items: ["בריכה"] }],
      rooms: [{ id: 55, name: "סוויטה", images: ["/api/vii/media/b.jpg"],
        features: ["מיטה זוגית"], featureGroups: [{ title: "חדר שינה", items: ["מיטה זוגית"] }] }],
    },
  };
}

test("identical and additive vacation content passes the canonical integrity guard", () => {
  const before = entry();
  const identical = structuredClone(before);
  assert.deepEqual(catalogContentIntegrityIssues("vacations", [before], [identical]), []);
  const additive = structuredClone(before);
  additive.detail.images.push("/api/vii/media/c.jpg");
  additive.detail.galleryGroups.push({ title: "הבריכה", images: ["/api/vii/media/c.jpg"] });
  additive.detail.rooms[0].features.push("מסך LCD");
  assert.deepEqual(catalogContentIntegrityIssues("vacations", [before], [additive]), []);
});

test("partial supplier responses cannot erase accepted galleries, groups or rooms", () => {
  for (const mutate of [
    (next) => { next.detail.images = []; },
    (next) => { next.detail.galleryGroups = []; },
    (next) => { next.detail.galleryGroups[1].images = []; },
    (next) => { next.detail.features = []; },
    (next) => { next.detail.featureGroups = []; },
    (next) => { next.detail.rooms = []; },
    (next) => { next.detail.rooms[0].images = []; },
    (next) => { next.detail.rooms[0].features = []; },
    (next) => { next.detail.rooms[0].featureGroups = []; },
  ]) {
    const before = entry();
    const next = structuredClone(before);
    mutate(next);
    assert.ok(catalogContentIntegrityIssues("vacations", [before], [next]).length > 0);
    assert.ok(catalogContentIntegrityIssues("events", [before], [next]).length > 0);
  }
});

test("removing one accepted image or supplier gallery group requires review", () => {
  const before = entry();
  const removedImage = structuredClone(before);
  removedImage.detail.images.pop();
  assert.ok(catalogContentIntegrityIssues("vacations", [before], [removedImage])
    .some((issue) => issue.path === "detail.images" && issue.reason === "item_removed"));
  const removedGroup = structuredClone(before);
  removedGroup.detail.galleryGroups.pop();
  assert.ok(catalogContentIntegrityIssues("events", [before], [removedGroup])
    .some((issue) => issue.path === "detail.galleryGroups" && issue.reason === "item_removed"));
  assert.equal(JSON.stringify(catalogContentIntegrityIssues("events", [before], [removedGroup])).includes("הסוויטה"), false);
});

test("non Sergey worlds keep their existing dedicated guards", () => {
  const before = entry();
  const empty = structuredClone(before);
  empty.detail = {};
  assert.deepEqual(catalogContentIntegrityIssues("spa", [before], [empty]), []);
});

function hourlyEntry() {
  return {
    supplierId: 1896,
    summary: {
      id: "hourly-1896",
      name: "ספא האוס - ראשון לציון",
      rooms: [{ id: 3240, name: "Royalty Suite", rates: [
        { duration: "שעה", weekday: 300, weekend: 300 },
        { duration: "לילה", weekday: 550, weekend: 650 },
      ] }],
    },
  };
}

test("hourly sync cannot silently remove an accepted night rate", () => {
  const before = hourlyEntry();
  const withoutNight = structuredClone(before);
  withoutNight.summary.rooms[0].rates.pop();
  assert.ok(catalogContentIntegrityIssues("rooms", [before], [withoutNight])
    .some((issue) => issue.path === "summary.rooms.3240.rates" && issue.reason === "item_removed"));
});

test("hourly sync cannot clear an accepted night price but may update it", () => {
  const before = hourlyEntry();
  const cleared = structuredClone(before);
  cleared.summary.rooms[0].rates[1].weekday = 0;
  assert.ok(catalogContentIntegrityIssues("rooms", [before], [cleared])
    .some((issue) => issue.reason === "item_removed"));

  const updated = structuredClone(before);
  updated.summary.rooms[0].rates[1] = { duration: "לילה", weekday: 575, weekend: 675 };
  assert.deepEqual(catalogContentIntegrityIssues("rooms", [before], [updated]), []);
});

test("first supplier night rate may be added without a false integrity failure", () => {
  const before = hourlyEntry();
  before.summary.rooms[0].rates.pop();
  const withNight = hourlyEntry();
  assert.deepEqual(catalogContentIntegrityIssues("rooms", [before], [withNight]), []);
});

test("large, nonempty scope losses retain the last accepted facts in all four supplier worlds", async () => {
  const { preserveCatalogAmenityScopes } = await import("../app/lib/catalog-amenity-continuity.ts");
  for (const world of ["vacations", "events", "rooms", "spa"]) {
    const field = world === "vacations" || world === "events" ? "detail" : "summary";
    const shared = { features: ["בריכה", "חניה", "מנגל", "ג'קוזי", "מדשאה"] };
    const room = { id: 55, features: ["מיטה זוגית", "ספה נפתחת", "טלוויזיה"] };
    const before = { supplierId: 17, summary: {}, [field]: { ...shared, rooms: [room] } };
    const incoming = { supplierId: 17, summary: {}, [field]: {
      features: ["חניה"], images: ["/new.jpg"], rooms: [
        { id: 55, features: ["טלוויזיה"], rates: [200] },
        { id: 56, features: ["מיטת יחיד"] },
      ],
    } };
    const { entries, retained } = preserveCatalogAmenityScopes(world, [before], [incoming]);
    assert.deepEqual(retained, [
      { supplierId: 17, before: 5, received: 1 }, { supplierId: 17, roomId: 55, before: 3, received: 1 },
    ], world);
    assert.deepEqual(entries[0][field].features, shared.features);
    assert.deepEqual(entries[0][field].rooms[0], { ...room, rates: [200] });
    assert.deepEqual(entries[0][field].rooms[1], incoming[field].rooms[1]);
    assert.deepEqual(entries[0][field].images, ["/new.jpg"]);
    const normal = { ...incoming, [field]: { ...before[field], features: shared.features.slice(1) } };
    assert.deepEqual(preserveCatalogAmenityScopes(world, [before], [normal]), { entries: [normal], retained: [] });
  }
});

test("the amenity guard keeps stable spa IDs and never transfers features across room IDs", async () => {
  const { preserveCatalogAmenityScopes } = await import("../app/lib/catalog-amenity-continuity.ts");
  const before = { supplierId: 6, summary: { facilityIds: [1, 2, 3, 4], rooms: [{ id: 8, features: ["מזגן", "ספה"] }] } };
  const incoming = { supplierId: 6, summary: { facilityIds: [1], rooms: [{ id: 9, features: [] }] } };
  const { entries, retained } = preserveCatalogAmenityScopes("spa", [before], [incoming]);
  assert.deepEqual(entries[0].summary, { facilityIds: [1, 2, 3, 4], rooms: [{ id: 9, features: [] }] });
  assert.deepEqual(retained, [{ supplierId: 6, before: 4, received: 1 }]);
});
