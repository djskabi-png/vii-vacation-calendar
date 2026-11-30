import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const css = await readEffectiveWorldCss();
const mobileCss = await readFile(new URL("../app/mobile-stability.css", import.meta.url), "utf8");

test("mobile search opens as one complete editor instead of forcing a location step", () => {
  assert.match(source, /setMobileStep\("overview"\); setMobileExpanded\(true\); setLocationOpen\(false\);/);
  assert.doesNotMatch(source, /className="search-mobile-progress"/);
  assert.match(css, /\.search-box-shell\.mobile-expanded \.search-step:not\(\.active\) \{ display: block; \}/);
});

test("mobile search action remains reachable in every edit state", () => {
  assert.match(css, /\.search-box-shell\.mobile-expanded \.search-submit,[\s\S]*?mobile-step-overview \.search-submit \{ display: flex; \}/);
  assert.match(source, /className="popover-done" onClick=\{saveVacationParty\}>שמירת ההרכב/);
  assert.match(source, /function saveVacationParty\(\)[\s\S]*?closeGuestPicker\(\);/);
  assert.match(css, /\.search-box-shell\.mobile-expanded \.location-list \{[\s\S]*?position: static;[\s\S]*?max-height: none;[\s\S]*?overflow: visible;/);
});

test("the scrollable destination choices follow the date and party controls", () => {
  assert.match(source, /search-step--dates[\s\S]*?search-step--guests[\s\S]*?location-list--progressive/);
  assert.match(source, /autoFocus=\{!mobileExpanded\}/);
  assert.match(mobileCss, /:has\(> \.location-list--progressive\) \{[^}]*overflow-y: hidden;/);
  assert.match(mobileCss, /> \.location-list--progressive \{[^}]*flex: 1 1 0;[^}]*min-height: 0;/);
  assert.match(mobileCss, /\.location-list--progressive > \.location-list__body \{[^}]*min-height: 0;[^}]*flex: 1;/);
  assert.match(css, /\.location-list__content \{[^}]*overflow-y: auto;/);
  assert.match(mobileCss, /:has\(> \.location-list--progressive\) > \.search-actions \{[^}]*position: static;/);
});
