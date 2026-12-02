import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import ts from "typescript";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const require = createRequire(import.meta.url);
const module = { exports: {} };
const source = read("app/components/unified-amenity-list.tsx");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
const deps = {
  "./feature-icon": { FeatureIcon: () => null },
  "../i18n/locale-provider": { useSiteLanguage: () => ({ translate: text => text }) },
};
new Function("module", "exports", "require", outputText)(module, module.exports, name => deps[name] || require(name));
const { UnifiedAmenityList } = module.exports;
const fixture = JSON.parse(read("app/data/sergey-place-details.json")).details["vacation-2004"];
const key = item => item.trim().replace(/\s+/g," ").toLocaleLowerCase("he-IL");
const allFacts = room => new Set([...(room.features || []),...(room.featureGroups || []).flatMap(group => group.items)].map(key).filter(Boolean));
const listedFacts = node => new Set([...node.querySelectorAll("li > span:last-child")].map(el => key(el.textContent)));

test("the full supplier inventory is available via unit details without a duplicate unit card panel", () => {
  const business = read("app/business/client-page.tsx");
  const dialog = read("app/components/unit-details-dialog.tsx");
  assert.doesNotMatch(business, /room-card__amenities|<UnifiedAmenityList items=\{room\.features\}/);
  assert.match(business, /className="room-card__more"[^\n]+כל פרטי היחידה/);
  assert.match(dialog, /<UnifiedAmenityList items=\{room\.features\} groups=\{room\.featureGroups\}[^>]*showAll/);
});

test("full unit view retains every unique feature of the three Rafael Bakerem units", () => {
  assert.deepEqual(fixture.rooms.map(room => room.id),[3421,3422,3423]);
  for(const room of fixture.rooms) {
    const html=renderToStaticMarkup(React.createElement(UnifiedAmenityList,{items:room.features,groups:room.featureGroups,showAll:true}));
    const fragment=JSDOM.fragment(html);
    assert.deepEqual(listedFacts(fragment),allFacts(room),room.name);
    assert.equal(fragment.querySelector("button"),null);
  }
});

test("inline expansion preserves flat, grouped and untitled feature values and deduplicates formatting variants", async () => {
  const room={
    features:[" WiFi ","WIFI","פינת אוכל","מקפיא","מזגן","מכונת אספרסו"],
    featureGroups:[{title:"מתחם",items:["ג׳קוזי","  פינת   אוכל "]},{title:"",items:["תאורה"]}]
  };
  const oldWindow=globalThis.window, oldDocument=globalThis.document, oldAct=globalThis.IS_REACT_ACT_ENVIRONMENT;
  const dom=new JSDOM("<div id='root'></div>");
  globalThis.window=dom.window;
  globalThis.document=dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const element=document.getElementById("root");
  const root=createRoot(element);
  try {
    await act(async()=>root.render(React.createElement(UnifiedAmenityList,{items:room.features,groups:room.featureGroups})));
    const toggle=element.querySelector("button");
    assert.ok(toggle);
    assert.equal(toggle.getAttribute("aria-expanded"),"false");
    assert.match(toggle.textContent,new RegExp(String(allFacts(room).size)));
    assert.equal(listedFacts(element).size,5);
    await act(async()=>toggle.click());
    assert.equal(toggle.getAttribute("aria-expanded"),"true");
    assert.deepEqual(listedFacts(element),allFacts(room));
    await act(async()=>toggle.click());
    assert.equal(toggle.getAttribute("aria-expanded"),"false");
    assert.equal(listedFacts(element).size,5);
  } finally {
    await act(async()=>root.unmount());
    globalThis.window=oldWindow;
    globalThis.document=oldDocument;
    globalThis.IS_REACT_ACT_ENVIRONMENT=oldAct;
    dom.window.close();
  }
});
