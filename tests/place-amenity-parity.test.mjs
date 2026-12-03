import test from "node:test";
import assert from "node:assert/strict";
import { comparePlaceAmenityEvidence } from "../app/lib/place-amenity-parity.ts";

const place = { world: "events", supplierId: 80, name: "אולם", published: ["בריכה", "חניה"] };
const evidence = labels => ({ labels, endpoint: "https://example.test", hash: "fixture", observedAt: "2026-12-03T08:00:00Z", received: labels.length, unresolved: 0 });

test("finds omitted items even if the place displays other amenities", () => {
  const result = comparePlaceAmenityEvidence(place, evidence(["חניה"]), evidence(["חניה", "גישת   נכים", "בריכה"]), true);
  assert.equal(result.status, "gap");
  assert.deepEqual(result.missing, ["גישת   נכים"]);
  assert.deepEqual(result.published, ["בריכה", "חניה"]);
});

test("a short-only feature is a source difference and does not claim a site omission", () => {
  const result = comparePlaceAmenityEvidence(place, evidence(["סאונה", "חניה"]), evidence(["חניה"]), true);
  assert.equal(result.status, "review");
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.shortOnly, ["סאונה"]);
});

test("unavailable or empty sources cannot be marked clear; SPA declares a single provider response", () => {
  assert.equal(comparePlaceAmenityEvidence(place, evidence(["חניה"]), null, true).reason, "source_unavailable");
  assert.equal(comparePlaceAmenityEvidence(place, evidence([]), evidence([]), true).reason, "supplier_has_no_place_labels");
  assert.equal(comparePlaceAmenityEvidence(place, evidence(["  חניה  "]), null, false).status, "matches");
  assert.deepEqual(comparePlaceAmenityEvidence(place, evidence(["סאונה"]), null, false).missing, ["סאונה"]);
});

test("a Hebrew item displayed in a combined label is not a missing facility", () => {
  const heart = { ...place, published: ["מקלחון - ואמבטיית ג'קוזי", "מיזוג"] };
  assert.deepEqual(comparePlaceAmenityEvidence(heart, evidence(["ואמבטיית ג'קוזי"]), evidence(["ואמבטיית ג'קוזי"]), true).missing, []);
  assert.deepEqual(comparePlaceAmenityEvidence(heart, evidence(["מקלחון נגיש"]), evidence(["מקלחון נגיש"]), true).missing, ["מקלחון נגיש"]);
});
