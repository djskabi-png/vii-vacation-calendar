import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../app/components/search-box.tsx",import.meta.url),"utf8");
const header = await readFile(new URL("../app/site-header.tsx",import.meta.url),"utf8");
const home = await readFile(new URL("../app/components/home-search-hero.tsx",import.meta.url),"utf8");
test("results expand directly below the header and keep calendars embedded",()=>{
  assert.match(source,/import \{[^}]*\bcreatePortal\b[^}]*\} from "react-dom"/);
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

test("a mobile header opens the existing destination editor from a result or standalone place", () => {
  const open = source.slice(source.indexOf("const openSearchEditor ="), source.indexOf("const leaveDestination ="));
  assert.match(open, /window\.matchMedia\(mobileDestinationQuery\)\.matches\) \{\s*editDestination\(\);\s*return;/);
  assert.match(open, /setEditorExpanded\(true\)/);
  assert.match(source, /target\.addEventListener\(OPEN_RESULT_SEARCH, toggle\)/);
  assert.match(header, /<SearchBox[^>]+onEditorClose=\{closeSearch\}/);
  assert.match(source, /if \(onEditorClose && window\.matchMedia\(mobileDestinationQuery\)\.matches\) editDestination\(\);/);
  assert.match(source, /keepsHeaderDestinationVisible = focusedDestination && headerEditor/);
});

test("tapping the homepage destination on mobile mounts the editor before the tap ends", () => {
  const activate = source.slice(source.indexOf("function activateDestination("), source.indexOf("const openSearchEditor ="));
  assert.match(activate, /homePreview && !focusedDestination && window\.matchMedia\(mobileDestinationQuery\)\.matches/);
  assert.match(activate, /focusDestinationOnOpen\.current = !editingMobileDestination;\s*flushSync\(editDestination\)/);
  assert.match(source, /const initialFocus = focusDestinationOnOpen\.current\s*\? locationInputRef\.current\s*:/);
});

test("direct date, guests and price steps enter the same mobile editor as the destination", () => {
  const openEditor = source.slice(source.indexOf("const openEditor ="), source.indexOf("useLayoutEffect", source.indexOf("const openEditor =")));
  assert.match(openEditor, /setEditingMobileDestination\(window\.matchMedia\(mobileDestinationQuery\)\.matches\)/);
  for (const step of ["dates", "guests", "price"]) {
    assert.ok(source.includes(`openEditor("${step}")`));
  }
});

test("all search calendars use the same scrolling calendar inside the mobile editor", async () => {
  const pickers = {
    CalendarDemo: "../app/calendar-demo.tsx",
    EventDatePicker: "../app/components/event-date-picker.tsx",
    SpaDatePicker: "../app/components/spa-date-picker.tsx",
  };
  for (const [picker, path] of Object.entries(pickers)) {
    assert.match(source, new RegExp(`<${picker}[^>]*scrollMonths=\\{editingMobileDestination\\}`));
    const implementation = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(implementation, /<SearchCalendarMonths\b/);
  }
});
