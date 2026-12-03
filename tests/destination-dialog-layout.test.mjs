import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const searchBox = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../app/components/inline-search.css", import.meta.url), "utf8");

test("desktop destination choices take the row beneath the inline field", () => {
  assert.match(searchBox, /data-search-field="location"[\s\S]*?data-step="location"/);
  assert.match(styles, /\.inline-search__location \{ grid-column: 1;/);
  assert.match(styles, /\.inline-search__layout > \.inline-search__panel \{ grid-area: 2 \/ 1 \/ 3 \/ -1; \}/);
  assert.match(styles, /\.inline-search__destination-scroll \{[^}]*max-block-size:[^}]*overflow: auto/s);
});

test("destination choices inside a search editor use its existing frame and world navigation", () => {
  assert.match(searchBox, /className="inline-search__destination-panel"[^>]*role="region"/);
  assert.equal((searchBox.match(/<SearchWorldTabs /g) ?? []).length, 1);
  assert.doesNotMatch(searchBox, /className="inline-search__destination-(?:panel|card)"[^>]*(?:role="dialog"|aria-modal)/);
  assert.doesNotMatch(searchBox, /createPortal\([^)]*document\.body/);
});
