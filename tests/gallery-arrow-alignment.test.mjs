import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("vertical centering survives pressed and disabled button styles", () => {
  assert.match(globals, /button\.property-gallery__mobile-arrow[^}]+translate:\s*0 -50%/);
  assert.match(globals, /\.story-gallery__tap\s*\{[^}]+translate:\s*0 -50%/);
  assert.match(globals, /button\[data-slider-boundary\]:disabled\s*\{[^}]+pointer-events:\s*none;/);
  assert.doesNotMatch(globals, /button\[data-slider-boundary\]:disabled\s*\{[^}]+transform:\s*none/);
});
