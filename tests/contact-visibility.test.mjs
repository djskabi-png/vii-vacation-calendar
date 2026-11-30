import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyContactVisibility, isContactVisible, supplierContactKey } from "../app/lib/contact-visibility.ts";

const settings = {
  worlds: { hourly: { phone: true, whatsapp: false }, vacation: { phone: true, whatsapp: true } },
  suppliers: { "hourly:2712": { phone: false, whatsapp: true } },
};

test("a supplier can independently show or hide each channel within one world", () => {
  assert.equal(isContactVisible(settings, "hourly", "hourly-2712", "whatsapp"), true);
  assert.equal(isContactVisible(settings, "hourly", "2712", "phone"), false);
  assert.equal(isContactVisible(settings, "hourly", "hourly-1902", "whatsapp"), false);
  assert.equal(isContactVisible(settings, "hourly", "hourly-1902", "phone"), true);
  assert.equal(isContactVisible(settings, "vacations", "vacation-2712", "phone"), true);
});

test("legacy public IDs and dates-independent defaults still resolve", () => {
  assert.equal(supplierContactKey("events", " Event-1503 "), "events:1503");
  assert.equal(supplierContactKey("spa", "titanic-spa"), "spa:titanic-spa");
  assert.equal(isContactVisible(emptyContactVisibility, "spa", "titanic-spa", "whatsapp"), true);
  assert.equal(isContactVisible(settings, "rooms", "rooms-1902", "whatsapp"), false);
});
