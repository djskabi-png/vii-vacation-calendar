import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { earlyEventVenueQuoteBootstrap, EVENT_VENUE_QUOTE_TIMEOUT_MS } from "../app/lib/event-venue-quote-preload.ts";

const detail = await readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8");
const liveSearch = await readFile(new URL("../app/components/use-vii-live-search.ts", import.meta.url), "utf8");

test("event detail checks selected date, party and current morning/evening slot through supplier search", () => {
  assert.match(detail, /setTimeout\(\(\) => setSettledGuests\(guestCount\), 250\)/);
  assert.match(detail, /const quoteDate = eventDate && validGuestCount && !quotePendingInput \? eventDate : null/);
  assert.match(detail, /useViiLiveSearch\("events", quoteDate, quoteDate, settledGuests, undefined, undefined, eventSlot, quoteRetry\)/);
  assert.doesNotMatch(detail, /eventHours|setEventHours/);
  assert.match(detail, /supplierResult\?\.available === true && supplierResult\.total && supplierResult\.start/);
  assert.match(detail, /supplierResult\?\.reason === "no_prices"/);
  assert.match(detail, /supplierResult\?\.reason === "no_availability"/);
  assert.match(detail, /זו בקשת בירור בלבד\. אין חיוב או אישור הזמנה/);
});

test("a live venue quote keeps one request and offers a manual retry after an actual failure", () => {
  assert.ok(EVENT_VENUE_QUOTE_TIMEOUT_MS > 5_000);
  assert.match(liveSearch, /earlyQuote \?\? fetchQuote\(\)/);
  assert.match(liveSearch, /liveEventVenue \? \{ timeoutMs: EVENT_VENUE_QUOTE_TIMEOUT_MS, retries: 0 \}/);
  assert.match(detail, /quoteDate && supplierSearch\.status === "error" \? <button type="button" className="button secondary" onClick=\{\(\) => setQuoteRetry/);
});

test("the event quote bootstrap starts one live request for the same canonical selection", async () => {
  const calls = [];
  let click;
  const location = new URL("https://vii.spaplus.co/events/place/event-2?from=2026-12-08&guests=20&slot=morning");
  class Link {
    constructor(href) { this.href = href; }
    closest() { return this; }
    hasAttribute() { return false; }
  }
  const window = { fetch: async (path, options) => {
    calls.push({ path, ...options });
    return Response.json({ results: [] });
  }};
  const document = { addEventListener: (_, handler) => { click = handler; } };
  runInNewContext(earlyEventVenueQuoteBootstrap(), {
    window, document, location, URL, AbortController, Element: Link,
    setTimeout: () => 1, clearTimeout: () => {},
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/vii/live-search");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].cache, "no-store");
  assert.equal(calls[0].headers["x-vii-event-search"], "1");
  assert.deepEqual(JSON.parse(calls[0].body), { world: "events", from: "2026-12-08", till: "2026-12-08", guests: 20, slot: "morning" });
  await window.__viiEarlyEventVenueQuote.promise;
  const tap = href => click({ isTrusted: true, target: new Link(href), button: 0 });
  tap(location.href);
  tap("https://vii.spaplus.co/events/place/event-2?from=2026-02-30&guests=20");
  tap("https://vii.spaplus.co/events/place/event-2?from=2026-12-08");
  tap("https://other.example/events/place/event-2?from=2026-12-08&guests=20");
  assert.equal(calls.length, 1);
  tap("https://vii.spaplus.co/events/place/event-2?from=2026-12-08&guests=50");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(JSON.parse(calls[1].body).guests, 50);
  await window.__viiEarlyEventVenueQuote.promise;
});
