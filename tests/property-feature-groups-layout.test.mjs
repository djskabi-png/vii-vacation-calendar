import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const css = await readEffectiveWorldCss();
const business = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");

test("desktop amenities keep one disclosure and group expanded facts by supplier topic", () => {
  assert.match(business, /<UnifiedAmenityList groups=\{propertyAmenityGroups\} \/>/);
  assert.doesNotMatch(business, /balanceFeatureGroups|property-feature-groups__column/);
  assert.match(css, /\.unified-amenities__list\s*\{[^}]*display:\s*grid;/s);
  assert.match(css, /\.unified-amenities\s*\{[^}]*border:/s);
  assert.doesNotMatch(css, /\.unified-amenities__group\s*\{[^}]*border:/s);
  assert.match(css, /\.unified-amenities__group \+ \.unified-amenities__group\s*\{[^}]*border-block-start:/s);
  assert.doesNotMatch(css, /\.unified-amenities__list li\s*\{[^}]*border:/s);
});

test("narrow layouts collapse the shared amenity list to one column", () => {
  assert.match(css, /\.unified-amenities__list\s*\{[^}]*grid-template-columns:\s*1fr;/s);
  assert.match(css, /@container \(min-width: 285px\) \{\s*\.unified-amenities__list\s*\{[^}]*repeat\(2,/s);
  assert.match(css, /\.unified-amenities__toggle\s*\{[^}]*min-height:\s*44px/s);
});
