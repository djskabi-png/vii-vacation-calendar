import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../app/components/search-box.tsx",import.meta.url),"utf8");
const css = await readEffectiveWorldCss();
const home = await readFile(new URL("../app/components/home-search-hero.tsx",import.meta.url),"utf8");
test("expanded search escapes hero clipping and keeps the selected calendar inside the editor",()=>{
  assert.match(source,/import \{ createPortal \} from "react-dom"/);
  assert.match(source,/mobileExpanded && typeof document !== "undefined" \? createPortal\(searchSurface, document.body\) : !inHeader \? searchSurface : null/);
  assert.match(source,/role=\{mobileExpanded \? "dialog" : undefined\}/);
  assert.match(source,/aria-modal=\{mobileExpanded \? true : undefined\}/);
  assert.match(css,/body > \.search-box-shell\.mobile-expanded \{ position:fixed; inset:0; z-index:1600/);
  assert.match(css,/\.discovery-world-hero__search \{ margin-bottom:0; \}/);
  assert.match(source,/otherDialog && otherDialog !== surface && !surface\?\.contains\(otherDialog\)\) return/);
  assert.match(source,/event\.key !== "Tab"/);
  assert.match(source,/document\.body\.style\.overflow = previousOverflow/);
  assert.match(source,/<EventDatePicker[\s\S]*?embedded=\{mobileExpanded\}/);
  assert.match(source,/\{editorStep \? <div className="search-editor-step"/);
});
test("homepage uses the exact approved copy",()=>{
  assert.match(home,/<h1>\{translate\("כל מה שעושים בחופש, במקום אחד"\)\}<\/h1>/);
  assert.match(home,/<p>\{translate\("נופש, ספא, אירועים ופעילויות\. מחפשים ומזמינים ישר כאן\."\)\}<\/p>/);
});
