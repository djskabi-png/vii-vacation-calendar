import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { semanticNearbyPath } from '../app/lib/homepage-search-href.ts';
import { applyVacationBedroomSelection } from '../app/lib/vacation-party.ts';
import { canUpdateWorldSearchLocally } from '../app/lib/local-world-search-navigation.ts';
import { isSpaDateOnlyNavigation } from '../app/lib/spa-search-availability-client.ts';
const source=fs.readFileSync(new URL('../app/components/search-box.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('search-box.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function actualFunction(name,ctx){let found;function visit(node){if(ts.isFunctionDeclaration(node)&&node.name?.text===name)found=node;ts.forEachChild(node,visit)}visit(ast);assert.ok(found,name);
 const code=ts.transpileModule(found.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return new Function('ctx',`with(ctx){${code};return ${name};}`)(ctx);
}
test('actual nearby choice preserves the browser point for ranking and does not narrow to a city',async()=>{
 let selection,status;const ctx={locating:false,nearbyRequestRef:{current:0},setLocating:()=>{},setLocationStatus:value=>{status=value},requestNearbyOrigin:async()=>({lat:32.08,lng:34.78}),chooseLocation:(...args)=>{selection=args}};
 await actualFunction('chooseNearbyLocation',ctx)();assert.deepEqual(selection,['כל הארץ',true]);
 ctx.requestNearbyOrigin=async()=>{throw Error('denied')};selection=undefined;await actualFunction('chooseNearbyLocation',ctx)();assert.equal(selection,undefined);assert.match(status,/לא הצלחנו/);
});
for(const mode of ['vacation','events','spa','hourly'])test(`actual ${mode} submission uses the canonical nearby page without coordinates and retains date/party context`,async()=>{
 let target,tracking,recent;const emptyRange={from:'2026-11-26',till:'2026-11-28',to:'2026-11-28'};
 const warmups=[];
 const ctx={hasLocationQuery:false,isSearchingRef:{current:false},clearedSearchRef:{current:false},setIsSearching:()=>{},closeEditor:()=>{},searchNavigationOrigin:{current:null},locationValueRef:{current:'כל הארץ'},canonicalSearchLocation:value=>value,
 maximumPriceRef:{current:0},spaAudience:null,spaDateRef:{current:{date:'2026-11-26',withoutDate:false}},guests:5,eventDateRangeRef:{current:emptyRange},vacationPartyRef:{current:{adults:3,children:2,infants:0,pets:0,rooms:2}},vacationDateRangeRef:{current:emptyRange},vacationFlexibleSearchRef:{current:null},
 mode,routeMode:mode,isHourly:mode==='hourly',vacationType:mode==='vacation'?'וילות':undefined,cleanAccommodationPath:()=>'/villas',cleanVacationPath:()=>'/vacations',spaSearchHref:()=>'/spas/spa-with-pool',spaSearchStateFromValues:()=>({}),initialSpaFeatures:mode==='spa'?['pool','heated-pool']:[],eventSearchHref:()=>'/events/search',hourlySearchHref:()=>'/hourly',basePath:undefined,initialLocation:undefined,
 mergeSearchHref:(route,params)=>route+(params.size?'?'+params:''),applyVacationBedroomSelection,searchParamsKey:'',language:'he',isWholeCountrySelection:value=>value==='כל הארץ',nearbySelectionRef:{current:true},
 document:{querySelector:()=>null},isSpaDateOnlyNavigation,canUpdateWorldSearchLocally,window:{location:{origin:'https://vii.spaplus.co',pathname:'/old',search:''},setTimeout:()=>0,dispatchEvent:()=>{}},CustomEvent,NAVIGATION_START_EVENT:'vii:navigation-start',NAVIGATION_RECOVERY_DELAY_MS:8000,searchTimeout:{current:undefined},finishSearch:()=>{},trackSearchSubmitted:value=>{tracking=value},recordRecentSearch:value=>{recent=value},localizedPath:path=>path,router:{push:value=>{target=value}}};
 ctx.semanticNearbyPath=semanticNearbyPath;
 ctx.startExactVacationDiscovery=params=>warmups.push(['exact',params.get('from')]);
 ctx.startVacationHolidayMatch=params=>warmups.push(['holiday',params.get('from')]);
 ctx.fetchPublishedSearchCatalog=async world=>{warmups.push(['catalog',world]);};
 actualFunction('search',ctx)();assert.ok(target);assert.deepEqual(recent,{mode,location:'כל הארץ',href:target});const url=new URL(target,'https://vii.spaplus.co');assert.equal(url.searchParams.has('sort'),false);assert.equal(url.searchParams.has('location'),false);assert.equal(url.searchParams.has('lat'),false);assert.equal(url.searchParams.has('lng'),false);assert.doesNotMatch(target,/32\.08|34\.78/);
 assert.equal(url.pathname,{vacation:'/vacations/near-me',events:'/events/near-me',spa:'/spas/near-me',hourly:'/hourly/near-me'}[mode]);
 await Promise.resolve();
 assert.deepEqual(warmups,mode==='vacation'?[['exact','2026-11-26'],['holiday','2026-11-26'],['catalog','vacations']]:[]);
 if(mode==='vacation')assert.equal(url.searchParams.get('type'),'וילות');
 if(mode==='spa')assert.equal(url.searchParams.get('features'),'pool,heated-pool');
 assert.equal(tracking.location,'כל הארץ');if(mode==='vacation'){assert.equal(url.searchParams.get('from'),'2026-11-26');assert.equal(url.searchParams.get('children'),'2');assert.equal(url.searchParams.get('rooms'),'2')}
 if(mode==='spa')assert.equal(url.searchParams.get('date'),'2026-11-26');if(mode==='events')assert.equal(url.searchParams.get('guests'),'5');

 ctx.isSearchingRef.current=false;
 ctx.clearedSearchRef.current=true;
 ctx.nearbySelectionRef.current=false;
 ctx.searchParamsKey='online=1&rooms=5&bedrooms=5&slot=morning&date=2026-11-26&minPrice=250&sort=nearest';
 ctx.window.location.pathname='/spas/spa-with-pool';
 ctx.spaSearchHref=state=>state.features.length?'/spas/spa-with-pool':'/spas';
 ctx.spaSearchStateFromValues=(_location,_audience,features)=>({features});
 ctx.spaDateRef.current={date:null,withoutDate:false};
 ctx.guests=0;
 ctx.eventDateRangeRef.current={from:null,to:null};
 ctx.vacationDateRangeRef.current={from:null,till:null};
 ctx.vacationPartyRef.current={adults:2,children:0,infants:0,pets:0,rooms:1};
 ctx.startExactVacationDiscovery=()=>{throw new Error('Unavailable search warmup');};
 target=undefined;
 actualFunction('search',ctx)();
 assert.ok(target,'preloading is optional and must never block navigation');
 const cleared=new URL(target,'https://vii.spaplus.co');
 assert.equal(cleared.pathname,{vacation:'/vacations',events:'/events/search',spa:'/spas',hourly:'/hourly'}[mode]);
 assert.equal(cleared.search,'');
});

test('mounted event and hourly result destinations accept only changes they can render from the current inventory',()=>{
 const u=path=>new URL(path,'https://vii.spaplus.co');
 assert.equal(canUpdateWorldSearchLocally(u('/events/search'),u('/events/search?from=2026-12-09&to=2026-12-09&guests=20'),'events'),true);
 assert.equal(canUpdateWorldSearchLocally(u('/fr/events/search/north?view=list'),u('/fr/events/search/north?guests=20&view=list'),'events'),true);
 assert.equal(canUpdateWorldSearchLocally(u('/events/place/event-1085'),u('/events/search?from=2026-12-09&guests=20'),'events'),false);
 assert.equal(canUpdateWorldSearchLocally(u('/events/search?type=villas'),u('/events/search?guests=20'),'events'),false);
 assert.equal(canUpdateWorldSearchLocally(u('/hourly'),u('/hourly?maxPrice=250'),'hourly'),true);
 assert.equal(canUpdateWorldSearchLocally(u('/hourly?maxPrice=250'),u('/hourly'),'hourly'),true);
 assert.equal(canUpdateWorldSearchLocally(u('/hourly/search/north?features=jacuzzi'),u('/hourly/search/north?maxPrice=250&features=jacuzzi'),'hourly'),true);
 assert.equal(canUpdateWorldSearchLocally(u('/hourly'),u('/hourly/search/north?maxPrice=250'),'hourly'),false);
});
test('actual location choice advances to the correct step and never submits',()=>{
 for(const isHourly of [false,true]){
  let searched=false,step,focused;
  const ctx={nearbySelectionRef:{current:false},setNearbySelection:()=>{},canonicalSearchLocation:value=>value,
    locationValueRef:{current:''},setLocationValue:()=>{},setLocationQuery:()=>{},setLocationStatus:()=>{},setActiveSuggestion:()=>{},
    search:()=>{searched=true},isHourly,openEditor:value=>{step=value},focusStep:value=>{focused=value}};
  actualFunction('chooseLocation',ctx)('כל הארץ',true);
  assert.equal(searched,false);
  assert.equal(ctx.nearbySelectionRef.current,true);
  assert.equal(ctx.locationValueRef.current,'כל הארץ');
  assert.equal(step,isHourly?'price':'dates');
  assert.equal(focused,step);
 }
});
