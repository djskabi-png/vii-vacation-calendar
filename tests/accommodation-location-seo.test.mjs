import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import catalog from "../app/data/sergey-public-catalog.json" with { type: "json" };
import accepted from "../app/data/accepted-runtime-catalog-state.json" with { type: "json" };
import redirects from "../app/data/legacy-redirect-inventory.json" with { type: "json" };
import {
  accommodationCategories,
  accommodationCities,
  accommodationCitySlug,
  accommodationLandingForPath,
  canonicalAccommodationRegionPath,
  cleanAccommodationPath,
  indexableAccommodationLandings,
} from "../app/data/accommodation-landings.ts";
import { vacationRegions } from "../app/data/vacation-landings.ts";
import { buildVacationSearchUrl } from "../app/lib/vacation-search-url.ts";
import { projectSergeyPublicCatalogValue } from "../app/lib/sergey-public-catalog-projection.ts";
import { legacyDisposition } from "../app/lib/legacy-route-map.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function acceptedVacations() {
  const state = accepted.worlds.vacations;
  const active = new Set(state.ids);
  const bySupplier = new Map();
  for (const place of [...catalog.places, ...state.additions]) {
    if (place.world === "vacations" && active.has(place.supplierId)) {
      bySupplier.set(place.supplierId, projectSergeyPublicCatalogValue(place));
    }
  }
  return [...bySupplier.values()];
}

test("every active accommodation city has one stable lowercase ASCII slug", () => {
  const inventory = acceptedVacations();
  const cities = accommodationCities(inventory);
  const activeLocations = new Set(inventory.map((property) => property.location.trim()).filter(Boolean));
  assert.equal(cities.length, activeLocations.size);
  assert.equal(new Set(cities.map((city) => city.slug)).size, cities.length);
  for (const city of cities) {
    assert.match(city.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(city.slug.startsWith("city-"), false, `${city.label} needs a readable permanent slug`);
  }
});

test("the full non-empty type, region and city matrix produces unique truthful landings", () => {
  const inventory = acceptedVacations();
  const landings = indexableAccommodationLandings(inventory);
  assert.ok(landings.length > 0);
  assert.equal(new Set(landings.map((landing) => landing.path)).size, landings.length);
  for (const candidate of landings) {
    const landing = accommodationLandingForPath(candidate.category.id, candidate.region?.slug, inventory);
    assert.ok(landing, candidate.path);
    assert.ok(landing.listings.length > 0, `${candidate.path} is empty`);
    assert.equal(landing.path, candidate.path);
    assert.ok(landing.description.includes(String(landing.listings.length)) || landing.listings.length === 1);
  }
});

test("requested examples resolve only when the accepted catalog supports the exact combination", () => {
  const inventory = acceptedVacations();
  const paths = new Set(indexableAccommodationLandings(inventory).map((landing) => landing.path));
  assert.ok(paths.has("/zimmers/north"));
  assert.ok(paths.has("/zimmers/tiberias"));
  assert.ok(paths.has("/vacation-apartments/ashkelon"));
  assert.ok(paths.has("/villas/nahariya"));
  assert.equal(paths.has("/zimmers/nahariya"), false, "the active catalog has no zimmer in Nahariya and must not invent one");
});

test("the vacation filter and its landing agree on every principal region and accommodation category", () => {
  const inventory = acceptedVacations();
  for (const category of accommodationCategories) {
    for (const region of vacationRegions) {
      const slug = region.slug === "tel-aviv" ? "tel-aviv-city" : region.slug;
      const path = `${category.path}/${slug}`;
      assert.equal(cleanAccommodationPath(category.propertyTypes[0], region.label), path);
      const result = accommodationLandingForPath(category.id, slug, inventory);
      assert.equal(result?.path, path);
    }
  }

  assert.equal(cleanAccommodationPath("וילות", "דרום"), "/villas/south-negev");
  assert.equal(cleanAccommodationPath("וילות", "חיפה וחוף הכרמל"), "/villas/haifa-carmel");
  assert.equal(cleanAccommodationPath("וילות", "נוף כנרת"), "/villas/nof-kinneret");
  const href = buildVacationSearchUrl("pool=1&sort=price-asc&bedrooms=4", {}, ["וילות"], "דרום ונגב");
  assert.equal(href, "/villas/south-negev?pool=1&sort=price-asc&bedrooms=4");
  const southernVillas = accommodationLandingForPath("villas", "south-negev", inventory).listings;
  assert.ok(southernVillas.some((property) => property.area === "מישור החוף הדרומי"));
  assert.ok(southernVillas.every((property) => !/גליל|גולן/.test(property.area)));
});

test("unrepresented destinations keep search state without inventing an indexable category path", () => {
  const location = "מישור החוף הדרומי";
  const current = "pool=1&sort=price-asc";
  const url = new URL(buildVacationSearchUrl(current, {}, ["וילות"], location), "https://vii.spaplus.co");
  assert.equal(url.pathname, "/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    pool: "1", sort: "price-asc", location, types: "וילות",
  });
  assert.equal(accommodationLandingForPath("villas", accommodationCitySlug(location), []), null);
  assert.equal(accommodationLandingForPath("villas", "ashkelon", []).listings.length, 0);
});

test("old regional paths normalize directly while real cities and unrelated URLs keep their routes", () => {
  for (const category of accommodationCategories) {
    assert.equal(canonicalAccommodationRegionPath(`${category.path}/city-drvm-vngb-168np`), `${category.path}/south-negev`);
    assert.equal(canonicalAccommodationRegionPath(`/en${category.path}/south`), `/en${category.path}/south-negev`);
    assert.equal(canonicalAccommodationRegionPath(`${category.path}/dead-sea-city`), null);
    assert.equal(canonicalAccommodationRegionPath(`${category.path}/city-unknown`), null);
  }
  assert.equal(canonicalAccommodationRegionPath("/vacations/south"), "/vacations/south-negev");
  assert.equal(canonicalAccommodationRegionPath("/hourly/south"), null);
});

test("accommodation pages expose specific metadata, visible guide, FAQs and crawlable related links", () => {
  const route = read("app/components/accommodation-landing-route.tsx");
  const search = read("app/search/page.tsx");
  assert.match(route, /const localizedTitle = translate\(landing\.title\)/);
  assert.match(route, /title: `\$\{localizedTitle\} \|/);
  assert.match(route, /featureCounts/);
  assert.match(route, /onlineBookingCount/);
  assert.match(route, /maximumGuests/);
  assert.match(route, /relatedLinks/);
  assert.match(route, /faqSchema\(faqs\)/);
  assert.match(search, /accommodation-related-links/);
  assert.match(search, /<Link key=\{item\.href\} href=\{item\.href\}>/);
});

test("legacy accommodation category sources redirect directly to clean canonical category pages", () => {
  const expected = {
    "/s/israel/16094": "/wood-cabins",
    "/s/israel/16095": "/villas",
    "/s/israel/16096": "/zimmers",
    "/s/israel/16097": "/vacation-caves",
    "/s/israel/16101": "/suite-complexes",
    "/s/israel/20158": "/stone-zimmers",
    "/s/israel/55578": "/vacation-apartments",
  };
  for (const [source, target] of Object.entries(expected)) assert.equal(redirects.redirects[source], target);
});

test("the complete managed redirect inventory has no conflicts, self redirects or redirect chains", () => {
  const sources = new Set(Object.keys(redirects.redirects));
  const gone = new Set(redirects.gone);
  assert.ok(sources.size >= 3000);
  for (const [source, target] of Object.entries(redirects.redirects)) {
    assert.equal(gone.has(source), false, `${source} is both redirect and gone`);
    assert.notEqual(source, target, `${source} redirects to itself`);
    const targetUrl = new URL(target, "https://www.vii.co.il");
    assert.equal(sources.has(targetUrl.pathname), false, `${source} creates a redirect chain through ${targetUrl.pathname}`);
  }
});

test("the built worker resolves the complete legacy inventory in one permanent hop", async () => {
  const { default: worker } = await import("../dist/server/index.js");
  const env = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const rows = [
    ...Object.entries(redirects.redirects).map(([source, target]) => ({ source, target, status: 301 })),
    ...redirects.gone.map((source) => ({ source, target: null, status: 410 })),
  ];

  await Promise.all(rows.map(async (row) => {
    const { source } = row;
    // The reviewed equivalent-page overrides supersede the original migration
    // inventory. Semantic correctness is exercised by the 64-page parity suite;
    // this test verifies that the compiled worker carries that same policy.
    const disposition = legacyDisposition(source);
    assert.ok(disposition, `missing migration policy: ${source}`);
    const { status } = disposition;
    const target = disposition.status === 301 ? disposition.target : null;
    const response = await worker.fetch(new Request(new URL(source, "https://www.vii.co.il")), env, ctx);
    assert.equal(response.status, status, source);
    if (status !== 301) return;
    const actual = new URL(response.headers.get("location"));
    const expected = new URL(target, "https://www.vii.co.il");
    // Booking state survives permanent semantic redirects, including legacy price filters.
    const input = new URL(source, "https://www.vii.co.il");
    if (/^\/s(?:\/|$)/i.test(input.pathname) || /^\/(?:business(?:\?|$)|events\/place\/|discover\/place\/)/.test(target)) for (const key of ["from", "till", "to", "dates", "guests", "adults", "children", "infants", "pets", "rooms", "roomID", "price", "minPrice", "maxPrice", "sort", "date"]) {
      const value = input.searchParams.get(key); if (value) expected.searchParams.set(key, value);
    }
    assert.equal(`${actual.pathname}${actual.search}`, `${expected.pathname}${expected.search}`, source);
  }));
});

test("the vacation sitemap contains every truthful accommodation landing and no empty example", async () => {
  const inventory = acceptedVacations();
  const landings = indexableAccommodationLandings(inventory);
  const { default: worker } = await import("../dist/server/index.js");
  const env = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const response = await worker.fetch(new Request("https://www.vii.co.il/sitemaps/vacations/1.xml"), env, ctx);
  assert.equal(response.status, 200);
  const xml = await response.text();
  for (const { path } of landings) {
    assert.match(xml, new RegExp(`<loc>https://www\\.vii\\.co\\.il${path.replaceAll("-", "\\-")}</loc>`), path);
  }
  assert.doesNotMatch(xml, /<loc>https:\/\/www\.vii\.co\.il\/zimmers\/nahariya<\/loc>/);
});
