import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("closing the guest section keeps the search and chosen guests available", async () => {
  const source = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/components/inline-search.css", import.meta.url), "utf8");
  assert.match(source, /aria-expanded=\{guestOpen\} aria-controls=\{guestOpen \? guestsPanelId : undefined\}/);
  assert.match(source, /if \(guestOpen\) setActiveStep\(null\);\s*else \{ openEditor\("guests"\); focusStep\("guests"\); \}/);
  assert.match(source, /function saveGuests\(\) \{\s*setActiveStep\(null\);\s*focusSearchSubmit\(\);\s*\}/);
  assert.match(source, /className="inline-search__submit" onClick=\{submitSearch\} disabled=\{isSearching \|\| hasLocationQuery \|\| calendarOpen\}/);
  assert.match(styles, /\.inline-search\[data-mobile-editor\] \.inline-search__layout > \.inline-search__actions\s*\{[^}]*position: sticky/);
});
