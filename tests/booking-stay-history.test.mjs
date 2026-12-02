import assert from "node:assert/strict";
import test from "node:test";
import { bookingStayDates, bookingStayHistoryUrl } from "../app/lib/booking-stay-history.ts";

const initial = "https://vii.spaplus.co/booking?world=vacation&place=vacation-296&from=2026-12-09&till=2026-12-10&guests=2&price=700&roomID=1487";

test("completed edits replace stale hint price and preserve the rest of the booking link", () => {
  const next = bookingStayHistoryUrl(initial, "2026-12-11", "2026-12-13", true);
  const params = new URL(next, initial).searchParams;
  assert.deepEqual(bookingStayDates(params.get("from"), params.get("till")), { arrival: "2026-12-11", departure: "2026-12-13" });
  assert.equal(params.get("roomID"), "1487");
  assert.equal(params.get("place"), "vacation-296");
  assert.equal(params.get("guests"), "2");
  assert.equal(params.get("price"), null);
});

test("incomplete, invalid, backward, and unchanged ranges do not add a history entry", () => {
  assert.equal(bookingStayHistoryUrl(initial, "2026-12-11", "", true), null);
  assert.equal(bookingStayHistoryUrl(initial, "2026-02-30", "2026-03-05", true), null);
  assert.equal(bookingStayHistoryUrl(initial, "2026-12-13", "2026-12-11", true), null);
  assert.equal(bookingStayHistoryUrl(initial, "2026-12-09", "2026-12-10", true), null);
  assert.deepEqual(bookingStayDates("2026-12-13", "2026-12-11"), { arrival: "2026-12-13", departure: "" });
});

test("an existing price hint remains available for the no-write demonstration", () => {
  const next = bookingStayHistoryUrl(initial, "2026-12-11", "2026-12-13", false);
  assert.equal(new URL(next, initial).searchParams.get("price"), "700");
});
