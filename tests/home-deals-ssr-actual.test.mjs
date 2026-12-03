import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import {homeDealDates,homeDealPeriods} from '../app/lib/home-deal-dates.ts';
import {dealClockKey,eligibleDealDate} from '../app/lib/deal-clock.ts';
import {acceptedHomeDealsSeed} from '../app/lib/home-deals-seed.ts';
import * as freshness from '../app/lib/home-offer-freshness.ts';
import {orderDiscoveryItems, orderDiscoveryRail} from '../app/lib/discovery-slider-order.ts';
import {isHomeDealOnlineEligible} from '../app/lib/vacation-online-first.ts';
import {canonicalVerifiedItems,canonicalVerifiedSliderItems} from '../app/lib/verified-slider-offers.ts';
import {useRailRefreshOrder} from '../app/components/use-rail-refresh-order.ts';
import test from 'node:test';
import assert from 'node:assert/strict';

const compiled=ts.transpileModule(fs.readFileSync('app/components/home-live-deals.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(clock=null) {
 const module={exports:{}};
 const hookModule={exports:{}};
 const hookJs=ts.transpileModule(fs.readFileSync('app/components/use-paced-rail-render.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(hookJs,{module:hookModule,exports:hookModule.exports,require:n=>n==='react'?React:{schedulePacedRailRender:()=>{throw Error('SSR must not schedule');}}});
 const mocks={
 './use-document-seed':{useDocumentSeed:()=> '0'},
  './use-rail-refresh-order':{useRailRefreshOrder},
 './use-public-promotion-weights':{usePublicPromotionWeights:()=>()=>0},
 '../lib/discovery-slider-order':{orderDiscoveryItems, orderDiscoveryRail},
 '../lib/vacation-online-first':{isHomeDealOnlineEligible},
 '../data/search-taxonomy':{matchesSearchLocation:()=>true},
 './use-paced-rail-render':hookModule.exports,
 'react':React,'react/jsx-runtime':jsx,'next/link':{default:({children,href})=>React.createElement('a',{href},children)},
 './use-section-activation':{useSectionActivation:()=>true},
 './use-offer-expiry':{useOfferExpiry:()=>{}},
 './use-prepared-rail-intent':{usePreparedRailIntent:()=>{}},
 '../lib/vii-home-deals':{homeDealDates,homeDealPeriods},
 '../i18n/locale-provider':{useSiteLanguage:()=>({language:'he',translate:x=>x})},
 '../i18n/locale-routing':{localizedPath:x=>x},
 './home-slider-controls':{HomeSliderControls:()=>null},
 './property-card':{PropertyCard:({property,detailHref,selectedStay})=>React.createElement('a',{'data-test-card':property.slug,href:detailHref},property.name+' '+selectedStay.from)},
 '../lib/regional-availability':{regionalAvailabilityRegion:()=>null},
 '../i18n/regional-availability-copy':{regionalExpansionCopy:{}},
 '../lib/deal-clock':{eligibleDealDate},'../lib/deal-clock.ts':{dealClockKey},
 './use-deal-clock':{useDealClock:()=>clock},
 '../lib/discovery-client-cache.ts':{discoveryJson:()=>{throw Error('SSR must not fetch');}},
 '../lib/home-slider-contract.ts':{capHomeHolidayTabs:x=>x},
 '../lib/verified-slider-offers.ts':{canonicalVerifiedItems,canonicalVerifiedSliderItems},
 '../lib/home-period-landings.ts':{permanentHomePeriodLandings:{tomorrow:'/vacations/last-minute'}},
 '../lib/home-offer-freshness.ts':freshness,'../lib/discovery-recovery-policy.ts':{},
 '../lib/home-deals-seed.ts':{acceptedHomeDealsSeed},
 };
 vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>{if(!(name in mocks))throw Error(name);return mocks[name];},Date,URLSearchParams,console});
 return props=>renderToStaticMarkup(React.createElement(module.exports.HomeLiveDeals,props));
}
const now=new Date('2026-11-07T10:00:00Z'), dates=homeDealDates('tomorrow',now);
const seed={availabilityStatus:'verified',period:'tomorrow',guests:2,locale:'he',clockKey:dealClockKey(now),renderedAt:now.toISOString(),dates,cache:{status:'fresh',checkedAt:now.toISOString()},deals:[{siteID:42,name:'SSR real card fixture',image:'/test.jpg',city:'City',area:'Area',priceGuests:2,...dates,total:900,roomID:8,onlineBooking:true}]};
test('actual HomeLiveDeals server render includes card, exact dated business href and no loader',()=>{
 const html=fixture()({initialData:seed});
 assert.match(html,/data-test-card="vacation-42"/);assert.match(html,/SSR real card fixture/);assert.match(html,/roomID=8/);assert.match(html,/guests=2/);assert.doesNotMatch(html,/home-live-deals__loading"/);
});
test('actual render rejects expired, mismatched offer dates, mode and composition',()=>{
 for(const props of [{initialData:{...seed,cache:{checkedAt:'2026-11-07T08:00:00Z'}}},{initialData:{...seed,deals:[{...seed.deals[0],from:'2026-12-01'}]}},{initialData:seed,guests:4},{initialData:seed,mode:'holidays'}]) assert.doesNotMatch(fixture()(props),/data-test-card/);
});
test('actual hydrated clock rejects previous cutoff seed',()=>{
 const next=new Date('2026-11-07T12:01:00Z');
 assert.doesNotMatch(fixture({key:dealClockKey(next),now:next})({initialData:seed}),/data-test-card/);
});

test('the prepared homepage rail is omitted without verified offers',()=>{
 assert.equal(fixture()({preparedTabs:[]}), '');
 assert.equal(fixture()({initialData:seed,preparedTabs:[{...seed,deals:[]}]}), '');
});

test('the prepared homepage rail only renders populated date tabs',()=>{
 const settings={periods:[{id:'tomorrow',label:'Active date'},{id:'weekend',label:'Empty date'}],defaultPeriod:'tomorrow'};
 const first={...seed,display:settings};
 const html=fixture()({initialData:first,preparedTabs:[first,{...first,period:'weekend',deals:[]}]});
 assert.match(html,/Active date/);
 assert.match(html,/data-test-card="vacation-42"/);
 assert.doesNotMatch(html,/Empty date|home-live-deals__loading"/);
});

test('mounted clock cannot resurrect an expired seed even while its date snapshot stays stable',()=>{
 const original=Date.now;Date.now=()=>now.getTime()+60*60_000;
 try {assert.doesNotMatch(fixture({key:dealClockKey(now),now})({initialData:seed}),/data-test-card/);} finally {Date.now=original;}
});

test('SSR mounts one useful row while retaining complete grid geometry and bounded rail geometry',()=>{
 const complete={...seed,deals:Array.from({length:42},(_,i)=>({...seed.deals[0],siteID:i+1,name:'Retained card '+i}))};
 const html=fixture()({initialData:complete,deferUntilNearViewport:true});assert.equal((html.match(/home-live-deals__item/g)||[]).length,20);assert.equal((html.match(/data-test-card=/g)||[]).length,4);assert.equal(complete.deals.length,42);
 const standalone=fixture()({initialData:complete,layout:'grid'});assert.equal((standalone.match(/home-live-deals__item/g)||[]).length,42);assert.equal((standalone.match(/data-test-card=/g)||[]).length,4);assert.equal((standalone.match(/home-live-deals__deferred-card/g)||[]).length,38);
});
