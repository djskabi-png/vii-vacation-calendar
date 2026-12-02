import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../app/components/search-box.tsx",import.meta.url),"utf8");
const header = await readFile(new URL("../app/site-header.tsx",import.meta.url),"utf8");
const home = await readFile(new URL("../app/components/home-search-hero.tsx",import.meta.url),"utf8");
test("results expand directly below the header and keep calendars embedded",()=>{
  assert.match(source,/import \{ createPortal \} from "react-dom"/);
  assert.match(header,/<\/header>\s*\{showHeaderSearch && <div[^>]*data-vii-header-search-expansion/);
  assert.match(source,/headerTargets && editorExpanded && createPortal\(searchSurface, headerTargets\.editor\)/);
  assert.doesNotMatch(source,/createPortal\(searchSurface, document\.body\)|document\.body\.style\.overflow/);
  assert.match(source,/role=\{editingMobileDestination \? "dialog" : undefined\} aria-modal=\{editingMobileDestination \|\| undefined\}/);
  for (const picker of ["EventDatePicker", "SpaDatePicker", "CalendarDemo"]) {
    assert.match(source, new RegExp(`<${picker}[^>]*\\bembedded\\b`));
  }
});
test("homepage uses the exact approved copy",()=>{
  assert.match(home,/<h1>\{translate\("כל מה שעושים בחופש, במקום אחד"\)\}<\/h1>/);
  assert.match(home,/<p>\{translate\("נופש, ספא, אירועים ופעילויות\. מחפשים ומזמינים ישר כאן\."\)\}<\/p>/);
});
