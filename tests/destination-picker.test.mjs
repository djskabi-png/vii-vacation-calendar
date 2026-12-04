import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinationInventory, destinationOptionKey, fallbackDestinationLevel, matchingDestinations, matchingNamedPlaces, readRecentSearches, rememberRecentSearch, RECENT_SEARCHES_KEY, RECENT_SEARCH_PAGE_SIZE, QUICK_DESTINATIONS } from '../app/lib/destination-picker.ts';
import { destinationPickerCopy } from '../app/i18n/destination-picker-copy.ts';
const node = (key,title,level='city',parentKey='area:2',extra={}) => ({key,title,level,parentKey,titleEn:'',slug:'',featured:false,unassigned:false,gpsLat:null,gpsLong:null,...extra});
const nodes=[node('district:1','צפון','district',null),node('area:2','גליל עליון','area','district:1'),...Array.from({length:1244},(_,i)=>node(`city:${i}`,`יישוב בדיקה ${i}`)),node('city:9999','ישרש','city','area:2',{titleEn:'Yashresh'}),node('city:118','בית ליד','city',null)];
const inventory=destinationInventory(nodes,[]);
test('quick choices are bounded while full inventory remains searchable, even without places',()=>{assert.equal(QUICK_DESTINATIONS.length,6);assert.equal(matchingDestinations(inventory,'ישרש')[0].key,'city:9999');assert.equal(matchingDestinations(inventory,'Yashresh')[0].value,'ישרש');assert.equal(matchingDestinations(inventory,'יישוב בדיקה').length,8);assert.deepEqual(matchingDestinations(inventory,''),[]);});
test('exact cities rank ahead of prefixes and contained labels, translated names are searchable',()=>{const set=destinationInventory([node('city:57','נתניה'),node('city:8','נתניה אחרת'),node('city:9','אזור נתניה')],[]);assert.equal(matchingDestinations(set,'נתניה')[0].value,'נתניה');assert.equal(matchingDestinations(set,'Netanya',s=>s==='נתניה'?'Netanya':s)[0].value,'נתניה');});
test('canonical aliases collapse equivalent regions but never merge city and metropolitan scope',()=>{const set=destinationInventory([node('city:1','חיפה'),node('area:1','חיפה והסביבה','area'),node('area:2','חיפה והכרמל','area')],['חיפה והכרמל']);assert.equal(set.filter(x=>x.value==='חיפה והכרמל').length,1);assert.ok(set.some(x=>x.value==='חיפה'));assert.ok(matchingDestinations(set,'Haifa').some(x=>x.value==='חיפה והכרמל'));});
test('partial geography feeds retain usable destination suggestions', () => {
  assert.ok(destinationInventory([null, {}, node('city:1', '')], ['נתניה']).length >= 6);
  assert.ok(matchingDestinations(destinationInventory([], []), 'מרכז').length > 0);
});
test('a tap target keeps its identity when managed geography replaces a bundled destination', () => {
  const bundled = matchingDestinations(destinationInventory([], ['כנרת']), 'כנרת')[0];
  const managed = matchingDestinations(destinationInventory([node('area:17', 'כנרת', 'area')], ['כנרת']), 'כנרת')[0];
  assert.notEqual(bundled.key, managed.key);
  assert.equal(destinationOptionKey(bundled), destinationOptionKey(managed));
  assert.notEqual(destinationOptionKey(managed), destinationOptionKey({ ...managed, level: 'city' }));
});
test('quick, supplier and managed destinations keep their geographic levels', () => {
  assert.deepEqual(QUICK_DESTINATIONS.map(label => fallbackDestinationLevel(label)), ["country", "district", "district", "district", "area", "area"]);
  const results = destinationInventory([node("area:1", "גליל מערבי", "area")], ["גליל מערבי", "חיפה"], ["גליל מערבי", "כברי"]);
  const level = name => results.find(result => result.value === name)?.level;
  assert.equal(level("דרום ונגב"), "district");
  assert.equal(level("גליל מערבי"), "area");
  assert.equal(level("חיפה"), "city");
  assert.equal(level("כברי"), "city");
});
test('committed search history preserves exact criteria and orders repeats first', () => {
  const data = new Map([['vii-recent-destinations', '["צפון","מרכז"]']]);
  const storage = {getItem: key => data.get(key), setItem: (key, value) => data.set(key, value)};
  const first = {mode:'events',location:'מרכז',href:'/events/search/center?guests=70'};
  const second = {...first,href:'/events/search/center?guests=80'};
  assert.deepEqual(readRecentSearches(storage), []);
  rememberRecentSearch(storage, first);
  rememberRecentSearch(storage, second);
  assert.deepEqual(readRecentSearches(storage), [second, first]);
  assert.deepEqual(rememberRecentSearch(storage, first), [first, second]);
  data.set(RECENT_SEARCHES_KEY, JSON.stringify([{...first,href:'//example.org'}, null, first, first, second]));
  assert.deepEqual(readRecentSearches(storage), [first, second]);
  assert.deepEqual(readRecentSearches({getItem() { throw Error('storage denied'); }}), []);
  for (let i = 1; i <= 35; i++) rememberRecentSearch(storage, {...first, href: '/events/search/center?guests=' + i});
  const saved = readRecentSearches(storage);
  assert.equal(RECENT_SEARCH_PAGE_SIZE, 5);
  assert.deepEqual(saved.slice(0, RECENT_SEARCH_PAGE_SIZE).map(entry => entry.href), [35, 34, 33, 32, 31].map(i => '/events/search/center?guests=' + i));
  assert.equal(saved.length, 30);
  assert.equal(saved.at(-1).href, '/events/search/center?guests=6');
});
test('all four worlds load shared geography when the destination picker opens and cap combined suggestions',()=>{
  const source=readFileSync(new URL('../app/components/search-box.tsx',import.meta.url),'utf8');
  assert.match(source,/useManagedGeography\(locationOpen\)/);
  assert.match(source,/const showLocationMatches = locationOpen && hasLocationQuery && !showHistory;/);
  assert.match(source,/matchingLocations\.slice\(0, DESTINATION_PAGE_SIZE - visibleNamedPlaces\.length\)/);
  assert.doesNotMatch(source,/locationGroups\.map|location-browse-trigger/);
  assert.match(source,/\{showHistory \? \(\s*<section className="inline-search__history-list"/);
  assert.match(source,/visibleRecent\.length > 0 && <button/);
  assert.match(source,/aria-label=\{showHistory \? pickerCopy\.backToDestinations : undefined\}/);
  assert.match(source,/visibleRecent\.slice\(0, historyLimit\)\.map/);
  assert.match(source,/visibleRecent\.length > historyLimit && <button/);
  assert.match(source,/quickExpanded \? quickChoices : quickChoices\.slice\(0, initialQuickDestinationCount\)/);
});
test('progressive controls are fully localized',()=>{for(const lang of ['he','en','fr','ru']){const copy=destinationPickerCopy[lang];for(const [key,value] of Object.entries(copy))assert.ok(typeof value==='function'?value('X').includes('X'):value.trim().length,key);}});

test('mobile hourly search field and destination picker span the form grid',()=>{const css=readEffectiveWorldCss();assert.match(css,/\.search-box--hourly:has\(> \.location-list--progressive\) > \.search-step--location,\s*[^\n]*\.search-box--hourly > \.location-list--progressive\s*\{\s*grid-column: 1 \/ -1; min-width: 0;/);assert.match(css,/\.search-box-shell\.mobile-expanded \.location-list--progressive\s*\{\s*width: 100%; min-width: 0;/);});

test('a business name matches normalized spelling and outranks area-only results', () => {
  const place = (id, name, location = '') => ({id,name,location,area:'',kind:'place',href:'/business?id='+id});
  const inventory=[place('1','מקום אחר','הילת הנוף'),place('2','אחוזת הילת הנוף'),place('3','הִילַת הַנּוֹף'),place('4','הילת הנוף בגליל'),place('5','Royal-Beach · ספא')];
  assert.deepEqual(matchingNamedPlaces(inventory,'הילת-הנוף',4,s=>s).map(item=>item.id),['3','4','2','1']);
  assert.deepEqual(matchingNamedPlaces(inventory,'ROYAL BEACH',1,s=>s).map(item=>item.id),['5']);
  assert.deepEqual(matchingNamedPlaces(inventory,'---',2,s=>s),[]);
});
