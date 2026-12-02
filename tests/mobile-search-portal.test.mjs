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
test("homepage uses the exact approved copy",async()=>{
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<HomeSearchHero headline=\{translate\("החופש שלכם מתחיל כאן"\)\}/);
  assert.match(home, /<h1>\{headline\}<\/h1>/);
  assert.match(home,/<p>\{translate\("נופש, ספא, אירועים ופעילויות\. מחפשים ומזמינים ישר כאן\."\)\}<\/p>/);
});

test("a mobile result header opens the existing destination editor on the first action", () => {
  const open = source.slice(source.indexOf("const openSearchEditor ="), source.indexOf("const leaveDestination ="));
  assert.match(open, /window\.matchMedia\(mobileDestinationQuery\)\.matches\) \{\s*editDestination\(\);\s*return;/);
  assert.match(open, /setEditorExpanded\(true\)/);
  assert.match(source, /target\.addEventListener\(OPEN_RESULT_SEARCH, toggle\)/);
  assert.match(header, /openMobileDestinationOnMount=\{expectsResultSearch\}/);
  assert.match(source, /if \(openMobileDestinationOnMount && window\.matchMedia\(mobileDestinationQuery\)\.matches\) editDestination\(\);/);
  assert.match(source, /keepsResultDestinationVisible = focusedDestination && \(compactResults \|\| openMobileDestinationOnMount\)/);
});
