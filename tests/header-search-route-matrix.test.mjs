import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { hasInPageSearchSurface, showsHeaderSearch } from "../app/lib/header-search-visibility.ts";

const inPageSearchRoutes = [
  "/",
  "/search",
  "/search/vacations/pool",
  "/vacations/center",
  "/vacations/near-me",
  "/vacations/search/north",
  "/villas",
  "/villas/north",
  "/zimmers/center",
  "/wood-cabins/south-negev",
  "/events",
  "/events/search/center",
  "/events/search/center/lofts",
  "/events/near-me",
  "/spas",
  "/spas/near-me",
  "/spas/search/center",
  "/spas/spa-with-pool",
  "/hourly",
  "/hourly/near-me",
  "/hourly/search/center",
  "/providers",
  "/providers/photographers",
  "/providers/near-me",
  "/guides",
  "/attractions",
  "/attractions/explore/family",
  "/attractions/near-me",
  "/trails",
  "/trails/explore/water",
  "/trails/near-me",
];

const standaloneRoutes = [
  "/business",
  "/events/place/rose-gold",
  "/events/friday",
  "/events/thursday",
  "/events/last-minute",
  "/spas/today",
  "/spas/tomorrow",
  "/spas/day/sunday",
  "/trails/banias",
  "/discover/place/spa-25",
  "/guides/article/example",
  "/holidays",
  "/account",
  "/legal/privacy",
];

test("every route family with an in-page search suppresses the header shortcut", () => {
  for (const route of inPageSearchRoutes) assert.equal(hasInPageSearchSurface(route), true, route);
});
test("detail, deal and editorial routes without an in-page search keep the shortcut", () => {
  for (const route of standaloneRoutes) assert.equal(hasInPageSearchSurface(route), false, route);
});

test("landing pages keep their inline search and result pages keep the header editor", () => {
  for (const route of ["/", "/events", "/spas", "/spas/", "/hourly", "/providers", "/guides", "/attractions", "/trails"]) {
    assert.equal(showsHeaderSearch(route, new URLSearchParams("utm_source=home")), false, route);
  }
  for (const [route, query] of [
    ["/search", ""],
    ["/vacations/center", "from=2026-12-20&till=2026-12-23"],
    ["/events/search/center", ""],
    ["/spas/search/center", ""],
    ["/hourly", "maxPrice=250"],
    ["/hourly/search/center", ""],
    ["/business", "id=vacation-279"],
  ]) assert.equal(showsHeaderSearch(route, new URLSearchParams(query)), true, route);
});

test("the shared header exposes a fallback for routes without a result editor", async () => {
  const [header, visibility] = await Promise.all([
    readFile(new URL("../app/site-header.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/header-search-visibility.ts", import.meta.url), "utf8"),
  ]);
  assert.match(header, /className="header-results-search" data-vii-header-search/);
  assert.match(header, /header-results-search__fallback-copy/);
  assert.doesNotMatch(visibility, /useEffect|querySelector|MutationObserver|setTimeout/);
});
