import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const header = readFileSync(new URL("../app/site-header.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../app/components/page-shell.tsx", import.meta.url), "utf8");
const styles = readEffectiveWorldCss();

test("one shared header search exposes the worlds inside its editor", () => {
  assert.match(header, /className="header-results-search" data-vii-header-search/);
  assert.doesNotMatch(header, /<WorldSwitcher/);
  assert.match(header, /<SearchBox mode=\{searchMode\} forceExpanded showWorlds initialLocation=\{searchDestination\} onEditorClose=\{closeSearch\} \/>/);
  assert.doesNotMatch(shell, /<WorldSwitcher/);
});

test("search summarizes the world and selection in one accessible button", () => {
  const searchBox = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
  assert.match(searchBox, /header-results-search__title/);
  assert.match(searchBox, /header-results-search__dates/);
  assert.match(searchBox, /header-results-search__party/);
  assert.match(styles, /\.header-results-search \{[^}]*min-height: 48px/);
  assert.match(styles, /\.site-header__results-search:not\(:empty\) \+ \.header-results-search__fallback-copy \{ display: none; \}/);
  assert.doesNotMatch(searchBox, /createPortal\(<button[^>]+header-results-search/);
  assert.match(styles, /\.search-box-shell--header-editor \.search-mobile-worlds \{[^}]*display: block/);
});

test("the global language chooser is available only inside the hamburger", () => {
  assert.equal((header.match(/<LanguageSwitcher compact \/>/g) || []).length, 1);
  assert.match(header, /className="menu-panel__language"/);
  assert.match(shell, /<SiteHeader variant=\{variant\} searchPlace=\{searchPlace\} searchDestination=\{searchDestination\} \/>/);
  assert.doesNotMatch(styles, /\.header-actions > \.language-switcher \{ display: none; \}/);
});
