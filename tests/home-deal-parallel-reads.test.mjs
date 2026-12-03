import {homeDealsPreparation} from "./helpers/home-deals-preparation-fixtures.mjs";
import { holidayDiscoveryFixture } from './helpers/holiday-discovery-fixture.mjs';
import {requestStageTiming} from '../app/lib/request-stage-timing.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {holidayParts} from '../app/lib/holiday-deal-selection.ts';
import {regionalAvailabilityRegion,regionalPublishedIds} from '../app/lib/regional-availability.ts';
import {eligibleDealDate} from '../app/lib/deal-clock.ts';
import {homeDealDates} from '../app/lib/vii-home-deals.ts';
import {firstDealDate} from '../app/lib/deal-clock.ts';
import {validDate} from '../app/lib/vii-live-search.ts';
import {prioritizeOnlineFirst,isHomeDealOnlineEligible} from '../app/lib/vacation-online-first.ts';
import {compareVacationPriority} from '../app/lib/vacation-priority.ts';
import {holidayDiscoveryFreshness} from '../app/lib/holiday-discovery-freshness.ts';

async function loadRoute(name, dependencies) {
 dependencies.requestStageTiming=requestStageTiming;
  dependencies={homeDealDates,holidayDiscoveryFreshness,firstDealDate,validDate,prioritizeOnlineFirst,isHomeDealOnlineEligible,compareVacationPriority,runtimeCatalogDatabase:async()=>null,discoveryVacationCatalog:()=>async()=>new Map(),
    verifiedPublicDiscoveryHeaders:()=>({"Cache-Control":"no-store"}),
    VACATION_DISCOVERY_POLICY:{freshMs:30*60_000,staleMs:30*86_400_000},
    getDiscoveryHolidays:async()=>[{id:123,from:'2099-12-05',till:'2099-12-07',nights:1}],cachedDiscovery:async({load})=>({value:await load(),cache:{status:'refreshed',checkedAt:new Date().toISOString()}}),
    readCachedDiscovery:async()=>({value:{dates:homeDealDates('tomorrow'),deals:[]},cache:{status:'fresh',checkedAt:new Date().toISOString()}}),...dependencies};
  dependencies.publicDiscoveryCatalogIndex=async(world)=>{
    const [places,publishedIds]=await Promise.all([dependencies.publicCatalogSummaries(world),dependencies.publishedSupplierIds(world)]);
    return {places:places.filter(place=>publishedIds.has(place.supplierId)),publishedIds};
  };
  dependencies.cachedHolidayDiscovery = holidayDiscoveryFixture(dependencies.cachedDiscovery);
  const source=await readFile(new URL(`../app/api/vii/${name}/route.ts`,import.meta.url),'utf8');
  const compiled=stripTypeScriptTypes(source.replace(/^import .*;\r?$/gm,''),{mode:'strip'}).replace(/^export /gm,'');
 Object.assign(dependencies,homeDealsPreparation(dependencies));
  return new Function(...Object.keys(dependencies),`${compiled}; return GET;`)(...Object.values(dependencies));
}

for(const name of ['home-deals','home-holiday-deals'])test(`${name} starts independent work before slow catalog completes and preserves fresh result`,async()=>{
  const calls=[];let releaseNames;
  const dependencies={
    publicCatalogSummaries(){calls.push('names');return new Promise(resolve=>{releaseNames=resolve;});},
    publishedSupplierIds(){calls.push('ids');return Promise.resolve(new Set([1]));},
    supplierToken(){calls.push('token');return Promise.resolve('synthetic-test');},
    homeDealPeriods:[{id:'tomorrow'}], holidayParts, isContentLocale:()=>true, regionalAvailabilityRegion, regionalPublishedIds,eligibleDealDate,
    readHomeDisplaySettings:async()=>({periods:[{id:'tomorrow'}],defaultPeriod:'tomorrow'}),
    curateHomeDeals:async(_db,deals)=>deals,
  };
  const supplier=async(input)=>{
    assert.equal(input.token,'synthetic-test');assert.equal(input.publicNames.get(1),'Verified name');assert.deepEqual([...input.publicSiteIds],[1]);
    if (name === 'home-holiday-deals') { assert.equal(input.guests, 2); assert.equal(input.part, 'all'); }
    const dates=name==='home-deals'?homeDealDates('tomorrow'):{from:'2099-12-05',till:'2099-12-06'};
    return {deals:[{siteID:1,total:350,priceGuests:2,...dates}],source:'live-test'};
  };
  dependencies.getHomeDeals=supplier;dependencies.getHomeHolidayDeals=supplier;
  if(name==='home-deals') dependencies.readCachedDiscovery=async()=>({value:{dates:homeDealDates('tomorrow'),deals:[{siteID:1,total:350,priceGuests:2,...homeDealDates('tomorrow')}]},cache:{status:'fresh',checkedAt:new Date().toISOString()}});
  const get=await loadRoute(name,dependencies);
  const responsePromise=get(new Request(`https://example.test/?${name==='home-deals'?'period=tomorrow':'id=123&from=2099-12-05&till=2099-12-06'}`));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([...calls].sort(),name==='home-deals'?['ids','names']:['ids','names','token']);
  releaseNames([{supplierId:1,name:'Verified name'}]);
  const response=await responsePromise;
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const deals=(await response.json()).deals;assert.equal(deals.length,1);assert.equal(deals[0].priceGuests,2);assert.equal(deals[0].siteID,1);
});
for(const route of ['home-deals','home-holiday-deals'])test(`${route} keeps unrelated reads out of the discovery snapshot path`,async()=>{
  const source=await readFile(new URL(`../app/api/vii/${route}/route.ts`,import.meta.url),'utf8');
  if(route==='home-deals') {
    assert.match(source,/publicDiscoveryCatalogIndex\("vacations", db\)/);
    assert.doesNotMatch(source,/publicCatalogSummaries|publishedSupplierIds\(/,
      'the compact discovery index replaces full catalog and duplicate publication reads');
    assert.match(source,/const snapshotPromise = databasePromise\.then/);
    assert.match(source,/const \[display, db, index, snapshotResult\] = await Promise\.all/);
    assert.doesNotMatch(source,/candidatePeriods|selectedSnapshot = preparedSnapshots\.find/);
    assert.match(source,/readCachedDiscovery/);
    assert.doesNotMatch(source,/supplierToken|getHomeDeals/);
  } else {
    assert.match(source,/const \[db, token\] = await Promise\.all\(\[/);
    assert.ok(source.indexOf('if (!holiday) throw new Error') < source.indexOf('const { places: names, publishedIds: publicSiteIds }'));
    assert.match(source,/publicDiscoveryCatalogIndex\("vacations", db\)/);
    assert.match(source,/const resolveCatalog = async \(ids: number\[\]\) => discoveryVacationCatalog\(await publicCatalogSummaries/);
    assert.doesNotMatch(source,/publishedSupplierIds\(/);
    assert.match(source,/publicSiteIds, publicNames: new Map/);
  }
  assert.match(source,/Cache-Control.*no-store/);
  assert.match(source,/curateHomeDeals/);
});
test('display settings start before supplier requests while holiday all mode stays unfiltered',async()=>{
  const deals=await readFile(new URL('../app/api/vii/home-deals/route.ts',import.meta.url),'utf8');
  assert.ok(deals.indexOf('const displayPromise =')<deals.indexOf('const cached = await timing.measure'));
  assert.match(deals,/const \[display, db, index, snapshotResult\] = await Promise\.all/);
  assert.match(deals,/applyCuration\(snapshot.cached.value.deals, requestedPeriod\)/);
  const holidays=await readFile(new URL('../app/api/vii/home-holidays/route.ts',import.meta.url),'utf8');
  assert.ok(holidays.indexOf('const settingsPromise =')<holidays.indexOf('await getDiscoveryHolidays'));
  assert.match(holidays,/params.get\("all"\) === "1" \? null : displaySettings/);
  assert.match(holidays,/applyHolidayDisplaySettings\(holidays, settings\)/);
});
