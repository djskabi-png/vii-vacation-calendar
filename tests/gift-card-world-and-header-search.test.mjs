import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("gift card is a fully controllable world with public entry points and indexing gated by one state", async () => {
  const [availability, admin, layout, header, footer, home, search, corporate, sitemap, labels] = await Promise.all([
    read("app/lib/world-availability.ts"),
    read("app/admin/worlds/page.tsx"),
    read("app/layout.tsx"),
    read("app/site-header.tsx"),
    read("app/components/site-footer.tsx"),
    read("app/page.tsx"),
    read("app/components/search-box.tsx"),
    read("app/corporate/page.tsx"),
    read("app/lib/sitemap-inventory.ts"),
    read("app/admin/contact-visibility-labels.ts"),
  ]);

  assert.match(availability, /controllableWorlds = \[[^\]]*"gift-card"/s);
  assert.match(availability, /path\.startsWith\("\/gift-card"\)/);
  assert.match(admin, /contactWorldLabels as labels/);
  assert.match(labels, /"gift-card": "גיפט קארד"/);
  assert.match(layout, /\["gift-card", "\/gift-card"\]/);
  for (const source of [header, footer, home, search, corporate]) assert.match(source, /enabled\("gift-card"\)|worldAvailability\["gift-card"\]/);
  assert.match(sitemap, /path === "\/gift-card"[\s\S]*availability\["gift-card"\]/);
});

test("header search is world-aware and offers world switching inside the editor", async () => {
  const header = await read("app/site-header.tsx");
  assert.match(header, /button\.addEventListener\("click", openHeaderSearch\)/);
  assert.match(header, /<SearchBox mode=\{searchMode\} forceExpanded showWorlds initialLocation=\{searchDestination\} onEditorClose=\{closeSearch\} \/>/);
  assert.match(header, /activeWorld === "events" \|\| activeWorld === "spa" \|\| activeWorld === "hourly"/);
});
