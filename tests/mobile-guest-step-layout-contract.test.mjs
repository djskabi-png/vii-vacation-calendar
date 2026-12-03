import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readEffectiveWorldCss();

test("mobile guest selection flows directly below its summary without duplicate actions", () => {
  assert.match(css, /\.search-box-shell\.mobile-expanded \.search-step--guests \.search-popover\s*\{[^}]*position:\s*static;[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/);
  assert.doesNotMatch(css, /\.search-box-shell\.mobile-expanded \.vacation-party-picker \.popover-done\s*\{\s*display:\s*none;/);
  const editorCss = readFileSync(new URL("../app/components/inline-search.css", import.meta.url), "utf8");
  assert.match(editorCss, /\.inline-search\[data-mobile-editor\] \.inline-search__layout > \.inline-search__actions\s*\{[^}]*position: sticky/);
  assert.match(editorCss, /\.inline-search \.inline-search__layout > \.inline-search__actions\[data-date-step\] \{ display: none;/);
  const source = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
  assert.match(source, /data-step="guests" id=\{guestsPanelId\}>\{guestPanel\}/);
  assert.equal((source.match(/className="inline-search__submit"/g) || []).length, 1);
});
