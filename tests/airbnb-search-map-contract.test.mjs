import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import { readMapImplementation } from "./helpers/map-implementation-source.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("map viewport changes results only after an explicit search-this-area action", () => {
  const map = readMapImplementation();
  const layoutSync = read("app/lib/map/map-layout-sync.ts");
  assert.match(map, /searchArea: "חיפוש באזור הזה"/);
  assert.match(map, /onVisiblePlaceIdsChange\?: \(ids: string\[\]\) => void/);
  assert.match(map, /visiblePlaceIdsCallback\.current\?\.\(pendingVisibleIds\)/);
  assert.match(map, /map\.on\("dragend", \(\) => \{[\s\S]*?reportVisiblePlaces\(true\);[\s\S]*?\}\)/);
  assert.match(map, /map\.on\("zoomend", \(\) => \{[\s\S]*?renderMarkers\(\);[\s\S]*?reportVisiblePlaces\(true\);[\s\S]*?\}\)/);
  assert.match(map, /onClick=\{applyVisibleArea\}/);
  assert.match(map, /suppressViewportPrompt\.current = true/);
  assert.match(map, /createMapLayoutSynchronizer\(map, container\)/);
  assert.match(map, /layoutSync\?\.sync\(\)/);
  assert.match(layoutSync, /map\.invalidateSize\(\{ animate: false, pan: false \}\)/);
  assert.match(map, /focusInitialPlaces\(\)/);
  assert.match(map, /suppressViewportPrompt\.current = false/);
  assert.match(map, /marker\.on\("mouseover", \(\) => activePlaceCallback\.current\?\.\(id\)\)/);
  assert.doesNotMatch(map, /marker\.on\("mouseover"[\s\S]{0,180}reportVisiblePlaces/);
});

test("opening and closing a map clears stale viewport-only results", () => {
  for (const [path, resultCollection] of [
    ["app/search/page.tsx", "resultSet"],
    ["app/events/search/page.tsx", "resultSet"],
    ["app/components/hourly-results.tsx", "resultItems"],
    ["app/attractions/attractions-explorer.tsx", "resultItems"],
    ["app/components/world-map-results.tsx", "resultItems"],
  ]) {
    const source = read(path);
    assert.match(source, new RegExp(`if \\(!mapOpen \\|\\| !mapVisibleIds\\) return ${resultCollection}`));
    assert.match(source, /setMapVisibleIds\(null\)/);
  }
});

test("map selection is keyboard-safe, localized, and responsive", () => {
  const map = readMapImplementation();
  const styles = readEffectiveWorldCss();
  assert.match(map, /event\.key === "Escape"/);
  assert.match(map, /marker\?\.getElement\(\)\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(map, /Interactive places map/);
  assert.match(map, /Интерактивная карта мест/);
  assert.match(map, /Carte interactive des lieux/);
  assert.match(styles, /inset-inline-start: 16px/);
  assert.match(styles, /inset-inline: 10px/);
  assert.match(styles, /saturate\(\.76\) contrast\(\.94\) brightness\(1\.06\)/);
});

test("desktop vacation map uses the shared bounded rail and reuses the main destination picker", () => {
  const search = read("app/search/page.tsx");
  const searchBox = read("app/components/search-box.tsx");
  const map = readMapImplementation();
  const styles = readEffectiveWorldCss();
  assert.match(search, /<MapSplitResultList items=\{displayedResults\}/);
  assert.match(search, /activeId=\{activeMapPropertyId\}/);
  assert.match(search, /className="map-location-control"/);
  assert.match(search, /setOpenLocationRequest\(\(value\) => value \+ 1\)/);
  assert.match(searchBox, /openLocationRequest = 0/);
  assert.match(searchBox, /openLocationRequest/);
  assert.match(map, /const clusterGrid = new Map<string, number\[\]>\(\)/);
  assert.doesNotMatch(map, /clusters\.find\(\(entry\) => entry\.point\.distanceTo\(point\) < threshold\)/);
  assert.match(styles, /\.map-location-control \{/);
  assert.match(styles, /@media \(max-width: 1100px\)[\s\S]*\.map-pane-toolbar \{ display: none; \}/);
});

test("all map result worlds apply viewport ids to their list", () => {
  for (const path of [
    "app/search/page.tsx",
    "app/events/search/page.tsx",
    "app/components/hourly-results.tsx",
    "app/attractions/attractions-explorer.tsx",
    "app/components/world-map-results.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /mapVisibleIds/);
    assert.match(source, /onVisiblePlaceIdsChange=/);
  }
});

test("filter changes create restorable history entries", () => {
  const routerPaths = [
    "app/events/search/page.tsx",
    "app/components/hourly-results.tsx",
    "app/components/world-map-results.tsx",
  ];
  for (const path of routerPaths) {
    const source = read(path);
    assert.match(source, /router\.push/);
    if (path === "app/events/search/page.tsx") {
      assert.match(source, /function updateUrl[\s\S]*?history\.pushState/);
      assert.equal(source.match(/history\.replaceState/g)?.length, 1);
      assert.match(source, /if \(!eventFrom \|\| searchParams\.get\("guests"\)\) return;[\s\S]*?searchParams\.set\("guests", String\(availabilityGuests\)\);\s*window\.history\.replaceState/);
    } else assert.doesNotMatch(source, /history\.replaceState/);
  }
  const nativePaths = [
    "app/attractions/attractions-explorer.tsx",
    "app/trails/trails-explorer.tsx",
    "app/components/provider-results.tsx",
  ];
  for (const path of nativePaths) {
    const source = read(path);
    if (path === "app/components/provider-results.tsx") {
      assert.match(source, /window\.history\[replace \? "replaceState" : "pushState"\]/);
      assert.match(source, /updateUrl\(\{ q: value\.trim\(\) \}, true\)/);
      assert.match(source, /updateUrl\(\{ region: value \}\)/);
    } else {
      assert.match(source, /history\.pushState/);
      assert.doesNotMatch(source, /history\.replaceState/);
    }
  }
  assert.match(read("app/search/page.tsx"), /router\.push\(/);
});
