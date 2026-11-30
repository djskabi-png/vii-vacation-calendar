import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("vacation search preserves every legacy accommodation type", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  for (const label of ["בקתות עץ", "וילות", "דירות נופש", "סוויטות", "מערות", "צימרים מאבן", "צימרים", "מתחמי אירוח", "אוהלים אינדיאנים"]) {
    assert.match(source, new RegExp(label));
  }
  assert.match(source, /<legend>סוגי אירוח/);
  assert.match(source, /className="vacation-more-filters"/);
  assert.doesNotMatch(source, /className="vacation-filter-sections"/);
  assert.match(source, /type="checkbox" checked=\{shownFilters\.selectedTypes\.includes\(item\.label\)\}/);
  assert.match(source, /selectedTypes\.some/);
  assert.match(source, /const normalizedPropertyTypes = propertyTypes\.map/);
  assert.match(source, /matchingTypes\.some\(\(candidate\) =>/);
  assert.match(source, /label: "בקתות עץ", matches: \["בקתת עץ", "בקתות עץ"\]/);
  assert.match(source, /label: "צימרים", matches: \["צימר", "צימרים"\]/);
});

test("vacation accommodation controls keep visible focus and responsive layout", async () => {
  const css = await readEffectiveWorldCss();
  assert.match(css, /\.vacation-filter-sections button:focus-visible/);
  assert.match(css, /\.vacation-type-options[^}]*grid-template-columns:\s*repeat\(2/);
});

test("vacation search includes the complete legacy additional filters", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  for (const heading of ["כללי", "מתחם חיצוני", "מתחם פנימי", "קהלי יעד"]) assert.match(source, new RegExp(heading));
  for (const label of ["נגישות לנכים", "מקבלים בעלי חיים", "רישיון עסק", "חניה חינם", "בריכת שחייה מחוממת ומקורה", "בריכת ילדים", "בריכת שחייה פרטית", "בריכת זרמים", "בריכת שחייה מגודרת", "ג׳קוזי ספא מחומם ומקורה", "מטבח מאובזר", "אינטרנט אלחוטי", "קמין עצים", "עמדת קריוקי", "חדר משחקים", "מתאים לאירועים", "משפחות", "סוויטה לזוגות בלבד", "הצעות נישואין", "שבתות חתן", "חתונות"]) assert.match(source, new RegExp(label));
  assert.match(source, /selectedExtras\.every/);
  assert.match(source, /matchesVacationSearchFilter\(property, id\)/);
  assert.match(source, /label: "חניה חינם", matches: \["חניה חינם"\]/);
  assert.match(source, /label: "מטבח מאובזר", matches: \["מטבח מאובזר"\]/);
  assert.match(source, /label: "מבודדת", matches: \["מבודד", "מבודדת"\]/);
});

test("vacation accessibility uses canonical filter identity in applied and draft states", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  assert.equal((source.match(/matchesVacationSearchFilter\(property, "accessible"\)/g) || []).length, 2);
  assert.doesNotMatch(source, /hasVerifiedAccessibilityFeature\(property\.features\)/);
  assert.match(source, /const matchesExtras = selectedExtras\.every\(\(id\) => \{\s*return matchesVacationSearchFilter\(property, id\)/);
  assert.match(source, /const matchesExtras = shownFilters\.selectedExtras\.every\(\(id\) => \{\s*return matchesVacationSearchFilter\(property, id\)/);
});

test("mobile vacation filters use a draft and apply contract", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  assert.match(source, /const \[draftFilters, setDraftFilters\]/);
  assert.match(source, /function openFiltersPanel\(trigger: HTMLElement, section\?: "types" \| "more"\)/);
  assert.match(source, /function closeFiltersPanel\(\)/);
  assert.match(source, /function applyFilters\(\)/);
  assert.match(source, /onClick=\{applyFilters\}/);
  assert.match(source, /onClick=\{closeFiltersPanel\}/);
  assert.match(source, /checked=\{shownFilters\.selectedTypes\.includes\(item\.label\)\}/);
  assert.match(source, /function toggleType\(nextType: string\)/);
  assert.match(source, /types: draftFilters\.selectedTypes\.length > 1/);
  assert.match(source, /draftResultCount/);
  assert.doesNotMatch(source, /type="radio" name="vacation-accommodation-type"/);
});

test("mobile vacation filter actions stay fixed below the single filter scroll area", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  const css = await readEffectiveWorldCss();
  const mobileCss = await readFile(new URL("app/mobile-stability.css", root), "utf8");
  assert.match(source, /className="filter-panel__scroll"/);
  assert.match(source, /className="filter-panel__actions"/);
  assert.match(css, /\.filter-panel\.open \.filter-panel__scroll[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.filter-panel\.open \.filter-panel__actions[^}]*flex:\s*none/);
  assert.match(css, /\.filter-panel\.open \.filter-panel__actions[^}]*border-top:/);
  assert.match(mobileCss, /\.filter-panel\.open \.filter-panel__scroll \{[^}]*padding-inline-end:\s*12px;[^}]*scroll-padding-inline-end:\s*12px;[^}]*scrollbar-width:\s*thin/);
  assert.match(mobileCss, /\.filter-panel\.open \.filter-panel__scroll::-webkit-scrollbar \{[^}]*width:\s*7px/);
});

test("vacation type choices are OR filters while additional choices are cumulative AND filters", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  assert.match(source, /function matchesAnyAccommodationType\(propertyTypes: readonly string\[\], selectedTypes: string\[\]/);
  assert.match(source, /if \(selectedTypes\.length === 0\) return true/);
  assert.match(source, /return selectedTypes\.some/);
  assert.match(source, /matchesAnyAccommodationType\(propertyAccommodationTypes\(property\), selectedTypes, landing\)/);
  assert.match(source, /matchesAnyAccommodationType\(propertyAccommodationTypes\(property\), shownFilters\.selectedTypes, landing\)/);
  assert.match(source, /selectedExtras\.every/);
  assert.match(source, /shownFilters\.selectedExtras\.every/);
  assert.match(source, /\.\.\.selectedTypes\.map\(\(selectedType\) => \(\{ id: `type-\$\{selectedType\}`/);
});

test("regional vacation pages never serialize the all-types default as an active type", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  assert.match(source, /function normalizedLandingType\(landing\?: SearchLandingContext\)/);
  assert.match(source, /return normalized === "הכל" \? null : normalized/);
  assert.match(source, /const landingType = normalizedLandingType\(landing\)/);
  assert.doesNotMatch(source, /landing\?\.type \? \[normalizeAccommodationType\(landing\.type\)\] : \[\]/);
});

test("additional vacation filters replace duplicated search fields with a real price range", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  const css = await readEffectiveWorldCss();
  assert.doesNotMatch(source, /label="אזור" value=\{shownFilters\.area\}/);
  assert.doesNotMatch(source, /<legend>כמות אורחים מינימלית<\/legend>/);
  assert.match(source, /<legend>מחיר ללילה<\/legend>/);
  assert.doesNotMatch(source, /className="vacation-price-filter__range"/);
  assert.match(source, /className="vacation-price-filter__summary"/);
  assert.match(source, /vacationCatalogDisplayedPrice\(property, startingPrices\[property\.slug\], property\.price\)/);
  assert.match(source, /minPrice: draftFilters\.minPrice === VACATION_PRICE_MIN/);
  assert.match(source, /maxPrice: draftFilters\.maxPrice === VACATION_PRICE_MAX/);
  assert.match(source, /params\.get\("minPrice"\)/);
  assert.match(source, /params\.get\("maxPrice"\)/);
  assert.match(css, /\.vacation-price-filter__inputs/);
  assert.match(css, /\.vacation-price-filter__summary/);
  assert.match(css, /\.vacation-price-input:focus-within/);
});

test("vacation price fields support natural mobile editing without per-keystroke rounding", async () => {
  const source = await readFile(new URL("app/search/page.tsx", root), "utf8");
  assert.match(source, /function VacationPriceInput\(/);
  assert.match(source, /type="text"\s+inputMode="numeric"\s+pattern="\[0-9\]\*"/);
  assert.match(source, /window\.requestAnimationFrame\(\(\) => input\.select\(\)\)/);
  assert.match(source, /selectOnNextClickRef\.current = false;\s+event\.currentTarget\.select\(\)/);
  assert.match(source, /event\.currentTarget\.value\.replace\(\/\\D\/g, ""\)/);
  const inputChange = source.match(/onChange=\{\(event\) => \{([\s\S]*?)\}\}\s+onBlur=\{commitDraft\}/)?.[1] || "";
  assert.match(inputChange, /setDraftValue\(digitsOnly\)/);
  assert.doesNotMatch(inputChange, /onValueChange/);
  assert.match(source, /onBlur=\{commitDraft\}/);
  assert.match(source, /onValueChange\(committedValue\)/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /event\.stopPropagation\(\)/);
  assert.doesNotMatch(source, /Math\.round\(parsed \/ VACATION_PRICE_STEP\)/);
  assert.doesNotMatch(source, /type="number" inputMode="numeric"[^>]*aria-label="מחיר (?:מינימום|מקסימום) בשקלים"/);
});
