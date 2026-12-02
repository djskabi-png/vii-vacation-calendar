import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const search = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const taxonomy = readFileSync(new URL("../app/data/search-taxonomy.ts", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/components/inline-search.css", import.meta.url), "utf8");

test("vacation destination picker preserves the complete legacy discovery set", () => {
  for (const heading of ["אזורים ראשיים מומלצים", "אזורים מומלצים", "יישובים מומלצים"]) {
    assert.match(taxonomy, new RegExp(heading));
  }
  for (const destination of ["כל הארץ", "צפון", "מרכז", "דרום", "גליל מערבי", "גליל עליון", "אילת והערבה", "כנרת", "מישור החוף והשפלה", "ירושלים והרי יהודה", "שרון", "רמת הגולן", "אילת", "ירכא", "נוף כנרת", "מגדל", "דלתון", "נתניה", "יערה", "טבריה", "חדרה", "יבנאל", "חוסן", "פקיעין החדשה", "קיסריה", "אבן מנחם", "כלנית"]) {
    assert.match(taxonomy, new RegExp(destination));
  }
});

test("destination picker offers nearby search, grouped discovery and useful filtering", () => {
  const nearby = readFileSync(new URL("../app/components/use-nearby-sort.tsx", import.meta.url), "utf8");
  assert.match(nearby, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(search, /requestNearbyOrigin/);
  assert.match(search, /nearbyDestination\.pathname = semanticNearbyPath\(nearbyDestination\.pathname, mode\)/);
  assert.match(search, /nearbyDestination\.searchParams\.delete\("sort"\)/);
  const quickChoices = search.slice(search.indexOf('<section className="inline-search__destination-group">')).split("</section>")[0];
  assert.match(search, /event\.isTrusted[^\n]*startedHere[^\n]*chooseNearbyLocation\(\)/);
  assert.match(quickChoices, /quickExpanded \? quickChoices : quickChoices\.slice\(0, initialQuickDestinationCount\)\)\.map\(quickOption\)/);
  assert.match(search, /!quickExpanded && quickChoices\.length > initialQuickDestinationCount && <button type="button" className="inline-search__quick-toggle" aria-controls=\{extraDestinationsId\}/);
  assert.doesNotMatch(search, /פחות יעדים|inline-search__quick-extra/);
  assert.doesNotMatch(search, /className="location-nearby"/);
  assert.match(search, /vacationLocationGroups\.flatMap/);
  assert.match(search, /className="inline-search__matches"/);
  assert.match(search, /chooseLocation\(place\)/);
  assert.match(search, /className="inline-search__history-toggle"\s+aria-controls=\{destinationContentId\}/);
  assert.doesNotMatch(search, /location-recent-disclosure/);
  assert.doesNotMatch(search, /pickerCopy\.browse/);
  assert.match(search, /translate\(choice\.label\)/);
  assert.match(search, /const nearbyLabel = mode in nearbyPageContent/);
  assert.match(search, /const displayedLocation = nearbySelection \? nearbyLabel : locationValue/);
  assert.doesNotMatch(search, /popularSearchesForWorld\(mode\)|חיפושים נפוצים/);
  assert.match(css, /\.inline-search__destination-group > div\s*\{[^}]*repeat\(2/s);
  assert.match(css, /\.inline-search__destination-scroll\s*\{[^}]*overflow:\s*auto/s);
});

test("choosing a destination advances the same staged flow on desktop and mobile", () => {
  const chooseLocationBody = search.slice(search.indexOf("function chooseLocation"), search.indexOf("async function chooseNearbyLocation"));
  assert.match(chooseLocationBody, /const selectedLocation = canonicalSearchLocation\(place\);/);
  assert.match(chooseLocationBody, /const next = isHourly \? "price" : "dates";\s*openEditor\(next, true\);\s*focusStep\(next, true\)/);
  assert.doesNotMatch(chooseLocationBody, /search\(|matchMedia|router\.push/);
});
