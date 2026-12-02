import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const search = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const calendar = readFileSync(new URL("../app/calendar-demo.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/components/inline-search.css", import.meta.url), "utf8");

test("destination choices use the rounded inline region and contain their own scroll", () => {
  assert.match(search, /className="inline-search__destination-panel" role="region"/);
  assert.match(search, /className="inline-search__destination-scroll" ref=\{resultsRef\} data-overlayscrollbars-initialize/);
  assert.match(search, /event\.key !== "Escape"/);
  assert.match(css, /\.inline-search__destination-panel,\.inline-search__destination-scroll \{ border-radius:/);
  assert.match(css, /\.inline-search__destination-scroll \{[^}]*overflow: auto;[^}]*overscroll-behavior: contain;/);
});

test("desktop calendar pages months without an exposed outer scrollbar", () => {
  assert.match(calendar, /const firstVisibleMonth = Math.min\(lastMonthIndex, calendarMonthOffset\(START_MONTH, initialSearch\?\.from \?\? null\)\)/);
  assert.match(calendar, /const \[visibleMonthIndex, setVisibleMonthIndex\] = useState\(firstVisibleMonth\)/);
  assert.match(calendar, /className="month-nav calendar-month-nav"/);
  assert.match(calendar, /const shownMonths = pagedMonths \? visibleMonths\.slice\(visibleMonthIndex, visibleMonthIndex \+ 2\)/);
  assert.match(calendar, /desktopVisible=\{monthIndex === visibleMonthIndex \|\| monthIndex === visibleMonthIndex \+ 1\}/);
  assert.match(css, /\.inline-search\[data-mode="vacation"\] \.inline-search__panel\[data-step="dates"\] \{ inline-size: min\(100%, 610px\);/);
});
