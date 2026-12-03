import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const css = await readEffectiveWorldCss();

test("the place favorite is a compact overlay on the gallery image", () => {
  assert.match(page, /className="shell property-gallery-wrap"/);
  assert.match(page, /<FavoriteButton compact className="property-gallery__favorite"/);
  assert.doesNotMatch(page, /property-title__actions">\s*<FavoriteButton/);
  assert.match(css, /\.property-gallery-wrap > \.property-gallery__favorite \{ position: absolute;/);
});

test("mobile place contact actions stay in one refined row", () => {
  assert.match(css, /\.property-title__actions \{ display: grid; grid-template-columns: minmax\(96px, \.92fr\) minmax\(132px, 1\.2fr\) 44px;/);
  assert.match(css, /\.property-title__actions \.property-phone-action \{ grid-column: 1; grid-row: 1; \}/);
  assert.match(css, /\.property-title__actions \.share-trigger \{ grid-column: 3; grid-row: 1;/);
  assert.match(css, /\.property-title__actions \.property-whatsapp-action \{ grid-column: 2; grid-row: 1;/);
  assert.doesNotMatch(css, /\.property-title__actions \.property-whatsapp-action \{ grid-column: 1 \/ -1; grid-row: 2;/);
});

test("the contact row does not look like one enclosing button", () => {
  const contactRail = css.slice(css.indexOf("/* Business contact actions stay together"), css.indexOf("/* Keep the review transition"));
  assert.match(contactRail, /max-width: 424px;/);
  assert.match(contactRail, /grid-template-columns: minmax\(116px,1fr\) minmax\(132px,1\.12fr\) 44px;/);
  assert.match(contactRail, /\.property-title__actions--contact \{[\s\S]*gap: 8px;[\s\S]*padding: 0;[\s\S]*border: 0;[\s\S]*background: transparent;[\s\S]*box-shadow: none;/);
  assert.match(contactRail, /\.property-title__actions--contact > button,[\s\S]*border: 1px solid rgba\(18,50,61,\.1\);[\s\S]*border-radius: 14px;[\s\S]*background: #fff;/);
  assert.match(contactRail, /\.property-title__actions--contact \.property-whatsapp-action \{[\s\S]*background: #f1faf6;/);
  assert.match(contactRail, /\.property-title__actions--contact \.property-whatsapp-action \{[\s\S]*padding: 6px 12px;[\s\S]*line-height: 1\.15;[\s\S]*white-space: normal;/);
  assert.match(contactRail, /@media \(min-width: 761px\) \{[\s\S]*\.property-title__actions--contact \.property-whatsapp-action \{[\s\S]*min-height: 48px;[\s\S]*padding-block: 8px;/);
});

test("trail search controls preserve vertical breathing room", () => {
  assert.match(css, /\.trail-filters input, \.trail-filters select \{[^}]*padding: 8px 15px;[^}]*line-height: 1\.35;/);
});

test("phone share and WhatsApp controls remain wired", () => {
  assert.match(page, /<DirectPhoneLink phone=\{contactVisibility\.phone \? property\.contact\?\.phone : undefined\}/);
  assert.doesNotMatch(page, /setPhoneRevealed/);
  assert.match(page, /<ShareButton title=\{property\.name\} image=\{property\.image\} \/>/);
  assert.ok(page.indexOf('<WhatsAppLeadButton world={activeWorld}') < page.indexOf('<ShareButton title={property.name}'));
  assert.match(page, /<WhatsAppLeadButton[\s\S]*buttonClassName="property-whatsapp-action"/);
});
