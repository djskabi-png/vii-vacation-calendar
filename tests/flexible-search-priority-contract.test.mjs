import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { flexibleVacationCandidates, flexibleVacationSearchFromParams } from "../app/lib/flexible-vacation-search.ts";

const flexibleDates = readFileSync(new URL("../app/lib/flexible-vacation-search.ts", import.meta.url), "utf8");
const availability = readFileSync(new URL("../app/components/use-legacy-availability.ts", import.meta.url), "utf8");
const search = readFileSync(new URL("../app/search/page.tsx", import.meta.url), "utf8");
const hook = readFileSync(new URL("../app/components/use-vii-live-search.ts", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/api/vii/live-search/route.ts", import.meta.url), "utf8");

test("flexible weekend searches prioritize exact weekends before flexible fallbacks", () => {
  assert.match(flexibleDates, /weekend:\s*\{ nights: 2, preferredWeekday: 5 \}/);
  assert.match(flexibleDates, /for \(const offset of offsets\)[\s\S]*for \(const preferredStart of preferredStarts\)/);
  assert.match(flexibleDates, /month is tried before the flexible fallbacks/);
});

test("flexible midweek visits never include Friday or Saturday nights", () => {
  const search = flexibleVacationSearchFromParams(new URLSearchParams("dateMode=flexible&stay=midweek&month=2027-01&flexDays=7"));
  const candidates = flexibleVacationCandidates(search, 4);
  assert.equal(candidates.length, 17);
  assert.equal(candidates[0].from, "2027-01-03");
  for (const { from, till, guests } of candidates) {
    const start = new Date(from);
    assert.ok(start.getUTCDay() <= 3);
    assert.equal(new Date(till) - start, 2 * 86400000);
    assert.equal(guests, 4);
  }
});

test("the new weekend search keeps Friday to Sunday and older duration links remain usable", () => {
  const candidates = flexibleVacationCandidates(flexibleVacationSearchFromParams(new URLSearchParams("dateMode=flexible&stay=weekend&month=2027-01&flexDays=0")));
  assert.equal(candidates.length, 5);
  assert.deepEqual(candidates[0], { from: "2027-01-01", till: "2027-01-03", guests: 2 });
  assert.ok(candidates.every(({ from }) => new Date(from).getUTCDay() === 5));
  for (const stay of ["long-weekend", "week", "month"]) {
    assert.ok(flexibleVacationCandidates(flexibleVacationSearchFromParams(new URLSearchParams(`dateMode=flexible&stay=${stay}&month=2027-01&flexDays=3`))).length);
  }
});

test("flexible availability only promotes a verified available quote with a price", () => {
  assert.match(availability, /useLegacyFlexibleAvailabilityBatch/);
  assert.match(availability, /quote\.availability === "available" && typeof quote\.nightlyPrice === "number" && quote\.nightlyPrice > 0/);
  assert.match(availability, /firstAvailable/);
});

test("flexible result cards receive the exact verified stay and surface the ordering rule", () => {
  assert.match(search, /flexibleVacationCandidates\(flexibleSearch, guests\)/);
  assert.match(search, /selectedStayFor\(property\.slug\)/);
  assert.match(search, /Available weekends with a price appear first/);
  assert.match(search, /useLegacyFlexibleAvailabilityBatch\(mapCandidates, flexibleCandidates\)/);
});

test("flexible supplier searches use the live provider and never fall into the invalid-date notice", () => {
  assert.match(hook, /useViiFlexibleLiveSearch/);
  assert.match(hook, /candidates, discoverySearch: true/);
  assert.match(route, /candidates: world === "vacations" && candidates\.length \? candidates : undefined/);
  assert.match(search, /useViiFlexibleLiveSearch\(flexibleCandidates, supplierGuests, requestedRooms, onlineSearchRetry\)/);
  assert.match(search, /!selectedStay && !periodSearch \? "בחרו תאריכים תקינים לבדיקת זמינות\."/);
  assert.match(search, /const stay = selectedStayFor\(slug\)/);
  assert.match(search, /source: "search", from: stay\.from, till: stay\.till/);
  assert.match(search, /if \(selectedStay \|\| periodSearch\)/);
  assert.match(search, /hasDate: Boolean\(selectedStay\?\.from \|\| periodSearch\)/);
  assert.match(search, /Boolean\(selectedStay \|\| periodSearch\)/);
});
