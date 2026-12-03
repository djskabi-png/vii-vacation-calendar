import test from "node:test"; import assert from "node:assert/strict"; import { runHolidayWarmJobs, holidayWarmSelections, holidayDiscoveryKey } from "../app/lib/warm-holiday-discovery-cache.ts";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { defaultHomeDisplaySettings } from '../app/lib/home-display-settings.ts';
import { getHomeHolidayDeals } from '../app/lib/vii-home-holidays.ts';
test("holiday warm jobs run max two concurrently and isolate one failure", async () => {
  let active = 0, max = 0; const jobs = Array.from({ length: 18 }, (_, i) => async () => { active++; max = Math.max(max, active); await new Promise(r => setTimeout(r, 2)); active--; if (i === 4) throw new Error("one failure"); return i; });
  const result = await runHolidayWarmJobs(jobs, { limit: 2 });
  assert.equal(max, 2); assert.equal(result.length, 17); assert.ok(!result.includes(4));
});
test("deadline stops admitting new holiday jobs", async () => {
  let now = 0, started = 0; const jobs = Array.from({ length: 18 }, () => async () => { started++; now += 10; return started; });
  const result = await runHolidayWarmJobs(jobs, { limit: 2, deadline: 25, now: () => now });
  assert.ok(started <= 4); assert.equal(result.length, started);
});

test("the production holiday warmer caps date probes across its two active holidays", () => {
  const source = readFileSync(new URL("../app/lib/warm-holiday-discovery-cache.ts", import.meta.url), "utf8");
  assert.match(source, /runHolidayWarmJobs\(jobs, \{ limit: 2, deadline \}\)/);
  assert.match(source, /sequentialDateQueries: true/);
});

test('cold holiday warming processes at most two supplier ranges together and returns the same offers', async () => {
  const holiday = {id: 5, name: 'Fixture', from: '2027-01-04', till: '2027-01-14', nights: 1, windowSearch: true};
  async function run(sequentialDateQueries) {
    let active = 0;
    let max = 0;
    const fetchImpl = async (url, init) => {
      assert.match(url, /vacations\/search$/);
      const { nights, rooms } = JSON.parse(init.body);
      active++;
      max = Math.max(max, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return Response.json({ created: `range-${nights}`, sites: [{ siteID: 20, available: true, minTotal: rooms[0].adults * 100,
        cheapest: { from: holiday.from, till: `2027-01-0${4+nights}`, rooms: [{roomID: 2}] } }] });
    };
    const resolveCatalog = async () => new Map([[20,{ name:'Fixture', images:['/fixture.webp'], city:'City', area:'Area',
      score:9, reviews:3, rooms:[{roomID:2,basisGuests:8,maxGuests:30}] }]]);
    const offers = await runHolidayWarmJobs([2,6].map(guests=>()=>getHomeHolidayDeals({
      id:5, holidays:[holiday], token:'fixture', publicSiteIds:new Set([20]), guests, fetchImpl, resolveCatalog, sequentialDateQueries,
    })),{limit:2});
    return { max, offers:offers.sort((a,b)=>a.deals[0].priceGuests-b.deals[0].priceGuests) };
  }
  const before = await run(false);
  const after = await run(true);
  assert.equal(before.max,8);
  assert.equal(after.max,2);
  assert.deepEqual(after.offers,before.offers);
});

test('near-date warming never reads the full catalog or supplier token for fresh snapshots', async () => {
  const source = readFileSync(new URL('../app/lib/warm-vacation-discovery-cache.ts', import.meta.url), 'utf8');
  const compiled = stripTypeScriptTypes(source.replace(/^import .*;\r?$/gm,'').replace(/^export /gm,''), {mode:'strip'});
  let checks = 0;
  const factory = new Function('cachedDiscovery','homeDealDates','homeDealPeriods','publicCatalogSummaries','supplierToken',
    `${compiled};return warmVacationDiscoveryCache;`);
  const rejectRead = () => { throw new Error('snapshot hit must stay lightweight'); };
  const warm = factory(async () => { checks++; return {cache:{status:'fresh'},value:{deals:[{}]}}; },
    period => ({from:period,till:period,nights:1}), ['tomorrow','weekend','friday','thursday'].map(id=>({id:id})),
    rejectRead, rejectRead);
  const rows = await warm({});
  assert.equal(checks,4);
  assert.ok(rows.every(row=>row.status==='fresh'&&row.count===1));
});

test('visible CMS holidays are all prepared for two guests before larger parties; hidden and exact dates are respected', () => {
 const holidays = Array.from({length:8}, (_,i)=>({id:i+1,name:`Holiday ${i}`,from:'2027-02-01',till:'2027-02-10',nights:2,windowSearch:false}));
 const settings = defaultHomeDisplaySettings(); settings.hiddenHolidayIds.add(1); settings.holidayDates.set(2,{from:'2027-02-04',till:'2027-02-06'});
 const selections = holidayWarmSelections(holidays,settings);
 assert.equal(selections.length,18);
 assert.deepEqual(selections.slice(0,6).map(s=>s.guests),[2,2,2,2,2,2]);
 assert.deepEqual(selections.slice(0,6).map(s=>s.holiday.id),[3,4,5,6,7,8]);
 // Exact dates sort according to their actual stay and still participate when visible.
 settings.holidayLimit=8;
 const exact=holidayWarmSelections(holidays,settings).find(s=>s.holiday.id===2);
 assert.equal(exact.requestedFrom,'2027-02-04'); assert.equal(exact.requestedTill,'2027-02-06');
});

test('a fixed future holiday snapshot survives the daily cutoff but never crosses a stay, party or part identity', () => {
 const base={id:139,from:'2027-02-13',till:'2027-02-14',guests:2,part:'all'};
 assert.deepEqual(holidayDiscoveryKey({...base,now:new Date('2026-11-07T11:59:59Z')}),holidayDiscoveryKey({...base,now:new Date('2026-11-07T12:00:00Z')}));
 for(const changed of [{guests:6},{part:'start'},{from:'2027-02-14'},{requestedFrom:'2027-02-13',requestedTill:'2027-02-14'}]) assert.notDeepEqual(holidayDiscoveryKey({...base,...changed}),holidayDiscoveryKey(base));
});
