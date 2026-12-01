import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");

test("destination selection stages the area and opens dates or the hourly price", () => {
  const destination = source.slice(source.indexOf("function chooseLocation"), source.indexOf("async function chooseNearbyLocation"));
  assert.match(destination, /locationValueRef\.current = selectedLocation;/);
  assert.match(destination, /if \(isHourly\)[\s\S]*?openHourlyPrice\(priceButton\)/);
  assert.match(destination, /setMobileStep\("dates"\);\s*expandMobileSearch\(\);\s*setCalendarOpen\(true\)/);
  assert.doesNotMatch(destination, /isDesktopSearchViewport|search\(/);
});

test("every date confirmation and skip advances to guests", () => {
  const datePickers = source.slice(source.indexOf("<DatePickerCloseContext.Provider"));
  assert.equal((datePickers.match(/advanceSearchToGuests\(\);/g) ?? []).length, 6);
  assert.match(source, /function advanceSearchToGuests\(\)[\s\S]*?setMobileStep\("guests"\);\s*setGuestOpen\(true\)/);
  assert.match(datePickers, /eventDateRangeRef\.current = selection;/);
  assert.match(datePickers, /spaDateRef\.current = selection;/);
  assert.match(datePickers, /vacationDateRangeRef\.current = selection;/);
});

test("guest, audience, and hourly price choices stage the values for explicit submission", () => {
  assert.match(source, /function saveGuests\(\)\s*\{\s*closeGuestPicker\(\);\s*focusSearchSubmit\(\)/);
  assert.match(source, /setSpaAudience\(audience\);\s*setGuests\(count\);\s*saveGuests\(\)/);
  assert.match(source, /setMaximumPrice\(price\);\s*setPriceOpen\(false\);\s*focusSearchSubmit\(\)/);
  assert.match(source, /const selectedLocation = locationValueRef\.current;/);
  assert.match(source, /const selectedMaximumPrice = maximumPriceRef\.current;/);
  assert.match(source, /const selectedVacationFlexibleSearch = vacationFlexibleSearchRef\.current;/);
  assert.match(source, /params\.set\("from", selectedVacationDateRange\.from\)/);
  assert.match(source, /params\.set\("to", selectedEventDateRange\.to\)/);
});

test("the Search button is the sole path to submit and guards duplicate clicks", () => {
  assert.equal((source.match(/\bsearch\(\)/g) ?? []).length, 2);
  assert.match(source, /onClick=\{\(\) => search\(\)\}/);
  assert.match(source, /if \(isSearchingRef\.current\) return;/);
  assert.match(source, /isSearchingRef\.current = true;/);
});
