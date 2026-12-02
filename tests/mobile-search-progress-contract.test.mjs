import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../app/components/inline-search.css", import.meta.url), "utf8");

test("mobile search exposes a single step with the remaining fields still available", () => {
  assert.match(source, /const \[activeStep, setActiveStep\] = useState<SearchStep \| null>/);
  for (const step of ["location", "dates", "guests", "price"]) assert.match(source, new RegExp(`data-search-field="${step}"`));
  assert.match(css, /\.inline-search__layout \{ display: flex; flex-direction: column;/);
});

test("date selection keeps the main action visible on desktop and leaves mobile staged", () => {
  assert.match(css, /\.inline-search__actions \{[^}]*position: sticky;\s*inset-block-end: 0;/);
  assert.match(source, /className="inline-search__actions" data-date-step=\{calendarOpen \|\| undefined\}/);
  assert.match(css, /@media \(max-width: 700px\), \(max-width: 1024px\) and \(hover: none\) and \(pointer: coarse\) \{\s*\.inline-search \.inline-search__layout > \.inline-search__actions\[data-date-step\] \{ display: none; \}/);
  assert.match(source, /className="popover-done inline-search__save-party" onClick=\{saveGuests\}/);
  assert.match(css, /\.inline-search__save-party \{ display: none; \}/);
  assert.match(css, /@media \(min-width: 1025px\) and \(hover: hover\) and \(pointer: fine\) \{\s*\.inline-search__panel \.inline-search__save-party \{\s*display: block;/);
  assert.match(source, /function saveGuests\(\) \{\s*setActiveStep\(null\);\s*focusSearchSubmit\(\)/);
});

test("reset and submit are shared and unconfirmed typing cannot submit", () => {
  assert.match(source, /className="inline-search__actions"[\s\S]*?onClick=\{clearSearch\}[\s\S]*?onClick=\{submitSearch\}/);
  assert.match(source, /className="inline-search__reset" onClick=\{clearSearch\}>\s*<X aria-hidden="true" \/><span>\{\{ he: "ניקוי"/);
  assert.match(source, /disabled=\{isSearching \|\| hasLocationQuery \|\| calendarOpen\} aria-busy=\{isSearching\}><span>\{translate\("חיפוש"\)\}<\/span><SearchIcon \/>/);
  assert.match(source, /function submitSearch\(\) \{\s*if \(hasLocationQuery \|\| calendarOpen\) return;/);
});
