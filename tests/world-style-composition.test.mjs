import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { composeWorldStyles, worldStyleSources } from '../build/world-style-slots.mjs';

test('provider controls leave the reviewed shared and world styles intact after newline normalization',()=>{
  const sources=worldStyleSources();
  const css=fs.readFileSync('app/globals.css','utf8');
  assert.ok(css.startsWith('@import "./public-fonts.css";'));
  const mapFix='.listing-map-shell.single-map,\n.discovery-location .listing-map-shell.single-map { height: 300px; min-height: 300px; }\n.listing-map-shell.single-map .listing-map { height: 100%; min-height: 0; }';
  const normalized=css.replace(/\r\n/g,'\n');
  assert.equal(normalized.split(mapFix).length,2,'the precise audited map repair is present once');
  const spaGroups='.spa-results__landing-links > .spa-results__filter-group { display: grid; gap: 7px; grid-template-columns: 1fr; }\n.spa-results__filter-group > strong { color: var(--ink-soft); font-size: .72rem; font-weight: 850; }\n.spa-results__filter-group > div { display: grid; grid-template-columns: repeat(5,minmax(72px,1fr)); gap: 8px; }\n';
  assert.equal(normalized.split(spaGroups).length,2,'the precise audited SPA filter-group addition is present once');
  const unitAdditions=[
    '.room-card__image-button { position:absolute; inset:0; width:100%; height:100%; padding:0; border:0; background:transparent; cursor:pointer; }',
    '.room-card__image-button:focus-visible { outline:3px solid var(--teal); outline-offset:-3px; }',
    '.units-total.units-total--single { display:block; margin:6px 0 16px; padding:0; border:0; border-radius:0; background:none; color:var(--ink-soft); font-size:.82rem; font-weight:400; }',
  ];
  // Provider controls are an intentional, separately scoped addition. Removing
  // only that marked block keeps the original four-world cascade byte exact.
  const providerBlock=normalized.match(/\/\* VII_PROVIDER_CONTROLS_BEGIN \*\/[\s\S]*?\/\* VII_PROVIDER_CONTROLS_END \*\/\n/g);
  assert.equal(providerBlock?.length,1,'the audited provider-only controls are present once');
  assert.doesNotMatch(providerBlock[0],/\.(?:spa|hourly|vacation|event)[\w-]*\s*[{,.#>]/,'provider repair must not add rules for other worlds');
  assert.match(providerBlock[0],/\.provider-results \.provider-toolbar\.is-open/);
  for(const addition of unitAdditions)assert.equal(normalized.split(addition).length,2);
  const bookingValidation=normalized.match(/\.booking-form__actions \.button\.primary:disabled \{[^}]*\}\n\.booking-form__field-error \{[^}]*\}\n/g);
  assert.equal(bookingValidation?.length,1);
  assert.match(bookingValidation[0],/cursor: not-allowed;/);
  const actual=composeWorldStyles(normalized.replace(providerBlock[0],'').replace(bookingValidation[0],''),sources).replace(/\r\n/g,'\n');
  const hourlyBrowseRail = '.world-page--hourly:not(:has([data-hourly-query-state="browse"])) > [data-hourly-browse-rail="filtered"],\n.world-page--hourly:has([data-hourly-query-state="filtered"]) > [data-hourly-browse-rail] { display: none; }\n';
  assert.equal(actual.split(hourlyBrowseRail).length,2,'only the approved hourly browse-rail rule is excluded');
  // Freeze the verified public predecessor (afc4b662) apart from the
  // asserted, isolated additions above, including every world-owned source.
  const expected='27c8118fc29f5e6f6d5829bf18d7c5600bb136bdf310f1174884ef4cc2d8d9da';
  assert.equal(sources.manifest.baselineSource,'81f03b74022e01fabe433381bc1fbd9b2d0e23e0');
  assert.equal(createHash('sha256').update(actual.replace(hourlyBrowseRail,'')).digest('hex'),expected);
  assert.deepEqual(new Set(sources.manifest.slots.map(s=>s.world)),new Set(['spa','events','hourly','vacations']));
  assert.equal(sources.files.size,4);
  assert.equal(sources.slots.size,882);
});
test('missing, duplicate and unknown slots block the build instead of silently dropping CSS',()=>{
  const sources=worldStyleSources(),original=fs.readFileSync('app/globals.css','utf8'),marker=[...sources.slots.keys()][0];
  assert.throws(()=>composeWorldStyles(original.replace(marker,''),sources),/Missing/);
  assert.throws(()=>composeWorldStyles(original+marker,sources),/duplicate/);
  assert.throws(()=>composeWorldStyles(original+'/* VII_WORLD_STYLE_UNKNOWN_001 */',sources),/Unknown/);
});
