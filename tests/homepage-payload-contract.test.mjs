import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const showcase = readFileSync(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8");
const fallback = readFileSync(new URL("../app/data/home-showcase-fallback.ts", import.meta.url), "utf8");

test("homepage sends only slider data to its hydrated showcase", () => {
  assert.match(page, /from "\.\/data\/home-showcase-fallback"/);
  assert.doesNotMatch(page, /sergey-hourly-catalog|world-data|public-catalog-read|request-catalog-reader/);
  assert.match(fallback, /homeFallbackProperties\.map/);
  assert.match(fallback, /homeShowcaseEvents/);
  assert.match(fallback, /homeShowcaseHourly/);
  assert.doesNotMatch(fallback, /sergey-hourly-catalog|publicCatalog/);
  assert.doesNotMatch(page, /spaPlaces=|publicCatalogSummaries<SpaPlusSite>/);
  assert.match(page, /spaDeals=\{<HomeSpaDealsSeeded \/>\}/);
  assert.match(page, /<Suspense fallback=\{<HomeBodyLoading[^\n]+\/>\}>\s*<HomeBody language=\{language\} \/>/);
  assert.match(page, /<HomeShowcase properties=\{homeShowcaseProperties\} eventPlaces=\{homeShowcaseEvents\}/);
  assert.match(page, /hourlyPlaces=\{homeShowcaseHourly\}/);
  assert.match(showcase, /Pick<Property, "slug" \| "name" \| "location" \| "area" \| "image" \| "videos">\[\]/);
});

test("event listing pages bound preview galleries without dropping venues", () => {
  const eventsPage = readFileSync(new URL("../app/events/page.tsx", import.meta.url), "utf8");
  assert.match(eventsPage, /bundledPublicCatalogSummaries<EventPlace>\("events"\)/, "the events landing must not block first paint on the live catalog database");
  assert.doesNotMatch(eventsPage, /publicCatalogSummaries<EventPlace>\("events"\)/);
  assert.match(eventsPage, /sourceEventPlaces\.map\(\(place\) =>/);
  assert.match(eventsPage, /<Suspense fallback={[\s\S]*?<EventsDiscoveryBody[^>]*searchPlaces={searchPlaces}/);
  assert.match(eventsPage, /const acceptedPlaces = await searchPlaces/);
  assert.match(eventsPage, /new Map\(acceptedPlaces\.map\(place => \[place\.slug, place\]\)\)/);
  assert.match(eventsPage, /const accepted = searchPlacesBySlug\.get\(place\.slug\)/);
  assert.match(eventsPage, /const media = accepted\?\.image \? accepted : place/);
  assert.match(eventsPage, /image: media\.image/);
  assert.match(eventsPage, /images: \(media\.images\?\.length \? media\.images : \[media\.image\]\)\.slice\(0, 3\)/);
  assert.match(eventsPage, /eventPlaces\.map\(\(place\)/);
  assert.doesNotMatch(eventsPage, /sourceEventPlaces\.slice/);
});
