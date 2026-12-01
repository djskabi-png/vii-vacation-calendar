import assert from "node:assert/strict";
import { test } from "node:test";
import { vacationUnitAmenityPreview } from "../app/business/vacation-unit-amenity-preview.ts";

test("unit previews keep grouped and flat amenities, without repeating the sleeping preview", () => {
  const sleeping = { items: ["מיטה זוגית", "WiFi"] };
  const groups = [{ items: ["  מזגן  ", "מקלחת", "מיטה זוגית"] }, sleeping];
  const features = ["מזגן", "Wifi", "", "פינת   אוכל", "פינת אוכל"];
  assert.deepEqual(vacationUnitAmenityPreview(groups, features, [sleeping]), ["מזגן", "מקלחת", "פינת   אוכל"]);
  assert.deepEqual(vacationUnitAmenityPreview(undefined, ["מיני בר"], []), ["מיני בר"]);
  assert.deepEqual(vacationUnitAmenityPreview([sleeping], sleeping.items, [sleeping]), []);
  assert.deepEqual(vacationUnitAmenityPreview(undefined, undefined, []), []);
});
