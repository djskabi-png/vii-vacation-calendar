import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("world navigation stays available throughout every public search flow", async () => {
  const [searchBox, switcher, vacationDates, eventDates, spaDates, styles] = await Promise.all([
    read("app/components/search-box.tsx"),
    read("app/components/world-switcher.tsx"),
    read("app/calendar-demo.tsx"),
    read("app/components/event-date-picker.tsx"),
    read("app/components/spa-date-picker.tsx"),
    readEffectiveWorldCss(),
  ]);

  assert.match(searchBox, /showWorlds = true/);
  assert.equal((searchBox.match(/<SearchWorldTabs /g) ?? []).length, 1);
  assert.match(searchBox, /showWorlds && <SearchWorldTabs[^>]*onSelectWorld=\{headerEditor \|\| editorExpanded \? selectEditorWorld : undefined\}/);
  assert.match(searchBox, /function selectEditorWorld[\s\S]*?openEditor\("location"\)/);
  assert.match(switcher, /onNavigate\?: \(\) => void/);
  assert.match(switcher, /router\.push\(href, \{ scroll: false \}\)/);
  assert.match(switcher, /NAVIGATION_START_EVENT/);
  assert.match(switcher, /lastNavigationRef\.current\?\.href === href && performance\.now\(\) < lastNavigationRef\.current\.until/);
  assert.match(switcher, /new CustomEvent\(NAVIGATION_START_EVENT, \{ detail: \{ href \} \}\)/);
  assert.match(switcher, /searchWorldHref\(worldId, location \|\| undefined\)/);
  assert.match(switcher, /cleanVacationPath\(location\)/);
  assert.match(switcher, /spaSearchHref\(spaSearchStateFromValues\(location\)\)/);
  assert.match(switcher, /event\.preventDefault\(\)/);
  assert.match(switcher, /primaryWorlds = \["vacation", "spa", "events", "hourly"\]/);
  assert.match(switcher, /search-world-tabs__menu-head/);
  assert.match(switcher, /closeMoreAndRestoreFocus/);
  assert.match(switcher, /closeOnOutsidePress/);
  assert.match(switcher, /closeOnEscape/);
  assert.match(switcher, /aria-expanded=\{moreOpen\}/);
  assert.match(styles, /search-world-tabs__menu-head/);
  assert.match(styles, /max-height: calc\(100dvh - 96px\)/);
  assert.match(styles, /search-mobile-worlds \.search-world-tabs__menu \{ position: fixed; z-index: 1450; top: 144px/);
  assert.match(styles, /\.search-world-tabs:has\(\.search-world-tabs__more\[open\]\) \{\s*z-index: 1600;\s*\}/);
  assert.match(vacationDates, /SearchWorldTabs active="vacation" onNavigate=\{cancel\}/);
  assert.match(eventDates, /SearchWorldTabs active="events" onNavigate=\{cancel\}/);
  assert.match(eventDates, /mobile-date-skip/);
  assert.match(spaDates, /SearchWorldTabs active="spa" onNavigate=\{cancel\}/);
  assert.match(spaDates, /mobile-date-skip/);
  assert.match(vacationDates, /mobile-date-skip/);
  assert.match(styles, /\.search-world-tabs__options \{[\s\S]*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.search-dialog-worlds/);
  assert.match(styles, /\.search-desktop-worlds \{ padding:/);
  assert.match(styles, /\.search-desktop-worlds \{ display: none; \}/);
});

test("localized home hydration starts from deterministic data and keeps locale-aware links", async () => {
  const [geography, page, showcase] = await Promise.all([
    read("app/components/use-managed-geography.ts"),
    read("app/page.tsx"),
    read("app/components/home-showcase.tsx"),
  ]);

  assert.match(geography, /useState<PublicGeographyNode\[\]>\(\[\]\)/);
  assert.doesNotMatch(geography, /useState<PublicGeographyNode\[\]>\(\(\) => acceptedNodes \|\| \[\]\)/);
  assert.match(page, /localizedPath\("\/guides", locale\)/);
  assert.match(page, /localizedPath\(`\/guides\/\$\{article\.slug\}`, locale\)/);
  assert.match(showcase, /localizedPath\(`\/business\?id=\$\{place\.slug\}`, language\)/);
});
