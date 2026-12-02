import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spaSearchStateFromValues,spaSearchHref,spaSearchTitle,spaItemMatchesSearch} from '../app/data/spa-search-landings.ts';
import {vacationRegionByLabel,cleanVacationPath} from '../app/data/vacation-landings.ts';
import {eventSearchHref,hourlySearchHref,mergeSearchHref,searchLocationFromSlug} from '../app/data/world-search-landings.ts';
import {regionalAvailabilityRegion,selectRegionalOffers} from '../app/lib/regional-availability.ts';
import {approvedSearchLocationFromSlug} from '../app/lib/world-location-pages.ts';
import {matchesSearchLocation} from '../app/data/search-taxonomy.ts';
import {completePlaceSearchResults} from '../app/lib/nearby-recommendations.ts';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('Jerusalem city matches stay ahead of neighboring towns that share its regional name',()=>{
 const city={slug:'city',location:'ירושלים',area:'ירושלים והרי יהודה'},neighbor={slug:'neighbor',location:'גבעת זאב',area:'ירושלים והרי יהודה'};
 assert.equal(matchesSearchLocation(city,'ירושלים'),true);assert.equal(matchesSearchLocation(neighbor,'ירושלים'),false);
 assert.equal(matchesSearchLocation(neighbor,'ירושלים והסביבה'),true);assert.equal(matchesSearchLocation(neighbor,'ירושלים והרי יהודה'),true);
 const exact=[neighbor,city].filter(place=>matchesSearchLocation(place,'ירושלים'));
 assert.deepEqual(completePlaceSearchResults(exact,[neighbor,city],p=>p.slug).map(p=>p.slug),['city','neighbor']);
});
test('curated region routes remain approved even when catalog rows use cities instead of umbrella regions',()=>{
  assert.equal(approvedSearchLocationFromSlug('events','north'),'צפון');
  assert.equal(approvedSearchLocationFromSlug('events','center'),'מרכז');
  assert.equal(approvedSearchLocationFromSlug('hourly','haifa'),'חיפה');
  assert.equal(approvedSearchLocationFromSlug('events','definitely-unknown'),null);
});
test('equivalent scopes use one clean route per world without dropping selection',()=>{
 for(const label of ['דרום','הנגב','דרום ונגב']){
  assert.equal(cleanVacationPath(label),'/vacations/south-negev');
  assert.equal(eventSearchHref(label),'/events/search/south');
  assert.equal(hourlySearchHref(label),'/hourly/search/south');
  assert.equal(regionalAvailabilityRegion(label)?.label,'דרום ונגב');
 }
 for(const label of ['גוש דן','תל אביב והסביבה','תל אביב וגוש דן']){
  assert.equal(spaSearchHref(spaSearchStateFromValues(label)), '/spas/search/tel-aviv-area');
  assert.equal(cleanVacationPath(label),'/vacations/tel-aviv-area');
  assert.equal(eventSearchHref(label),'/events/search/tel-aviv-area');
  assert.equal(hourlySearchHref(label),'/hourly/search/tel-aviv-area');
  assert.equal(regionalAvailabilityRegion(label)?.label,'תל אביב וגוש דן');
 }
 for(const label of ['חיפה והסביבה','חיפה וחוף הכרמל','חיפה והכרמל']){
  assert.equal(spaSearchHref(spaSearchStateFromValues(label)), '/spas/search/haifa-carmel');
  assert.equal(cleanVacationPath(label),'/vacations/haifa-carmel');
  assert.equal(eventSearchHref(label),'/events/search/haifa-carmel');
  assert.equal(hourlySearchHref(label),'/hourly/search/haifa-carmel');
 }
 assert.equal(vacationRegionByLabel('תל אביב').slug,'tel-aviv');
 assert.equal(searchLocationFromSlug('events','tel-aviv-area'),'תל אביב וגוש דן');
});
test('the former opaque south search URL permanently redirects instead of rendering a false 404',()=>{
 const route=read('app/vacations/search/[location]/page.tsx');
 assert.match(route,/requestedLocation === "city-drvm-1vh8x"/);
 assert.match(route,/permanentRedirect\("\/vacations\/south-negev"\)/);
});
test('semantic location routes accept every location they can generate, independent of curated world options',()=>{
 assert.equal(hourlySearchHref('חיפה'),'/hourly/search/haifa');
 assert.equal(searchLocationFromSlug('hourly','haifa'),'חיפה');
 assert.equal(searchLocationFromSlug('hourly','haifa-carmel'),'חיפה והכרמל');
 assert.equal(searchLocationFromSlug('events','eilat'),'אילת והערבה');
 assert.equal(searchLocationFromSlug('hourly','not-a-real-place'),undefined);
});
test('live catalog cities use clean ASCII routes and retain hard filters',()=>{
 const hourly=hourlySearchHref('טירת כרמל');
 const events=eventSearchHref('טירת כרמל');
 assert.match(hourly,/^\/hourly\/search\/[a-z0-9-]+$/);
 assert.match(events,/^\/events\/search\/[a-z0-9-]+$/);
 assert.equal(mergeSearchHref(hourly,new URLSearchParams({maxPrice:'250'})),`${hourly}?maxPrice=250`);
});
test('known sparse semantic routes reach nearby recovery instead of returning a false 404',()=>{
 const hourlyRoute=read('app/hourly/search/[region]/page.tsx');
 const eventRoute=read('app/events/search/[region]/page.tsx');
 const vacationRoute=read('app/components/vacation-landing-route.tsx');
 assert.match(hourlyRoute,/if \(!location\) notFound\(\)/);
 assert.doesNotMatch(hourlyRoute,/\.some\(\(place\) => matchesSearchLocation/);
 assert.match(eventRoute,/if \(!location\) notFound\(\)/);
 assert.doesNotMatch(eventRoute,/if \(!matching\.length\) notFound\(\)/);
 assert.match(eventRoute,/nearbySearchRecommendations/);
 assert.doesNotMatch(vacationRoute,/if \(!listings\.length\) notFound\(\)/);
 assert.match(vacationRoute,/nearbySearchRecommendations/);
});
test('event and vacation result clients fall back from incomplete city coordinates to regional nearest results',()=>{
 const eventSearch=read('app/events/search/page.tsx');
 const vacationSearch=read('app/search/page.tsx');
 assert.match(eventSearch,/nearbyEventResults\(eligible, area, filtered\.length, managedGeography\)/);
 assert.match(read('app/lib/nearby-recommendations.ts'),/return nearbySearchRecommendations\(eligible, area, geography/);
 assert.doesNotMatch(eventSearch,/nearbyPlacesForSelection\(eligible/);
 assert.match(vacationSearch,/nearbySearchRecommendations\(eligible, area, managedGeography/);
 assert.match(vacationSearch,/nearbySearchRecommendations\(draftCandidates, shownFilters\.area, managedGeography/);
});
test('event nearby disclosure spans the full desktop results grid',()=>{
 assert.match(read('app/components/nearby-search-notice.tsx'),/nearby-search-notice/);
 assert.match(read('app/results-view.css'),/\.event-list\.results-view--grid > \.nearby-search-notice/);
});
test('new metro titles are localized and retain audience and feature constraints',()=>{
 const state=spaSearchStateFromValues('גוש דן','couple',['pool']);
 for(const language of ['en','fr','ru']) assert.doesNotMatch(spaSearchTitle(state,language),/[\u0590-\u05ff]|undefined/);
 const spa={id:'spa-1',location:'רמת גן',area:'מרכז',features:['חבילות זוגיות'],name:'Place',description:'בריכה',spaFacilityTerms:['בריכה'],spaPackagePrices:{all:[100],couple:[100]},world:'spa'};
 assert.equal(spaItemMatchesSearch(spa,state),true);
 assert.equal(spaItemMatchesSearch({...spa,spaPackagePrices:{all:[100],single:[100]}},state),false);
 assert.equal(spaItemMatchesSearch({...spa,spaFacilityTerms:[],description:'בריכה בתיאור בלבד'},state),false);
});
test('regional sliders choose local metro offers before nearby and never invent a place',()=>{
 const places=[{supplierId:1,location:'תל אביב',area:'מרכז',lat:32.08,lng:34.78},{supplierId:2,location:'בת ים',area:'מישור החוף והשפלה',lat:32.0,lng:34.75},{supplierId:3,location:'גבעתיים',area:'מישור החוף והשפלה',lat:32.07,lng:34.81},{supplierId:4,location:'אילת',lat:29.5,lng:34.9}];
 const offers=[{id:4},{id:2},{id:1},{id:3},{id:999}];
 const result=selectRegionalOffers(offers,places,'גוש דן',{placeId:x=>x.id,key:x=>String(x.id)});
 assert.deepEqual(result.offers.map(x=>x.id),[2,1,3]);
 assert.equal(result.expanded,false);
});
test('spa UI and shared picker use the canonical boundary, preserve non-geographic hardfilters',()=>{
 const ui=read('app/components/world-map-results.tsx');
 assert.match(ui,/matchesSearchLocation\(item, location\)/);
 assert.doesNotMatch(ui,/item\.area === location \|\| item\.location === location/);
 assert.match(ui,/const state = spaSearchStateFromValues\(undefined, spaAudience, selectedFilters\)/);
 assert.match(ui,/spaItemMatchesSearch\(item, state\)/);
 assert.equal(spaItemMatchesSearch({name:'Fixture',location:'ירושלים',area:'ירושלים והסביבה',features:['בריכה','סאונה יבשה','חבילות זוגיות'],spaFacilityTerms:['בריכה','סאונה יבשה'],spaPackagePrices:{all:[100],couple:[100]}},spaSearchStateFromValues(undefined,'couple',['pool','sauna'])),true);
 assert.equal(spaItemMatchesSearch({name:'Fixture',features:['בריכה','חבילות זוגיות'],spaFacilityTerms:['בריכה']},spaSearchStateFromValues(undefined,'couple',['pool','sauna'])),false);
 assert.match(ui,/availability\.sites\.has/);
 assert.match(read('app/components/search-box.tsx'),/destinationInventory\(managedGeography/);
 assert.match(read('app/components/search-box.tsx'),/matchingDestinations\(destinations, locationQuery, translate\)/);
});
