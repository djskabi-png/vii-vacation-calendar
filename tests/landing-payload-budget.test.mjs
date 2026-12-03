import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packVacationSeed, unpackVacationSeed } from "../app/lib/vacation-seed-transport.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("regional and accommodation pages preserve complete matching identities without an unbounded edge payload", () => {
  const regional = read("app/components/vacation-landing-route.tsx");
  const accommodation = read("app/components/accommodation-landing-route.tsx");
  assert.doesNotMatch(regional, /const initialListings = [^;]+\.slice\(/);
  assert.match(regional, /\{\.\.\.packVacationSeed\(initialListings\)\} complete=\{false\}/);
  assert.match(accommodation, /publicVacationLandingSeedProperties\(landing\.listings\.slice\(0, 60\)\)/);
  assert.match(accommodation, /bundledPublicCatalogSummaries<Property>\("vacations"\)/);
  assert.doesNotMatch(accommodation, /publicCatalogSummaries<Property>\("vacations"\)/);
  assert.match(accommodation, /publicVacationSearchProperties\(await bundledPublicCatalogSummaries/);
  assert.doesNotMatch(accommodation, /indexableAccommodationLandings\(publishedProperties\)/);
  assert.match(accommodation, /accommodationCategories\.map/);
  assert.match(accommodation, /accommodationRegions\.map/);
  assert.match(accommodation, /const structuredListings = initialListings/);
  assert.match(accommodation, /entries=\{initialListings\} complete=\{false\}/);
  assert.match(read("app/lib/public-vacation-search.ts"), /publicVacationLandingSeedProperties[\s\S]*dateQuotes: undefined[\s\S]*roomOptions: undefined/);
  // Bound mounted cards, rather than truncating the count or excluding a cheap
  // match from sorting just because it lies outside the initial metadata cap.
  assert.match(read('app/search/page.tsx'), /initialCount=\{initialResultWindow\}/);
});

test("regional catalog sends filter identities once and restores the exact search inputs", () => {
  const ids = Array.from({ length: 32 }, (_, index) => `amenity-${1000 + index}`);
  const entries = Array.from({ length: 80 }, (_, index) => ({
    slug: `vacation-${index + 1}`,
    price: 500 - index,
    guests: 16,
    bedrooms: 6,
    contact: { phone: "030000000" },
    images: ["/listing-specific.jpg"],
    searchFilterIds: index % 2 ? ids : [...ids].reverse(),
  }));
  entries.push({ slug: "vacation-no-filters", searchFilterIds: [] }, { slug: "vacation-legacy" });
  const packed = JSON.parse(JSON.stringify(packVacationSeed(entries)));
  assert.equal(packed.vacationFilterDictionary.length, ids.length);
  assert.deepEqual(unpackVacationSeed(packed.entries, packed.vacationFilterDictionary), entries);
  assert.ok(Buffer.byteLength(JSON.stringify(packed)) < Buffer.byteLength(JSON.stringify(entries)) * 0.6);
});
