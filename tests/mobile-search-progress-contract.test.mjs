import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const css = await readEffectiveWorldCss();
const editorCss = await readFile(new URL("../app/mobile-polish.css", import.meta.url), "utf8");

test("mobile search opens as one complete editor instead of forcing a location step", () => {
  assert.match(source, /setMobileStep\(desktop \? "location" : "overview"\);\s*setMobileExpanded\(true\);\s*setLocationOpen\(desktop\);/);
  assert.doesNotMatch(source, /className="search-mobile-progress"/);
  assert.match(css, /\.search-box-shell\.mobile-expanded \.search-step:not\(\.active\) \{ display: block; \}/);
});

test("mobile search action remains reachable in every edit state", () => {
  assert.match(css, /\.search-box-shell\.mobile-expanded \.search-submit,[\s\S]*?mobile-step-overview \.search-submit \{ display: flex; \}/);
  assert.doesNotMatch(css, /mobile-step-guests[^{}]*search-submit\s*\{[^}]*display:\s*none/);
  assert.match(source, /className="popover-done" onClick=\{saveGuests\}>שמירת ההרכב/);
  assert.match(source, /function saveGuests\(\)[\s\S]*?closeGuestPicker\(\);/);
  assert.match(css, /\.search-box-shell\.mobile-expanded \.location-list \{[\s\S]*?position: static;[\s\S]*?max-height: none;[\s\S]*?overflow: visible;/);
});

test("the shared search and reset actions are after and outside the scrolling editor", () => {
  assert.match(source, /className="search-editor-viewport"[\s\S]*?editorStep[\s\S]*?<\/div> : fields\}\s*<div className="search-actions">/);
  assert.match(source, /onClick=\{clearMobileSearch\}[\s\S]*?onClick=\{submitSearch\}.*?search-submit__label.*?search-submit__icon/);
  assert.match(source, /embedded=\{mobileExpanded\} editorSelectionRef=\{editorDateSelection\}/);
  assert.match(editorCss, /grid-template-rows: auto minmax\(0, 1fr\) auto/);
  assert.match(editorCss, /\.search-editor-viewport \{[^}]*overflow: auto;/);
  assert.match(editorCss, /\.mobile-expanded \.search-box > \.search-actions \{\s*position: static;\s*display: grid;/);
});
