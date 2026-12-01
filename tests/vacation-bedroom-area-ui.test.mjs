import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const searchSource = fs.readFileSync(new URL("../app/search/page.tsx", import.meta.url), "utf8");
const businessSource = fs.readFileSync(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const catalogSource = fs.readFileSync(new URL("../app/lib/accepted-bundled-catalog.ts", import.meta.url), "utf8");

test("bedroom count is a URL-backed filter and not a sort option", () => {
  assert.match(searchSource, /<legend>מספר חדרי שינה<\/legend>/);
  assert.match(searchSource, /vacationUnitBedrooms\(property\) >= bedrooms/);
  assert.match(searchSource, /vacationUnitBedrooms\(property\) >= shownFilters\.bedrooms/);
  assert.match(searchSource, /vacationBedroomFilterUpdates\(initialParams, draftFilters\.bedrooms\)/);
  assert.match(searchSource, /undatedSearch && !bedrooms[^\n]+<RegionalAvailability/);
  const sortOptions = searchSource.slice(searchSource.indexOf("const vacationSortOptions"), searchSource.indexOf("const router = useRouter"));
  assert.doesNotMatch(sortOptions, /חדרי שינה/);
  assert.match(catalogSource, /accepted-bedroom-index\.json/);
});

test("verified supplier areas are promoted into the first property summary", () => {
  assert.match(businessSource, /const areaHighlights = \(property\.roomOptions \|\| \[\]\)/);
  assert.match(businessSource, /גודל המתחם \$\{totalArea\} מ״ר/);
  assert.match(businessSource, /שטח בנוי \$\{builtArea\} מ״ר/);
  assert.match(businessSource, /const highlights = \[\.\.\.areaHighlights/);
});
