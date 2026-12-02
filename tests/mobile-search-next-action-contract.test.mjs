import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const calendar = readFileSync(new URL("../app/calendar-demo.tsx", import.meta.url), "utf8");
const search = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const css = readEffectiveWorldCss();

test("home date selection advances to guests instead of claiming to show results", () => {
  assert.match(calendar, /if \(advanceOnSelection && selectedNights >= min\) \{\s*confirmFixedDates\(checkIn, key\);/);
  assert.match(calendar, /onClick=\{continueWithoutDates\}>\s*\{copy\.skip\}\s*<\/button>/);
  assert.match(calendar, /aria-pressed=\{!flexible\} onClick=\{\(\) => setFlexible\(false\)\}/);
  assert.match(calendar, /aria-pressed=\{flexible\} onClick=\{\(\) => setFlexible\(true\)\}/);
  assert.match(calendar, /mode === "home" \? "הבא"/);
  assert.match(search, /function advanceSearchToGuests\(\) \{\s*openEditor\("guests", true\);\s*focusStep\("guests", true\)/);
  assert.match(css, /\.mode-home \.confirm-dates\s*\{[^}]*background:\s*#222;/);
});

test("vacation calendar keeps complete month data while business mode restores its selection summary and paging", () => {
  assert.match(calendar, /const CALENDAR_MONTH_COUNT = 12;/);
  assert.match(calendar, /visibleMonths = useMemo\(\(\) => Array\.from\(\{ length: CALENDAR_MONTH_COUNT \}/);
  assert.match(calendar, /const shownMonths = compactSearch \? visibleMonths\.slice\(visibleMonthIndex, visibleMonthIndex \+ 2\) : visibleMonths/);
  assert.match(calendar, /shownMonths\.map/);
  assert.match(calendar, /mode === "business" \? <div className="dialog-date-summary"/);
  assert.match(calendar, /className="month-nav calendar-month-nav"/);
  assert.match(calendar, /longDate\(checkIn, dateLocale\).*longDate\(checkOut, dateLocale\)/);
  assert.doesNotMatch(css, /\.secondary-month\s*\{[^}]*display:\s*none/);
  assert.match(css, /scroll-snap-type:\s*y proximity/);
  assert.match(calendar, /calendar-dialog-close[^>]*>×<\/button>/);
  assert.match(calendar, /Intl\.DateTimeFormat\(dateLocale, \{ weekday: "narrow" \}\)/);
});
