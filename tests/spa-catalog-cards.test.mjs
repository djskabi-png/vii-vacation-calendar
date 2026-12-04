import test from 'node:test';
import assert from 'node:assert/strict';
import spa from '../app/data/spaplus-catalog.json' with {type:'json'};
import {catalogResponse} from '../app/api/catalog/route.ts';
import {spaPlacesFromSites,spaSearchCardsFromSites} from '../app/lib/spa-discovery-card.ts';
import {PREVIEW_CARD_IMAGE_LIMIT,resolvePublicSliderMedia} from '../app/lib/public-media-policy.ts';
const request=query=>new Request('https://vii.spaplus.co/api/catalog?'+query);

test('card projection retains every accepted SPA identity, media, price and coordinate without another DB read',async()=>{
  const sites=spa.sites.slice(0,3);let reads=0;
  const db={prepare(sql){reads++;return{bind(){return this;},async first(){return sql.includes('supplier_catalog_state')?{activeRunId:'accepted',activeCount:sites.length,acceptedAt:'2026-11-05T12:00:00Z'}:null;},async all(){return{results:sql.includes('supplier_catalog_entries')?sites.map(site=>({supplierId:site.id,summaryJson:JSON.stringify(site)})):[]};}};}};
  const raw=await catalogResponse(request('world=spa'),db);const baseReads=reads;const source=await raw.json();reads=0;
  const response=await catalogResponse(request('world=spa&view=cards'),db);const body=await response.json();
  assert.equal(body.source,'runtime');assert.equal(reads,baseReads);
  // The card route is JSON, so properties with undefined values are omitted by
  // the wire format. Compare against that exact public representation rather
  // than against the pre-serialization in-memory object.
  assert.deepEqual(body.entries.map(entry=>entry.summary),JSON.parse(JSON.stringify(spaSearchCardsFromSites(source.entries.map(entry=>entry.summary)))));
  assert.deepEqual(body.entries.map(entry=>entry.supplierId),sites.map(site=>site.id));
  assert.ok(body.entries.every(entry=>entry.summary.world==='spa'&&!Object.hasOwn(entry.summary,'packages')));
  assert.equal(response.headers.get('Cache-Control'),raw.headers.get('Cache-Control'));
});
test('listing transport preserves exactly the existing distinct preview images and keeps the full venue gallery intact',()=>{
  const site={...spa.sites[0],gallery:['/media/c3a6274bfd08091a.jpeg','/gallery/1791884790718478.jpeg',...Array.from({length:20},(_,i)=>`/gallery/preview-${i}.jpg`)]};
  const [full]=spaPlacesFromSites([site]); const [preview]=spaSearchCardsFromSites([site]);
  const display=card=>[...new Set([card.image,...card.images].map(image=>resolvePublicSliderMedia({image,topic:`${card.world} ${card.name} ${card.area} ${card.features.join(' ')}`}).image))];
  assert.deepEqual(display(preview),display(full).slice(0,PREVIEW_CARD_IMAGE_LIMIT));
  assert.ok(full.images.length>PREVIEW_CARD_IMAGE_LIMIT);
  assert.deepEqual(preview.spaPackagePrices,full.spaPackagePrices);
  assert.deepEqual(preview.spaFacilityTerms,full.spaFacilityTerms);
});
test('cards are rejected outside the public SPA list before querying the database',async()=>{
  let reads=0;const db={prepare(){reads++;throw Error('unexpected');}};
  for(const query of ['world=vacations&view=cards','world=events&view=cards','world=rooms&view=cards','world=spa&view=cards&id=6'])assert.equal((await catalogResponse(request(query),db)).status,400);
  assert.equal(reads,0);
});
test('fallback card projection keeps the complete accepted snapshot with a smaller payload',async()=>{
  const raw=await catalogResponse(request('world=spa'),null);const full=await raw.text();
  const response=await catalogResponse(request('world=spa&view=cards'),null);const compact=await response.text();const body=JSON.parse(compact);
  assert.equal(body.entries.length,spa.sites.length);
  assert.equal(body.source,'bundled-fallback');assert.ok(compact.length<full.length);
});
