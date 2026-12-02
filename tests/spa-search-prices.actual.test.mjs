import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spaPackagePriceIndex,pricedSpaSearchItem,spaPriceQuery} from '../app/lib/spa-search-prices.ts';
import {isSpaDayPassPackage,spaPackageIncludesMeal} from '../app/data/spa-audience.ts';
import {discoveryPlacePath} from '../app/lib/public-url.ts';
import {createSourceLoader} from './helpers/source-module-loader.mjs';
const load=createSourceLoader();
const {spaPlacesFromSites}=load('app/lib/spa-discovery-card.ts');
const {projectSpaViiSite}=load('app/lib/spa-editorial-policy.ts');
const {spaItemMatchesSearch,spaSearchStateFromValues}=load('app/data/spa-search-landings.ts');
const catalog=JSON.parse(fs.readFileSync('app/data/spaplus-public-catalog.json','utf8')).sites;
test('selected audience controls both visible minimum price and budget eligibility',()=>{
 const index=spaPackagePriceIndex([{title:'single',price:200,people:1},{title:'couple',price:600,people:2},{title:'couple',price:900,people:2},{title:'bad',price:0,people:2}]);
 const item={id:'spa-fixture',features:['חבילות זוגיות'],priceLabel:'החל מ־₪ 200',spaPackagePrices:index};
 assert.match(pricedSpaSearchItem(item,'couple').priceLabel,/600/);
 assert.equal(pricedSpaSearchItem(item,'couple',0,500),null);
 assert.match(pricedSpaSearchItem(item,'couple',700,1000).priceLabel,/900/);
 assert.equal(pricedSpaSearchItem(item,'couple',650,850),null,'min/max overlap is not proof of an actual package in range');
 assert.match(pricedSpaSearchItem(item,'single').priceLabel,/200/);
});
test('unknown old-client audience pricing never becomes a false selected-party price',()=>{
 const item={id:'legacy',features:['חבילות זוגיות'],priceLabel:'החל מ־₪ 200'};
 assert.equal(pricedSpaSearchItem(item,'couple').priceLabel,undefined);assert.equal(pricedSpaSearchItem(item,'couple',0,500),null);assert.equal(pricedSpaSearchItem(item,''),item);
});
test('budget query preserves date/sort and accepts clearing while rejecting invalid ranges',()=>{
 const q=spaPriceQuery(new URLSearchParams('date=2026-11-09&sort=nearest'),'250','500');assert.equal(q.get('date'),'2026-11-09');assert.equal(q.get('sort'),'nearest');assert.equal(q.get('minPrice'),'250');
 assert.equal(spaPriceQuery(q,'','').has('minPrice'),false);
 for(const [min,max]of [['501','500'],['-1','500'],['a','500'],['1','Infinity']])assert.equal(spaPriceQuery(q,min,max),null);
});
test('actual David and Kempinski cards use their selected couple package prices',async()=>{
 for(const id of [6,385]){
  const site=await projectSpaViiSite(catalog.find(row=>row.id===id)),card=spaPlacesFromSites([site])[0];
  assert.equal(spaItemMatchesSearch(card,spaSearchStateFromValues('תל אביב','couple',['pool'])),true);
  const expected=Math.min(...site.packages.filter(p=>p.people===2&&!p.group).map(p=>p.price));
  assert.match(pricedSpaSearchItem(card,'couple').priceLabel,new RegExp(expected.toLocaleString('he-IL')));
  assert.ok(card.spaPackagePrices.couple.every(value=>value>0));
 }
});
test('audience search uses source package categories rather than promotional words',()=>{
 const card={name:'ספא לקבוצות',features:['חבילות לקבוצות'],spaPackagePrices:{all:[200],single:[200]},searchTerms:['מתאים גם לאירוח קבוצות'],location:'ירושלים',area:'ירושלים והסביבה',description:''};
 assert.equal(spaItemMatchesSearch(card,spaSearchStateFromValues('ירושלים','group')),false);
 assert.equal(spaItemMatchesSearch(card,spaSearchStateFromValues('ירושלים','single')),true);
});

test('day passes require venue access without treatment and do not include overnight packages',()=>{
 for (const [title,durationMinutes,expected] of [
  ['יום כיף זוגי עם עיסוי וכניסה לספא',50,false],
  ['יום כיף עם עיסוי וארוחה',null,false],
  ['לינה במלון עם כניסה למתקני הספא',null,false],
  ['חבילת ספא',null,false],
  ['חבילת יום כיף',null,false],
  ['חבילת יום כיף ליחיד עם כניסה לבריכה וארוחת בוקר',null,true],
  ['חבילה לקבוצות ללא עיסוי, כניסה פרטית למתקנים',0,true],
  ['חבילת קבוצות בספא פלמינגו – ספא פרטי לאירוע בלתי נשכח',null,true],
 ]) assert.equal(isSpaDayPassPackage({title,durationMinutes}),expected,title);
});

test('both day pass search paths show the qualifying price and reject treatment-only venues',()=>{
 const [mixed,treatments]=spaPlacesFromSites([
  {id:1,title:'מקום מעורב',city:'תל אביב',packages:[
    {title:'עיסוי זוגי',durationMinutes:40,people:2,price:200},
    {title:'יום כיף ליחיד, כניסה לבריכה',durationMinutes:null,people:null,price:300},
    {title:'יום כיף זוגי עם כניסה למתחם וארוחת בוקר',durationMinutes:0,people:null,price:560},
  ]},
  {id:2,title:'יום כיף בספא',city:'תל אביב',packages:[
    {title:'חבילת יום כיף עם עיסוי',durationMinutes:50,people:1,price:280},
  ]},
 ]);
 const shortcut=spaSearchStateFromValues(undefined,undefined,['day-pass']);
 const audience=spaSearchStateFromValues(undefined,'day-pass');
 for(const state of [shortcut,audience]){
  assert.equal(spaItemMatchesSearch(mixed,state),true);
  assert.equal(spaItemMatchesSearch(treatments,state),false);
 }
 const contextCard=pricedSpaSearchItem(mixed,'',0,Infinity,true);
 assert.match(contextCard.priceLabel,/300/);
 assert.deepEqual(pricedSpaSearchItem(mixed,'day-pass'),contextCard);
 assert.equal(discoveryPlacePath(contextCard),'/discover/place/spa-1?spaFor=day-pass#spa-packages');
 assert.equal(pricedSpaSearchItem(mixed,'couple',0,500,true),null);
 assert.match(pricedSpaSearchItem(mixed,'couple',0,600,true).priceLabel,/560/);
 assert.equal(spaItemMatchesSearch(mixed,spaSearchStateFromValues(undefined,'group',['day-pass'])),false);
 assert.match(pricedSpaSearchItem(mixed,'couple').priceLabel,/200/);
});

test('meal results require a single supplier package satisfying the audience, access and budget',()=>{
 const [mixed,venueOnly] = spaPlacesFromSites([
  {id:1,title:'מקום מעורב',city:'תל אביב',packages:[
    {title:'עיסוי זוגי',durationMinutes:45,people:2,price:200},
    {title:'עיסוי זוגי וארוחת בוקר',durationMinutes:45,people:2,price:790},
    {title:'יום כיף ליחיד ללא עיסוי עם ארוחת בוקר וכניסה לבריכה',durationMinutes:0,people:1,price:350},
  ]},
  {id:2,title:'מתחם עם ארוחה במסעדה',city:'תל אביב',shortDescription:'יש ארוחת בוקר במסעדה',
    features:['ארוחה זמינה'],packages:[{title:'עיסוי זוגי ללא ארוחה',people:2,price:250}]},
 ]);
 assert.equal(spaItemMatchesSearch(venueOnly,spaSearchStateFromValues(undefined,undefined,['meal'])),false);
 assert.equal(spaItemMatchesSearch(mixed,spaSearchStateFromValues(undefined,'couple',['meal','day-pass'])),false);
 assert.equal(pricedSpaSearchItem(mixed,'couple',0,500,false,true),null);
 const meal = pricedSpaSearchItem(mixed,'couple',0,800,false,true);
 assert.match(meal.priceLabel,/790/);
 assert.equal(discoveryPlacePath(meal),'/discover/place/spa-1?features=meal#spa-packages');
 assert.match(pricedSpaSearchItem(mixed,'single',0,400,true,true).priceLabel,/350/);
 for (const title of ['ללא ארוחת בוקר', 'החבילה אינה כוללת ארוחת ערב', 'ארוחה בתוספת תשלום','אפשרות להוסיף ארוחה']) {
  assert.equal(spaPackageIncludesMeal({title}),false,title);
 }
 assert.equal(spaPackageIncludesMeal({title:'כניסה לבריכה ללא עיסוי הכוללת ארוחת צהריים'}),true);
});
