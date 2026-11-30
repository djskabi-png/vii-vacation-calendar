import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../app/components/guest-review-studio.tsx", import.meta.url), "utf8");

test("review cards keep full text available through a localized mobile toggle", () => {
  assert.match(source, /review-card__toggle/);
  assert.match(source, /aria-expanded=\{expanded\}/);
  assert.match(source, /aria-controls=\{reviewContentId\}/);
  assert.match(source, /review-card--expandable/);
  assert.match(source, /review\.response/);
  assert.match(source, /SliderRailControls/);
  assert.match(source, /itemSelector=":scope > \.review-card"/);
  assert.match(source, /useId/);
  assert.match(source, /readMore:/);
  assert.match(source, /readLess:/);
});

test("the review form locks the page and keeps its calendar separate from the soft keyboard", () => {
  const css = fs.readFileSync(new URL("../app/components/modern-date-input.css", import.meta.url), "utf8");
  assert.match(source, /createPortal\(<dialog ref=\{dialogRef\}/);
  assert.match(source, /dialog\.showModal\(\)/);
  assert.match(source, /window\.scrollTo\(\{ left: scrollX, top: scrollY, behavior: "instant" \}\)/);
  assert.match(source, /name="visitDate" pickerOnly/);
  assert.match(source, /if \(!values\.get\("visitDate"\)\) \{[\s\S]*?\.focus\(\)[\s\S]*?return;/);
  assert.match(css, /\.modern-date-input__control \.modern-date-input__picker \{[^}]*font-size: max\(16px, 1em\)/);
});
