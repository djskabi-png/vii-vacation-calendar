import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {parseStayCalendar,stayCalendarDay,assessCalendarStay,supplierStayCalendar,enrichStayCalendarPrices,stayCalendarContractVariants,SupplierCalendarError,STAY_CALENDAR_STREAM_TYPE,streamStayCalendar,readStayCalendarResponse} from '../app/lib/vii-stay-calendar.ts';
import { canRequestCalendarStay, verifiedShortStayMinimum } from '../app/lib/vii-stay-calendar.ts';

const from='2026-10-23',till='2026-10-28',siteID=2566;
const day=(date,minNights=1,availableUnits=[1],closedArrival=false)=>({date,minNights,availableUnits,availableUnitCount:availableUnits.length,closedArrival});
const raw=()=>({siteID,from,till,rooms:[{roomID:4378,dates:[day('2026-10-23',3),day('2026-10-24',7),day('2026-10-25',0,[1],true),day('2026-10-26'),day('2026-10-27'),day('2026-10-28',0,[],true)]}]});
const parsed=()=>parseStayCalendar(raw(),siteID,from,till);
test('arrival-specific minimum blocks min-1 and allows min, not a weekday constant',()=>{
 const c=parsed(); assert.equal(stayCalendarDay(c,from).minimumNights,3);
 assert.deepEqual(assessCalendarStay(c,from,'2026-10-25'),{allowed:false,reason:'min_nights',minimumNights:3,roomIDs:[],availableUnitCounts:{}});
 assert.equal(assessCalendarStay(c,from,'2026-10-26').allowed,true);
 assert.equal(assessCalendarStay(c,from,'2026-10-27').allowed,true);
});
test('search only labels a verified minimum when the same unit is available for the longer stay',()=>{
 const c=parsed();
 assert.equal(verifiedShortStayMinimum(c,from,'2026-10-25'),3);
 assert.equal(verifiedShortStayMinimum(c,from,'2026-10-26'),null);
 const broken=raw();
 broken.rooms[0].dates[1]=day('2026-10-24',1,[2]);
 assert.equal(verifiedShortStayMinimum(parseStayCalendar(broken,siteID,from,till),from,'2026-10-25'),null);
 const mixed=raw();
 mixed.rooms.push({roomID:4379,dates:[]});
 assert.equal(verifiedShortStayMinimum(parseStayCalendar(mixed,siteID,from,till),from,'2026-10-25'),null);
});
test('closures and longer minimum on interior or departure nights do not block the stay',()=>{
 const c=parsed(); assert.equal(assessCalendarStay(c,from,'2026-10-28').allowed,true);
 assert.equal(stayCalendarDay(c,'2026-10-25').arrivalAllowed,false);
 assert.equal(assessCalendarStay(c,'2026-10-25','2026-10-26').reason,'closed_to_arrival');
 const r=raw();r.rooms[0].dates[0].minNights=0;r.rooms[0].dates[0].closedArrival=false;
 assert.equal(assessCalendarStay(parseStayCalendar(r,siteID,from,till),from,'2026-10-26').reason,'closed_to_arrival');
});
test('at least one same physical unit must be free for every occupied night',()=>{
 const r=raw();r.rooms[0].dates[1]=day('2026-10-24',1,[2]);
 assert.equal(assessCalendarStay(parseStayCalendar(r,siteID,from,till),from,'2026-10-26').reason,'not_available');
});
test('unknown nights, partial room coverage and unknown room selection fail closed',()=>{
 const r=raw();r.rooms.push({roomID:4379,dates:[]}); const c=parseStayCalendar(r,siteID,from,till);
 assert.equal(stayCalendarDay(c,from).known,false); assert.equal(stayCalendarDay(c,from).arrivalAllowed,false);
 assert.equal(assessCalendarStay(c,from,'2026-10-26').reason,'calendar_unknown');
 assert.equal(assessCalendarStay(c,from,'2026-10-26',4378).allowed,true);
 assert.equal(assessCalendarStay(c,from,'2026-10-26',9999).reason,'calendar_unknown');
 const missing=raw();missing.rooms[0].dates.splice(1,1);
 assert.equal(assessCalendarStay(parseStayCalendar(missing,siteID,from,till),from,'2026-10-26').reason,'calendar_unknown');
});
test('unknown calendar dates may be submitted for an exact quote without overriding a known restriction',()=>{
 const r=raw(); r.rooms[0].dates.splice(4,1);
 const partial=parseStayCalendar(r,siteID,from,till);
 const unknown=assessCalendarStay(partial,from,'2026-10-28');
 assert.equal(unknown.allowed,false);
 assert.equal(unknown.reason,'calendar_unknown');
 assert.equal(canRequestCalendarStay(unknown),true);
 assert.equal(canRequestCalendarStay(assessCalendarStay(partial,from,'2026-10-25')),false);
 assert.equal(canRequestCalendarStay(assessCalendarStay(partial,'2026-10-25','2026-10-26')),false);
});
test('different room types preserve their own arrival minimum and inventory',()=>{
 const r=raw();r.rooms.push({roomID:4379,dates:r.rooms[0].dates.map(d=>({...d,minNights:2,closedArrival:false,availableUnits:[2],availableUnitCount:1}))});
 const c=parseStayCalendar(r,siteID,from,till);
 assert.equal(stayCalendarDay(c,from).minimumNights,2);
 assert.deepEqual(assessCalendarStay(c,from,'2026-10-25').roomIDs,[4379]);
 assert.deepEqual(assessCalendarStay(c,from,'2026-10-25').availableUnitCounts,{4379:1});
 assert.equal(assessCalendarStay(c,from,'2026-10-25',4378).reason,'min_nights');
});
test('strict projection rejects malformed, duplicate and cross-context calendar values',()=>{
 for(const mutate of [r=>r.siteID=7,r=>r.from='2026-10-24',r=>r.rooms[0].dates[0].minNights=null,r=>r.rooms[0].dates[0].minNights=-1,r=>r.rooms[0].dates[0].closedArrival='false',r=>r.rooms[0].dates[0].availableUnitCount=2,r=>r.rooms[0].dates.push(r.rooms[0].dates[0]),r=>r.rooms.push(r.rooms[0])]){
  const r=raw();mutate(r);assert.throws(()=>parseStayCalendar(r,siteID,from,till),/invalid_supplier_calendar/);
 }
 const r=raw();r.private='secret';r.rooms[0].private='secret';assert.ok(!JSON.stringify(parseStayCalendar(r,siteID,from,till)).includes('secret'));
});
test('official equivalent supplier scalar variants normalize without weakening inventory checks',()=>{
 const r=raw();r.siteID=String(siteID);r.rooms[0].roomID='4378';
 for(const d of r.rooms[0].dates){d.availableUnitCount=String(d.availableUnitCount);d.minimumNights=String(d.minNights);delete d.minNights;d.closedToArrival=d.closedArrival?1:0;delete d.closedArrival;d.availableUnits=d.availableUnits.map(String);}
 const c=parseStayCalendar(r,siteID,from,till);
 assert.equal(c.rooms[0].roomID,4378);assert.equal(c.rooms[0].dates[0].minNights,3);assert.equal(c.rooms[0].dates[2].closedArrival,true);
 assert.deepEqual(stayCalendarContractVariants(c),['boolean_flags','closed_arrival_alias','minimum_nights_alias','numeric_strings']);
 const impossible=raw();delete impossible.rooms[0].dates[5].availableUnits;
 assert.deepEqual(parseStayCalendar(impossible,siteID,from,till).rooms[0].dates[5].availableUnits,[]);
 const unsafe=raw();delete unsafe.rooms[0].dates[0].availableUnits;
 assert.throws(()=>parseStayCalendar(unsafe,siteID,from,till),error=>error instanceof SupplierCalendarError&&error.diagnostic==='schema_day_rules');
});
test('calendar supplier request is bounded, no-store, fixed-origin and unpublished-safe',async()=>{
 const calls=[];const c=await supplierStayCalendar({siteID,from,till,token:'test',publishedIds:new Set([siteID]),fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json(raw());}});
 assert.equal(c.siteID,2566);assert.equal(calls.length,1);assert.match(calls[0].url,/^https:\/\/bizonline.co.il\/api\/ai\/vii\/vacations\/2566\/calendar\?/);assert.equal(calls[0].init.cache,'no-store');assert.equal(calls[0].init.redirect,'follow');
 for(const invalid of [{siteID:7},{till:'2027-10-25'},{from:'2026-02-30'}])await assert.rejects(supplierStayCalendar({siteID,from,till,token:'test',publishedIds:new Set([siteID]),...invalid,fetchImpl:async()=>{throw Error('must not call');}}),/invalid_calendar/);
});
test('supplier calendar preserves safe upstream failure diagnostics',async()=>{
 await assert.rejects(supplierStayCalendar({siteID,from,till,token:'test',publishedIds:new Set([siteID]),fetchImpl:async()=>Response.json({error_code:'booking_not_supported'},{status:409})}),error=>error instanceof SupplierCalendarError&&error.diagnostic==='supplier_http_409_booking_not_supported'&&error.upstreamStatus===409);
 await assert.rejects(supplierStayCalendar({siteID,from,till,token:'test',publishedIds:new Set([siteID]),fetchImpl:async()=>new Response('{',{status:200})}),error=>error instanceof SupplierCalendarError&&error.diagnostic==='supplier_invalid_json');
});
test('real calendar plumbing is explicit and authoritative totals survive to checkout',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const business=read('app/business/client-page.tsx'),calendar=read('app/calendar-demo.tsx'),checkout=read('app/booking/client-page.tsx'),returnHref=read('app/lib/booking-return-href.ts');
 assert.match(business,/calendarRequired=\{Boolean\(supplierSiteID\)\}/);assert.match(business,/liveCalendar=\{calendarForEditor\}/);
 assert.match(business,/!calendarMatchesQuoteParty \? \{ \.\.\.calendar, prices: \[\] \}/);
 assert.match(calendar,/illustrative \? minimumNights\(date\) : 1/);
 assert.match(calendar,/selectedStayRules = checkIn && checkOut && liveCalendar \? assessCalendarStay\(liveCalendar, checkIn, checkOut\) : null/);
 assert.match(calendar,/canRequestCalendarStay\(selectedStayRules\)/);
 assert.match(checkout,/totalPrice: supplierQuote.quote!\.totalPrice!/);assert.match(checkout,/const currentTotal = pricing \? pricing.totalPrice : 0/);
 for(const field of ['rooms','children','infants'])assert.match(returnHref,new RegExp(`params\\.set\\("${field}", input\\.${field}\\)`));
});
test('calendar failure does not dead-end selection because the stay quote revalidates',()=>{
 const source=readFileSync(new URL('../app/calendar-demo.tsx',import.meta.url),'utf8');
 assert.match(source,/calendarBlocked = calendarRequired && calendarStatus === "loading"/);
 assert.match(source,/הזמינות והמחיר ייבדקו מיד לאחר הבחירה/);
 assert.doesNotMatch(source,/calendarBlocked = calendarRequired && \(calendarStatus !== "ready"/);
});
test('calendar preserves validated supplier prices and rejects malformed price rows',()=>{
 const value=raw();value.prices=[{date:from,total:2400,nights:3}];
 const c=parseStayCalendar(value,siteID,from,till);
 assert.deepEqual(c.prices,[{date:from,total:2400,nights:3}]);
 assert.equal(stayCalendarDay(c,from).minimumStayTotal,2400);
 assert.equal(stayCalendarDay(c,from).priceNights,3);
 for(const price of [{date:from,total:0,nights:3},{date:from,total:2400,nights:0},{date:'2027-01-01',total:2400,nights:3}]){
  const invalid=raw();invalid.prices=[price];assert.throws(()=>parseStayCalendar(invalid,siteID,from,till),/invalid_supplier_calendar/);
 }
});
test('calendar price enrichment uses verified site search totals grouped by arrival minimum',async()=>{
 const calls=[];
 const c=parsed();
 const enriched=await enrichStayCalendarPrices({calendar:c,guests:2,token:'test',fetchImpl:async(_url,init)=>{
  const request=JSON.parse(init.body);calls.push(request);
  return Response.json({sites:[{siteID,available:true,dates:[{from,total:request.nights===3?2400:9999},{from:'2026-10-24',total:7000}]}]});
 }});
 assert.ok(calls.some(call=>call.siteID===siteID&&call.nights===3&&call.rooms[0].adults===2));
 assert.deepEqual(enriched.prices,[{date:from,total:2400,nights:3},{date:'2026-10-24',total:7000,nights:7}]);
 const failed=await enrichStayCalendarPrices({calendar:c,guests:2,token:'test',fetchImpl:async()=>new Response('',{status:503})});
 assert.deepEqual(failed.prices,[]);
});

test('streamed availability is selectable before the price provider finishes', async () => {
 const calendar=parsed();
 const {promise:pendingPrices,resolve:finishPrices}=Promise.withResolvers();
 const {promise:firstFrame,resolve:ready}=Promise.withResolvers();
 const notifications=[];
 const response=new Response(streamStayCalendar(calendar,()=>pendingPrices),{headers:{'Content-Type':STAY_CALENDAR_STREAM_TYPE}});
 const read=readStayCalendarResponse(response,siteID,from,till,(next)=>{
  notifications.push(next);
  ready(next);
 });
 const first=await firstFrame;
 assert.equal(notifications.length,1);
 assert.equal(stayCalendarDay(first,from).arrivalAllowed,true);
 assert.equal(stayCalendarDay(first,from).minimumNights,3);
 assert.equal(stayCalendarDay(first,from).minimumStayTotal,undefined);
 assert.equal(assessCalendarStay(first,from,'2026-10-26').allowed,true);
 finishPrices([{date:from,total:2400,nights:3}]);
 await read;
 assert.equal(notifications.length,2);
 assert.deepEqual(notifications[1].rooms,first.rooms);
 assert.equal(stayCalendarDay(notifications[1],from).minimumStayTotal,2400);
});

test('optional price failure keeps availability, and the unstreamed response is still supported', async () => {
 const calendar=parsed();
 for(const response of [
  new Response(streamStayCalendar(calendar,async()=>{throw Error('supplier deadline');}),{headers:{'Content-Type':STAY_CALENDAR_STREAM_TYPE}}),
  Response.json(calendar),
 ]){
  const notifications=[];
  await readStayCalendarResponse(response,siteID,from,till,next=>notifications.push(next));
  assert.deepEqual(notifications,[calendar]);
 }
});

test('the streamed reader tolerates partial transport chunks and rejects invalid first data', async () => {
 const encoded=new TextEncoder().encode(JSON.stringify(parsed())+'\n');
 const response=new Response(new ReadableStream({start(controller){
  controller.enqueue(encoded.slice(0,19));
  controller.enqueue(encoded.slice(19));
  controller.close();
 }}),{headers:{'Content-Type':STAY_CALENDAR_STREAM_TYPE}});
 const notifications=[];
 await readStayCalendarResponse(response,siteID,from,till,next=>notifications.push(next));
 assert.equal(notifications.length,1);
 await assert.rejects(readStayCalendarResponse(
  new Response('{"siteID":1}\n',{headers:{'Content-Type':STAY_CALENDAR_STREAM_TYPE}}),
  siteID,from,till,()=>assert.fail('invalid calendar must not be published'),
 ),/invalid_supplier_calendar/);
});

test('ending the client stream cancels its optional price lookup', async () => {
 const {promise:started,resolve:capture}=Promise.withResolvers();
 const reader=streamStayCalendar(parsed(),signal=>{
  capture(signal);
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve([]),{once:true}));
 }).getReader();
 const first=await reader.read();
 assert.equal(first.done,false);
 const signal=await started;
 await reader.cancel();
 assert.equal(signal.aborted,true);
});
