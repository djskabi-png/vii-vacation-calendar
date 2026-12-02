import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");

test("closing any search date flow preserves the draft while closing the search restores the committed state", () => {
  assert.match(source, /const restoreCommittedSearchState = useCallback\(\(clear = false, recent\?: RecentSearch\) => \{[\s\S]*?setLocationValue\([\s\S]*?setVacationDateRange\([\s\S]*?setVacationParty\(/);
  assert.match(source, /const cancelEditor = useCallback\(\(\) => \{\s*restoreCommittedSearchState\(\);\s*closeEditor\(\);/);
  assert.equal((source.match(/onClose=\{closeDatePicker\}/g) || []).length, 3);
  assert.match(source, /if \(compactResults \|\| onEditorClose\) cancelEditor\(\)/);
  assert.match(source, /if \(guestOpen\) setActiveStep\(null\);\s*else \{ openEditor\("guests"\); focusStep\("guests"\); \}/);
});

test("committing a search closes the inline editor once the target route is reached", () => {
  assert.match(source, /if \(origin !== null && origin !== location\.pathname \+ location\.search\) closeEditor\(\)/);
  assert.match(source, /const closeEditor = useCallback\(\(\) => \{[\s\S]*?setActiveStep\(null\);\s*setEditingMobileDestination\(false\);\s*setEditorExpanded\(false\);/);
});

test("Escape closes an active step and then dismisses the header editor", () => {
  assert.match(source, /if \(event\.key !== "Escape" \|\| event\.defaultPrevented\) return;/);
  assert.match(source, /if \(activeStep\) \{[\s\S]*?setActiveStep\(null\);[\s\S]*?focusStep\(activeStep\);\s*\} else if \(compactResults \|\| onEditorClose \|\| \(homePreview && editorExpanded\)\) \{[\s\S]*?dismissSearch\(\)/);
  assert.match(source, /function dismissSearch\(\) \{[\s\S]*?cancelEditor\(\)[\s\S]*?searchLayoutRef\.current\?\.focus/);
});
