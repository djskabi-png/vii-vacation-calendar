import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const css = await readEffectiveWorldCss();

test("every expanded world search exposes the shared gift voucher action", () => {
  assert.match(source, /className="inline-search__actions"/);
  assert.match(source, /headerEditor && enabled\("gift-card"\)/);
  assert.match(source, /className="search-gift-card-link"/);
  assert.match(source, /href=\{localizedPath\("\/gift-card", language\)\}/);
  assert.match(source, /translate\("קנה שובר מתנה"\)/);
  assert.match(source, /<GiftIcon \/>/);
});

test("gift voucher action stays compact in the mobile inline search row", async () => {
  const inline = await readFile(new URL("../app/components/inline-search.css", import.meta.url), "utf8");
  assert.match(inline, /\.inline-search__actions \{[^}]*display: flex;[^}]*align-items: center;/s);
  assert.match(css, /\.search-gift-card-link \{[^}]*min-height: 44px;[^}]*font:[^}]*var\(--font-sans\)/s);
  assert.match(inline, /@media \(max-width: 700px\)[\s\S]*\.inline-search__actions \.search-gift-card-link span \{ display: none; \}/);
  assert.match(css, /\.search-gift-card-link \{[^}]*max-width: min\(180px,45vw\)/s);
});
