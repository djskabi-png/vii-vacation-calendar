import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const detail = await readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8");

test("event detail checks selected date, party and current morning/evening slot through supplier search", () => {
  assert.match(detail, /setTimeout\(\(\) => setSettledGuests\(guestCount\), 250\)/);
  assert.match(detail, /const quoteDate = eventDate && validGuestCount && !quotePendingInput \? eventDate : null/);
  assert.match(detail, /useViiLiveSearch\("events", quoteDate, quoteDate, settledGuests, undefined, undefined, eventSlot\)/);
  assert.doesNotMatch(detail, /eventHours|setEventHours/);
  assert.match(detail, /supplierResult\?\.available === true && supplierResult\.total && supplierResult\.start/);
  assert.match(detail, /supplierResult\?\.reason === "no_prices"/);
  assert.match(detail, /supplierResult\?\.reason === "no_availability"/);
  assert.match(detail, /זו בקשת בירור בלבד\. אין חיוב או אישור הזמנה/);
});
