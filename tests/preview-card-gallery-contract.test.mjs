import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import { readWorldDataSource } from "./helpers/world-data-source.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const gallery = fs.readFileSync(new URL("../app/components/preview-card-gallery.tsx", import.meta.url), "utf8");
const discovery = fs.readFileSync(new URL("../app/components/discovery-card.tsx", import.meta.url), "utf8");
const eventCard = fs.readFileSync(new URL("../app/components/event-result-card.tsx", import.meta.url), "utf8");
const worldData = readWorldDataSource();
const css = readEffectiveWorldCss();

test("shared preview gallery isolates image navigation from the card link", () => {
  assert.match(gallery, /event\.preventDefault\(\);\s*event\.stopPropagation\(\)/s);
  assert.match(gallery, /disabled=\{previousDisabled\}/);
  assert.match(gallery, /disabled=\{nextDisabled\}/);
  assert.match(gallery, /galleryImages\.length > 1/);
  assert.match(gallery, /onTouchStart/);
  assert.match(gallery, /onTouchEnd/);
});

test("discovery and event cards use the same browse-before-entry control", () => {
  assert.match(discovery, /PreviewCardGallery/);
  assert.match(discovery, /item\.images \|\| \[\]/);
  assert.match(eventCard, /PreviewCardGallery/);
  assert.match(eventCard, /\[place\.image, \.\.\.place\.images\]/);
  assert.match(eventCard, /photoCountCopy\[language\]/);
  assert.match(eventCard, /ru: "фото"/);
});

test("spa listing projection keeps venue gallery independent from package media", () => {
  const projection = fs.readFileSync(new URL("../app/lib/spa-discovery-card.ts", import.meta.url), "utf8");
  assert.match(projection, /images:\s*\[\.\.\.new Set\(\[/);
  assert.match(projection, /site\.image/);
  assert.match(projection, /site\.gallery/);
  assert.match(projection, /package photos stay on[\s\S]{0,40}package cards/i);
  assert.doesNotMatch(projection, /site\.packages\.map\(\(pack\) => pack\.image\)/);
});

test("active and unavailable arrows have distinct visible states", () => {
  assert.match(css, /\.preview-card-gallery__arrow \{[^}]*background:\s*var\(--image-control-blue\)/s);
  assert.match(css, /\.preview-card-gallery__arrow:disabled \{[^}]*background:\s*rgba\(255,255,255,\.82\)[^}]*opacity:\s*\.52/s);
  assert.match(css, /\.preview-card-gallery__arrow \{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
});
