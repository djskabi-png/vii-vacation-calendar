import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { searchPlaceInventory } from "../app/data/search-place-inventory.ts";
import { matchingNamedPlaces } from "../app/lib/destination-picker.ts";

const searchBox = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const localeProvider = await readFile(new URL("../app/i18n/locale-provider.tsx", import.meta.url), "utf8");

test("destination search indexes named places in every bookable world", () => {
  assert.match(searchBox, /discoveryJson[\s\S]*?view=lookup/);
  const cases = [
    ["vacation", { slug: "vacation-123", name: "גני הצפון" }, "/business?id=vacation-123"],
    ["events", { slug: "event-123", name: "גני הצפון" }, "/events/place/event-123"],
    ["events", { slug: "event-124", sourcePropertySlug: "vacation-123", name: "גני הצפון" }, "/business?id=vacation-123&mode=events"],
    ["spa", { id: 123, title: "גני הצפון", city: "חיפה" }, "/discover/place/spa-123"],
    ["hourly", { id: "hourly-123", name: "גני הצפון" }, "/discover/place/hourly-123"],
  ];
  for (const [world, source, href] of cases) {
    const places = searchPlaceInventory(world, [{ location: "חיפה", ...source }]);
    const translate = text => text;
    for (const query of ["גני הצפון", "חיפה"]) {
      assert.equal(matchingNamedPlaces(places, query, 3, translate)[0]?.href, href);
    }
  }
});

test("named places and areas share the same row treatment and use distinct icons", () => {
  assert.ok(searchBox.includes("<QuickChoiceIcon name={place.level} /><span><strong>{translate(place.value)}"));
  assert.ok(searchBox.includes("<PlaceIcon /><span><strong>{name}"));
  assert.match(searchBox, /const placeHref = localizedPath\(place\.href, language\)/);
  assert.match(searchBox, /<button type="button" role="option"[^>]*className="inline-search__option"/);
  assert.match(searchBox, /<Link[^>]*role="option"[^>]*className="inline-search__option" href=\{placeHref\}[^>]*target="_blank"/);
});

test("opening a named place navigates directly in every world", () => {
  assert.match(searchBox, /localizedPath\(place\.href, language\)/);
  assert.match(searchBox, /onClick=\{event => openPlaceInSameTabOnMobile\(event, placeHref\)\}/);
  assert.match(searchBox, /placeInventoryError && <div[^>]+><p role="alert">/);
  assert.doesNotMatch(searchBox, /choosePlace/);
  assert.doesNotMatch(searchBox, /selectedPlaceRef/);
});

test("new place-search copy is localized in English, Russian and French", () => {
  assert.equal((localeProvider.match(/"הקלידו עיר, אזור או שם מקום"/g) ?? []).length, 3);
  assert.equal((localeProvider.match(/"מקומות מתאימים"/g) ?? []).length, 3);
  assert.equal((localeProvider.match(/"אזורים ויישובים"/g) ?? []).length, 3);
});
