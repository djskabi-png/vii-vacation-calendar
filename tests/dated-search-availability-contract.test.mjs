import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { canShowDatedSearchResult, datedSearchResultTier, hasConfirmedDatedAvailability, hasConfirmedEventAvailability } from "../app/lib/dated-availability-eligibility.ts";
import { collapseVacationPartyRooms, vacationRoomGuests, vacationRoomsFromSearchParams } from "../app/lib/vacation-party.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("regular date submission and result rendering have no holiday-matching path", async () => {
  const searchBox = await read("app/components/search-box.tsx");
  const results = await read("app/search/page.tsx");
  const holidayHook = await read("app/components/use-vii-live-search.ts");
  assert.doesNotMatch(searchBox, /startVacationHolidayMatch|vacation-holiday-match-client/);
  assert.doesNotMatch(results, /inferredHolidayCandidate|holidayDetectionPending|matchFrom|matchTill/);
  assert.match(results, /const holidaySearchId = explicitHolidaySearchId;/);
  assert.match(results, /const selectedStay = holidaySearchId \? null : requestedStay;/);
  assert.doesNotMatch(holidayHook, /candidate\?|matchVacationHoliday|matchFrom|matchTill/);
  assert.match(holidayHook, /id: String\(id\)/);
});

test("a one-room party shares availability while a multi-room party still checks both inventory types", async () => {
  const source = await read("app/search/page.tsx");
  const segment = source.slice(source.indexOf("  const requestedRooms ="), source.indexOf("  const wholePropertySlugs ="));
  const selectedStay = { from: "2026-12-09", till: "2026-12-10" };
  const flexibleCandidates = [selectedStay];
  function inspect(roomCount, holidaySearchId = null) {
    const requested = { exact: [], flexible: [] };
    const deps = {
      searchParams: new URLSearchParams({ guests: "4", rooms: String(roomCount) }),
      useMemo: evaluate => evaluate(),
      vacationRoomsFromSearchParams, vacationRoomGuests, collapseVacationPartyRooms,
      requestedStay: selectedStay, holidaySearchId, flexibleCandidates, onlineSearchRetry: 0,
      useViiLiveSearch: (_world, from, _till, _guests, _hours, rooms) => from ? requested.exact.push(rooms) : null,
      useViiFlexibleLiveSearch: (candidates, _guests, rooms) => candidates.length ? requested.flexible.push(rooms) : null,
    };
    const result = new Function(...Object.keys(deps), `${segment}
      return [supplierSearch === wholePropertySupplierSearch, flexibleSupplierSearch === flexibleWholePropertySupplierSearch];
    `)(...Object.values(deps));
    return { requested, shared: result };
  }
  for (const requested of Object.values(inspect(1).requested)) assert.deepEqual(requested, [[{ adults: 4 }]]);
  assert.deepEqual(inspect(1).shared, [true, true]);
  for (const requested of Object.values(inspect(2).requested)) assert.deepEqual(requested, [[{ adults: 2 }, { adults: 2 }], [{ adults: 4 }]]);
  assert.deepEqual(inspect(2).shared, [false, false]);
  assert.deepEqual(inspect(2, 12).requested.exact, [], "A known holiday does not start an exact-date supplier request.");
});

test("vacation dated eligibility accepts only an exact positive availability proof", () => {
  const selection = { from: "2026-11-10", till: "2026-11-12" };
  const exact = { status: "ready", quote: { ...selection, availability: "available" } };
  assert.equal(hasConfirmedDatedAvailability(exact, selection), true);
  for (const state of [
    { status: "loading", quote: null },
    { status: "error", quote: null },
    { status: "ready", quote: { ...selection, availability: "unknown" } },
    { status: "ready", quote: { ...selection, availability: "unavailable" } },
    { status: "ready", quote: { ...selection, from: "2026-11-11", availability: "available" } },
  ]) assert.equal(hasConfirmedDatedAvailability(state, selection), false);
});

test("dated vacation discovery keeps the complete inventory and ranks the five commercial tiers", () => {
  const selection = { from: "2026-11-10", till: "2026-11-12" };
  const state = (availability) => ({ status: "ready", quote: { ...selection, availability } });
  assert.equal(canShowDatedSearchResult(state("available"), selection), true);
  assert.equal(canShowDatedSearchResult(state("unknown"), selection), true);
  assert.equal(canShowDatedSearchResult(state("unavailable"), selection), true);
  assert.equal(canShowDatedSearchResult({ status: "error", quote: null }, selection), true);
  assert.equal(canShowDatedSearchResult({ status: "loading", quote: null }, selection), true);
  assert.deepEqual([
    datedSearchResultTier({ availability: "unavailable", hasPrice: true, onlineBookable: true }),
    datedSearchResultTier({ availability: "unknown", hasPrice: false, onlineBookable: false }),
    datedSearchResultTier({ availability: "unknown", hasPrice: true, onlineBookable: false }),
    datedSearchResultTier({ availability: "available", hasPrice: true, onlineBookable: false }),
    datedSearchResultTier({ availability: "available", hasPrice: true, onlineBookable: true }),
    datedSearchResultTier({ availability: "available", hasPrice: false, onlineBookable: true }),
  ].sort((a, b) => a - b), [0, 1, 2, 3, 4, 4]);
});

test("event dated eligibility rejects unknown, unavailable and zero-price offers", () => {
  assert.equal(hasConfirmedEventAvailability({ available: true, total: 900, from: "2026-11-10" }), true);
  assert.equal(hasConfirmedEventAvailability({ available: true, total: 0, from: "2026-11-10" }), false);
  assert.equal(hasConfirmedEventAvailability({ available: null, total: 900, from: "2026-11-10" }), false);
  assert.equal(hasConfirmedEventAvailability({ available: false, total: 900, from: "2026-11-10" }), false);
});

test("dated result families preserve their approved truthful inclusion policy", async () => {
  const vacation = await read("app/search/page.tsx");
  assert.match(vacation, /\.filter\(\(property\) => eligibleForSelectedStay\(property\)\)/);
  assert.match(vacation, /if \(selectedStay \|\| holidaySearchId\) \{\s*const tierPriority = datedTier\(a\) - datedTier\(b\)/);
  assert.match(vacation, /const selectedStay = holidaySearchId \? null : requestedStay/);
  assert.doesNotMatch(vacation, /holidayDetectionPending|inferredHolidayCandidate/);
  const holidayHook = await read("app/components/use-vii-live-search.ts");
  assert.doesNotMatch(holidayHook, /response\.matched === false && !id/);
  const holidayRoute = await read("app/api/vii/home-holiday-deals/route.ts");
  assert.match(holidayRoute, /if \(!validRequestedId\) return Response\.json\(\{ error: "invalid_holiday" \}/);
  assert.doesNotMatch(holidayRoute, /matchFrom|matchTill|holidayForRequestedStay/);
  assert.match(vacation, /result\.minimumNights && result\.minimumNights > 1 \? \{ minimumNights: result\.minimumNights \}/);

  const card = await read("app/components/property-card.tsx");
  assert.match(card, /unavailableReason === "min_nights"/);
  assert.match(card, /`מינימום \$\{count\} לילות`/);

  const events = await read("app/events/search/page.tsx");
  assert.match(events, /matchesEventSearchLocation\(place, area\) && matchesHardFilters\(place\)/);
  assert.match(events, /orderEventResults\(baseOrdered/);
  assert.doesNotMatch(events, /matchesHardFilters\(place\) && confirmedEventPlace\(place\)/);
  assert.match(events, /datedEventSearch && !resultsPending && \(eventAvailabilityNeedsRetry/);
  assert.match(events, /resultsPending \? <ResultsLoading label=\{translate\(eventAvailabilityPending/);

  const spa = await read("app/components/world-map-results.tsx");
  assert.match(spa, /const browseWithoutDateCheck = dateMode === null \|\| dateMode === "browse"/);
  assert.match(spa, /browseWithoutDateCheck \|\| \(dateCovered && availability\.sites\.has/);
  assert.doesNotMatch(spa, /!requestedDate \|\| !dateCovered \|\| availability\.sites\.has/);
  assert.match(spa, /availabilityFailed \? <div className="spa-results__empty" role="alert"/);
});

test("dated discovery cache is explicit and booking/detail calls remain realtime", async () => {
  const hook = await read("app/components/use-vii-live-search.ts");
  const route = await read("app/api/vii/live-search/route.ts");
  assert.match(hook, /datedDiscovery \? \{ discoverySearch: true \} : \{\}/);
  assert.match(route, /body\.discoverySearch === true && body\.includePlaces !== true/);
  assert.match(route, /\["dated-search", world, \.\.\.\(world === "events" \? \[EVENT_DISCOVERY_VERSION\] : \[\]\), body\.from, body\.till, Number\(body\.guests\)/);
  assert.match(hook, /datedDiscovery \? \{[\s\S]*timeoutMs: 12_000,[\s\S]*totalTimeoutMs: 18_000,[\s\S]*retrySafe: true/);
  assert.match(route, /readCachedDiscovery<LiveSearchPayload>[\s\S]*X-VII-Discovery-Cache/);
});

test("vacation result cards wait for the requested filters and availability", async () => {
  const search = await read("app/search/page.tsx");
  assert.match(search, /const datedFiltersPending = !undatedSearch && appliedSearchQuery !== searchQuery/);
  assert.match(search, /const datedAvailabilityPending = datedFiltersPending \|\|/);
  assert.match(search, /const resultsPending = datedAvailabilityPending \|\| onlineCheckPending \|\| catalogLoading/);
  assert.match(search, /!resultsPending && !mapOpen && <ProgressiveResults/);
  assert.match(search, /!resultsPending && mapOpen && <div className="airbnb-map-split"/);
  const results = search.slice(search.indexOf('<section className={`results-list'));
  const beforeResults = results.slice(0, results.indexOf('<ProgressiveResults'));
  assert.match(beforeResults, /aria-busy=\{Boolean\(pendingQuickFilter \|\| resultsPending\)/);
  assert.match(beforeResults, /resultsPending \? <ResultsLoading/);
  assert.doesNotMatch(beforeResults, /<PropertyCard\b/);
});

test("result lists reserve availability notices for loading, empty results or recovery", async () => {
  const vacation = await read("app/search/page.tsx");
  const event = await read("app/events/search/page.tsx");
  const vacationResults = vacation.slice(vacation.indexOf('<section className={`results-list'));

  assert.doesNotMatch(vacationResults, /SupplierCapacityNotice|התאמת כמה יחידות|רק מקומות עם מחיר וזמינות|flexibleCopy/);
  assert.match(vacationResults, /holidaySearchId && !resultsPending \? <div className="availability-demo-summary availability-demo-summary--live"/);
  assert.doesNotMatch(event, /מוצגים מקומות שבהם הקיבולת|מוצגות תוצאות הבדיקה האחרונה/);
  assert.match(vacation, /showOnlineBookingNotice = onlineOnly && \(\s*onlineCheckPending \|\| capabilityUnavailable \|\| datedAvailabilityError \|\| invalidDatedSearch \|\| !resultSet\.length/);
  assert.match(vacationResults, /showOnlineBookingNotice && !onlineCheckPending \?/);
  assert.match(vacationResults, /הסרת סינון הזמנה אונליין/);
  assert.match(event, /eventAvailabilityNeedsRetry = eventAvailabilityError \|\| \(supplierSearch\.stale && !resultSet\.length\)/);
  assert.match(event, /לא נמצאו מקומות פנויים בבחירה הזו/);
  assert.match(event, /לנסות שוב/);
});

test("search summary shows committed dates for vacation, events and spa", async () => {
  const source = await read("app/components/search-box.tsx");
  const label = source.slice(source.indexOf("function dateLabelFromSearch"), source.indexOf("function activeRouteLanguage"));
  assert.match(label, /mode === "spa"/);
  assert.match(label, /searchParams\.get\("date"\)/);
  assert.match(label, /mode === "events"/);
  assert.match(label, /searchParams\.get\("to"\) \|\| from/);
});
