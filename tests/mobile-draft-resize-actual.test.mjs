import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("search-box.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let effect;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === "useLayoutEffect"
    && node.arguments[0].getText(ast).includes("data-mobile-keyboard")) effect = node.arguments[0];
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(effect, "include the effect owning mobile editor geometry");
const code = ts.transpileModule(`const attach = ${effect.getText(ast)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test("resizing ends mobile presentation and releases viewport controls without clearing the draft", () => {
  const change = new EventTarget();
  const viewport = Object.assign(new EventTarget(), { height: 520, offsetTop: 0 });
  const window = Object.assign(new EventTarget(), { innerWidth: 390, innerHeight: 800, visualViewport: viewport, matchMedia: () => change });
  change.matches = true;
  const attrs = new Set(), styles = new Map();
  const surface = {
    style: { setProperty: (key,value) => styles.set(key,value), removeProperty: key => styles.delete(key) },
    toggleAttribute: (key, on) => on ? attrs.add(key) : attrs.delete(key),
    removeAttribute: key => attrs.delete(key),
    setAttribute: key => attrs.add(key),
    showPopover() {},
    hidePopover() { attrs.delete("popover"); },
    matches: () => attrs.has("popover"),
    querySelector: () => null,
  };
  const editing = [];
  const execute = new Function("context", `with(context){${code};return attach();}`);
  const cleanup = execute({ searchSurfaceRef: { current: surface }, editingMobileDestination: true,
    setEditingMobileDestination: value => editing.push(value), window, mobileDestinationQuery: "(max-width:820px)",
    focusDestinationOnOpen: { current: false }, locationInputRef: { current: null } });
  assert.equal(styles.get("--destination-height"), "520px");
  assert.ok(attrs.has("data-mobile-keyboard"));
  change.dispatchEvent(new Event("change"));
  assert.deepEqual(editing, []);
  change.matches = false;
  change.dispatchEvent(new Event("change"));
  assert.deepEqual(editing, [false]);
  cleanup();
  assert.equal(styles.size, 0);
  assert.equal(attrs.size, 0);
  change.dispatchEvent(new Event("change"));
  assert.deepEqual(editing, [false]);
});
