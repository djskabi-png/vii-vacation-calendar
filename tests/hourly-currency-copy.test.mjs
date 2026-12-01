import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {safeHourlyDescription} from '../app/lib/hourly-description.ts';
import {hourlyPlaceGallery} from '../app/lib/hourly-place-gallery.ts';
test('hourly public projection preserves prices and separates card highlights from filter amenities',()=>{
  const source=readFileSync(new URL('../app/data/world-data.ts',import.meta.url),'utf8');
  const projection=source.split('export const hourlyPlacesFromCatalog = ')[1].split('export const hourlyPlaces:')[0];
  const compiled=stripTypeScriptTypes(`const build = ${projection}`,{mode:'strip'});
  const build=new Function('supplierContactNumber','safeHourlyDescription','hourlyPlaceGallery',`${compiled};return build;`)(value=>value,safeHourlyDescription,hourlyPlaceGallery);
  const place={id:'hourly-test',name:'Test',location:'City',area:'Area',description:'שעה ב־120 ש״ח, שעתיים ב־200 ש"ח.',
    highlights:['חצר פרטית','כניסה עצמאית'], features:['חניה'], rooms:[{features:['מטבחון'],rates:[]}], images:[]};
  const [card] = build([place]);
  assert.equal(card.description,'שעה ב־120 ₪, שעתיים ב־200 ₪.');
  assert.deepEqual(card.cardHighlights,['חצר פרטית','כניסה עצמאית']);
  assert.deepEqual(card.features,['חניה','מטבחון']);
  assert.equal(place.description,'שעה ב־120 ש״ח, שעתיים ב־200 ש"ח.');
  const [unfeatured] = build([{...place,description:undefined,highlights:undefined}]);
  assert.ok(unfeatured.description.length>5);
  assert.equal(unfeatured.cardHighlights,undefined);
  assert.deepEqual(unfeatured.features,['חניה','מטבחון']);
});
