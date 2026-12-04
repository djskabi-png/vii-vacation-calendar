import { PUBLIC_CATALOG_NAVIGATION_HEADER, isCatalogNavigationHintCandidate } from '../shared/public-catalog-navigation.ts';
import { catalogPlaceWorld } from '../shared/catalog-place-fresh-read.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { publicCachePolicy } from '../worker/public-response-cache.ts';
import { servePublicGalleryMedia } from '../worker/public-gallery-media.ts';
import galleryManifest from '../app/data/legacy-gallery-media.json' with {type:'json'};
import { withServerRequestReads } from '../app/lib/server-request-reads.ts';
import { GET as publicQualityKeys } from '../app/.well-known/vii-quality-jwks.json/route.ts';
import { publicQuickChoicesResponse } from '../app/api/vii/quick-choices/route.ts';
import { defaultQuickChoices } from '../app/lib/quick-choices.ts';
import { readPublishedQuickChoices } from '../app/lib/quick-choices-store.ts';
import { hasQuickChoicesDocumentSeed } from '../app/lib/header-search-visibility.ts';
import { rewriteCanonicalStream } from '../worker/stream-canonical.ts';
import { rewriteOriginStream } from '../worker/stream-origin.ts';
import { mayHaveLegacyRedirect } from '../app/lib/redirect-path-policy.ts';
import { spaSearchAvailabilityResponse } from '../app/lib/spa-search-availability.ts';
import { eventDealDate } from '../app/lib/event-deal-dates.ts';
import { EVENT_SEARCH_REQUEST_HEADER, exactEventAvailability } from '../app/lib/event-search-request.ts';
import { EXACT_VACATION_DISCOVERY_HEADER } from '../app/lib/exact-vacation-discovery.ts';
import { eventSearchAvailabilityResponse } from '../worker/event-search-availability.ts';

const source=await readFile(new URL('../worker/index.ts',import.meta.url),'utf8');
const transform=context=>root=>{
  const visit=node=>{
    if(ts.isImportDeclaration(node)||ts.isExportAssignment(node)||ts.isExportDeclaration(node))return undefined;
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='vinext/server/app-router-entry') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadApp'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='./public-gallery-media.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadGallery'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='../app/.well-known/vii-quality-jwks.json/route.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadQualityKeys'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='../app/api/vii/quick-choices/route.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadQuickChoices'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='../app/lib/spa-search-availability.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadSpaAvailability'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='./event-search-availability.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadEventAvailability'),undefined,[]);
    if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]?.text==='../app/lib/legacy-route-map.ts') return ts.factory.createCallExpression(ts.factory.createIdentifier('loadLegacy'),undefined,[]);
    return ts.visitEachChild(node,visit,context);
  };
  return ts.visitNode(root,visit);
};
const executable=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},transformers:{before:[transform]}}).outputText.replace(/^export \{\};?\s*$/gm,'');
function instance({loadApp,read=async()=>null,onCacheRead=()=>{},htmlRewriter,database=()=>undefined,loadLegacy=async()=>({legacyDisposition:()=>null,looksLikeUninventoriedLegacyPath:()=>false})}){
  const dependencies={PUBLIC_CATALOG_NAVIGATION_HEADER,EVENT_SEARCH_REQUEST_HEADER,EXACT_VACATION_DISCOVERY_HEADER,isCatalogNavigationHintCandidate,catalogPlaceWorld,loadApp,loadGallery:async()=>({servePublicGalleryMedia}),loadQualityKeys:async()=>({GET:publicQualityKeys}),loadQuickChoices:async()=>({publicQuickChoicesResponse}),loadSpaAvailability:async()=>({spaSearchAvailabilityResponse}),loadEventAvailability:async()=>({eventSearchAvailabilityResponse}),readPublishedQuickChoices,cloudflareDatabaseForEnv:database,deploymentMediaAliases:{},shouldCheckRedirect:()=>false,
    mayHaveLegacyRedirect,loadLegacy,publicCachePolicy,
    readPublicCache:async(...args)=>{onCacheRead();return read(...args);},refreshPublicCacheAhead:()=> 'fresh',
    storePublicCache:response=>response,editorialWorldLinks:[],withServerRequestReads,rewriteCanonicalStream,rewriteOriginStream,HTMLRewriter:htmlRewriter};
  return new Function(...Object.keys(dependencies),executable+'\nreturn { ...worker, quickChoicesDocumentSeed };')(...Object.values(dependencies));
}
const ctx={waitUntil(){}};
const request=path=>new Request(`https://vii.spaplus.co${path}`,{headers:{Accept:'text/html'}});

test('the event discovery snapshot is reused for its exact date and group and leaves a venue quote live', async () => {
  const date=eventDealDate(2);
  const query={world:'events',from:date,till:date,guests:25,slot:'evening'};
  assert.equal(exactEventAvailability(query).discovery,false);
  assert.equal(exactEventAvailability({...query,discoverySearch:true}).discovery,true);
  assert.equal(exactEventAvailability({...query,includePlaces:true}),null);
  assert.equal(exactEventAvailability({...query,guests:0}),null);
  assert.notDeepEqual(exactEventAvailability(query).key,exactEventAvailability({...query,guests:20}).key);
  assert.notDeepEqual(exactEventAvailability(query).key,exactEventAvailability({...query,slot:'morning'}).key);
  const checkedAt=Date.now()-1_000;
  const DB={prepare:()=>({bind:()=>({first:async()=>({
    payload:JSON.stringify({results:[{siteID:61,available:true,total:4000}],checkedAt:new Date(checkedAt).toISOString()}),
    checked_at:checkedAt,stale_until:checkedAt+300_000,
  })})})};
  const worker=instance({database:env=>env.DB,loadApp:()=>assert.fail('fresh event discovery loaded the application')});
  const probe=new Request('https://vii.spaplus.co/api/vii/live-search',{method:'POST',headers:{[EVENT_SEARCH_REQUEST_HEADER]:'1',origin:'https://vii.spaplus.co'},body:JSON.stringify({...query,discoverySearch:true})});
  const result=await worker.fetch(probe,{DB},ctx);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('X-VII-Discovery-Cache'),'fresh');
  assert.deepEqual((await result.json()).results,[{siteID:61,available:true,total:4000}]);
});

test('the exact public SPA date reaches the accepted snapshot without loading the application', async () => {
  const date = eventDealDate(2);
  const path = `/api/spa/search-availability?date=${date}`;
  let reads = 0;
  let application = 0;
  let rows = [{ date, siteID: 12, available: 0 }, { date, siteID: 35, available: 1 }];
  const DB = { prepare: sql => {
    assert.match(sql, /^SELECT .* FROM vii_discovery_offer_cache_v1 WHERE cache_key = \?$/);
    return { bind: () => ({ first: async () => {
      reads++;
      const now = Date.now();
      return { payload: JSON.stringify(rows), checked_at: now - 100, stale_until: now + 120_000 };
    } }) };
  } };
  const worker = instance({ database: env=>env.DB, loadApp: () => ({default: {fetch: () => {
    application++;
    return Response.json({ app: true });
  }}}) });
  const response = await worker.fetch(request(path), { DB }, ctx);
  assert.deepEqual(await response.json(), { mode: 'check', availableSiteIds: [35] });
  assert.match(response.headers.get('Server-Timing'), /vii-spa-snapshot;dur=\d+/);
  assert.equal(response.headers.get('Cache-Control'), 'private, max-age=30');
  rows = [];
  assert.equal((await worker.fetch(request(path), { DB }, ctx)).status, 503);
  const forward = await worker.fetch(request(`/api/spa/search-availability?date=${eventDealDate(8)}`), { DB }, ctx);
  assert.deepEqual(await forward.json(), { mode: 'browse' });
  assert.equal(reads, 2);
  assert.equal(application, 0);
  for (const route of [`${path}&date=${date}`, `${path}&unexpected=1`]) {
    assert.deepEqual(await (await worker.fetch(request(route), { DB }, ctx)).json(), { app: true });
  }
  assert.equal(application, 2);
});

test('the public quick list reads only published D1 choices without loading the app or serving stale values', async () => {
  let reads = 0;
  const choices = defaultQuickChoices();
  choices[1].state = 'paused';
  const DB = { prepare: () => ({ all: async () => {
    reads++;
    return { success: true, results: [{ world: 'vacation', revision: reads, choices: JSON.stringify(reads === 1 ? choices : []) }] };
  } }) };
  const worker = instance({ database: env => env.DB, loadApp: () => assert.fail('quick choices loaded the app') });
  const path = '/api/vii/quick-choices';
  const initial = await worker.fetch(request(path), { DB }, ctx);
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get('Cache-Control'), 'no-store');
  assert.match(initial.headers.get('Server-Timing'), /^vii-quick-choice;dur=\d+$/);
  assert.deepEqual((await initial.json()).worlds.vacation, choices.filter(choice => choice.state === 'active'));
  const updated = await worker.fetch(request(path), { DB }, ctx);
  assert.deepEqual((await updated.json()).worlds.vacation, []);
  const unavailable = await worker.fetch(request(path), {}, ctx);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: 'quick_choices_unavailable' });
});

test('the destination document seed is scoped, expires, escapes script delimiters, and times out safely', async () => {
  assert(hasQuickChoicesDocumentSeed('/'));
  assert(hasQuickChoicesDocumentSeed('/en/business'));
  assert(!hasQuickChoicesDocumentSeed('/admin/quick-choices'));
  assert(!hasQuickChoicesDocumentSeed('/booking'));
  const published = defaultQuickChoices();
  const label = '</script><span>Plain destination</span>';
  published[0].label = label;
  published[1].state = 'paused';
  const db = { prepare: () => ({ all: async () => ({
    success: true, results: [{ world: 'vacation', revision: 1, choices: JSON.stringify(published) }],
  }) }) };
  const worker = instance({ loadApp: () => assert.fail('the document seed loaded the app') });
  const started = Date.now();
  const seed = await worker.quickChoicesDocumentSeed(db);
  assert(!seed.includes('<'));
  const data = JSON.parse(seed);
  assert(data.expiresAt >= started + 29_000 && data.expiresAt <= Date.now() + 30_000);
  assert.equal(data.worlds.vacation[0].label, label);
  assert(!data.worlds.vacation.some(choice => choice.state === 'paused'));
  const unavailable = { prepare: () => ({ all: () => new Promise(() => {}) }) };
  assert.equal(await worker.quickChoicesDocumentSeed(unavailable), null);
});

test('actual Worker serves public quality verification keys even when generic app routing misses dot directories',async()=>{
  const oldSecret=process.env.VII_AUTH_SECRET;
  process.env.VII_AUTH_SECRET='synthetic-worker-routing-regression-only';
  let routerCalls=0,cacheCalls=0;
  const worker=instance({loadApp:async()=>{routerCalls++;return {default:{fetch:async()=>new Response('not found',{status:404})}};},onCacheRead:()=>cacheCalls++});
  const path='/.well-known/vii-quality-jwks.json';
  try {
    const response=await worker.fetch(request(path),{},ctx);
    assert.equal(response.status,200);
    assert.match(response.headers.get('Content-Type'),/application\/json/);
    const {keys}=await response.json();assert.equal(keys.length,1);
    assert.equal(keys[0].kty,'OKP');assert.equal(keys[0].crv,'Ed25519');assert.equal(typeof keys[0].x,'string');assert.equal(keys[0].d,undefined);
    const head=await worker.fetch(new Request('https://vii.spaplus.co'+path,{method:'HEAD'}),{},ctx);
    assert.equal(head.status,200);assert.equal(await head.text(),'');
    const write=await worker.fetch(new Request('https://vii.spaplus.co'+path,{method:'POST'}),{},ctx);
    assert.equal(write.status,405);assert.equal(write.headers.get('Allow'),'GET, HEAD');
    assert.equal(routerCalls,0);assert.equal(cacheCalls,0);
  } finally {if(oldSecret===undefined)delete process.env.VII_AUTH_SECRET;else process.env.VII_AUTH_SECRET=oldSecret;}
});

test('actual worker cache HIT never initializes application or scheduler modules',async()=>{
  let imports=0;
  const worker=instance({loadApp:()=>{imports++;assert.fail('HIT initialized app');},loadLegacy:()=>assert.fail('canonical HIT initialized redirect inventory'),read:async()=>new Response('accepted cached document',{headers:{'Content-Type':'text/html'}})});
  const response=await worker.fetch(request('/search'),{},ctx);
  assert.equal(await response.text(),'accepted cached document');
  assert.equal(imports,0);
  assert.match(response.headers.get('Server-Timing'),/^vii-cache;dur=\d+, vii-worker-policy;dur=\d+, vii-worker-entry;dur=\d+$/);
});

test('actual HTML cache MISS exposes lookup and total entry timing', async () => {
  const worker = instance({
    read: async () => { await new Promise(resolve => setTimeout(resolve, 35)); return null; },
    loadApp: async () => ({ default: { fetch: async () => new Response('<html><head><link rel="canonical" href="/search"></head><body><h1>נופש</h1></body></html>', { headers: { 'Content-Type': 'text/html' } }) } }),
  });
  const response = await worker.fetch(request('/search'), {}, ctx);
  const timing = response.headers.get('Server-Timing') || '';
  const lookup = Number(timing.match(/vii-cache-lookup;dur=(\d+)/)?.[1]);
  const entry = Number(timing.match(/vii-worker-entry;dur=(\d+)/)?.[1]);
  assert.ok(lookup >= 30, timing);
  assert.ok(entry >= lookup, timing);
  assert.match(timing, /vii-worker-policy;dur=\d+/);
  assert.match(await response.text(), /<h1>נופש<\/h1>/);
});

test('native HTML transform timing preserves streaming body for public and primary origins', async () => {
  for (const origin of ['https://vii.spaplus.co', 'https://www.vii.co.il']) {
    let transforms=0,release;
    const ready=new Promise(resolve=>{release=resolve;});
    class IdentityRewriter {on(){return this;}transform(response){transforms++;return response;}}
    const worker=instance({htmlRewriter:IdentityRewriter,read:async()=>null,loadApp:async()=>({default:{fetch:async()=>new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('<html><body>shell'));ready.then(()=>{controller.enqueue(new TextEncoder().encode('results</body></html>'));controller.close();});}}),{headers:{'Content-Type':'text/html'}})}})});
    let timer;
    try {
      const response=await Promise.race([worker.fetch(new Request(origin+'/search',{headers:{Accept:'text/html'}}),{},ctx),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timing buffered unresolved HTML body')),1000);})]);
      assert.equal(transforms,1);
      assert.equal(response.headers.get('X-VII-Html-Transform'),'native-stream');
      assert.match(response.headers.get('Server-Timing'),/vii-cache-lookup;dur=\d+, vii-worker-entry;dur=\d+/);
      release();assert.match(await response.text(),/shellresults/);
    } finally {clearTimeout(timer);release();}
  }
});

test('actual worker concurrent MISS shares one module load and preserves locale and Flight request context',async()=>{
  let imports=0; const seen=[];
  const worker=instance({loadApp:async()=>{imports++;return {default:{fetch:async req=>{
    seen.push({pathname:new URL(req.url).pathname,locale:req.headers.get('x-vii-locale'),document:req.headers.get('x-vii-pathname')});
    return new Response('{}',{headers:{'Content-Type':'application/json'}});
  }}};}});
  const responses=await Promise.all([worker.fetch(request('/search'),{},ctx),worker.fetch(request('/en/search.rsc'),{},ctx)]);
  for(const response of responses)assert.match(response.headers.get('Server-Timing'),/vii-app-load;dur=\d+, vii-app-render;dur=\d+, vii-worker-policy;dur=\d+, vii-cache-lookup;dur=\d+, vii-worker-entry;dur=\d+/);
  for(const response of responses)assert.equal(response.headers.get('X-VII-App-Build'),'local','uncached app responses retain their own generation identity');
  assert.equal(imports,1);
  assert.deepEqual(Object.fromEntries(seen.map(({pathname,...context})=>[pathname,context])),{'/search':{locale:'he',document:'/search'},'/en/search.rsc':{locale:'en',document:'/en/search'}});
});

test('actual worker failed module load is not retried internally or cached forever',async()=>{
  let imports=0;
  const worker=instance({loadApp:async()=>{imports++;if(imports===1)throw new Error('transient module load');return {default:{fetch:async()=>new Response('{}',{headers:{'Content-Type':'application/json'}})}};}});
  await assert.rejects(worker.fetch(request('/search'),{},ctx),/transient module load/);
  assert.equal(imports,1);
  const response=await worker.fetch(request('/search'),{},ctx);
  assert.equal(response.status,200);assert.equal(imports,2);
});

test('actual private-cookie request bypasses all public cache lookup before rendering',async()=>{
  let reads=0,imports=0;
  const worker=instance({onCacheRead:()=>reads++,loadApp:async()=>{imports++;return {default:{fetch:async()=>new Response('{}',{headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}})}};}});
  const req=new Request('https://vii.spaplus.co/search',{headers:{Accept:'text/html',Cookie:'vii_admin_session=private'}});
  const response=await worker.fetch(req,{},ctx);
  assert.equal(reads,0);assert.equal(imports,1);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});
test('public media streams safe public R2 identities without application startup and preserves HEAD and failures',async()=>{
  const filename=galleryManifest.files[0],requested=[];
  const worker=instance({loadApp:()=>assert.fail('photo initialized whole app')});
  const uploads={get:async key=>{requested.push(key);return {body:new Blob(['same-image-bytes']).stream(),httpMetadata:{contentType:'image/jpeg'},httpEtag:'"same-etag"'};}};
  const url=`https://vii.spaplus.co/api/vii/media/${encodeURIComponent(filename)}`;
  const get=await worker.fetch(new Request(url),{UPLOADS:uploads},ctx);
  assert.equal(await get.text(),'same-image-bytes');assert.equal(get.headers.get('ETag'),'"same-etag"');
  assert.deepEqual(requested,[galleryManifest.objectPrefix+filename]);
  const head=await worker.fetch(new Request(url,{method:'HEAD'}),{UPLOADS:uploads},ctx);
  assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
  const accepted=await worker.fetch(new Request('https://vii.spaplus.co/api/vii/media/not-in-public-manifest.jpg'),{UPLOADS:uploads},ctx);
  assert.equal(accepted.status,200);assert.equal(await accepted.text(),'same-image-bytes');assert.equal(requested.length,3);
  const apex=await worker.fetch(new Request(url.replace('vii.spaplus.co','vii.co.il')),{UPLOADS:uploads},ctx);
  assert.equal(apex.status,301);assert.ok(apex.headers.get('Location').startsWith('https://www.vii.co.il/api/vii/media/'));assert.equal(requested.length,3);
  assert.equal((await worker.fetch(new Request(url),{UPLOADS:{get:async()=>null}},ctx)).status,404);
  assert.equal((await worker.fetch(new Request(url),{UPLOADS:{get:async()=>{throw Error('storage');}}},ctx)).status,503);
});


test('actual app Worker isolates hinted Flight from normal public caches and strips unqualified hints',async()=>{
 const observed=[];let reads=0;
 const worker=instance({onCacheRead:()=>reads++,loadApp:async()=>({default:{fetch:async req=>{
  observed.push(req.headers.get(PUBLIC_CATALOG_NAVIGATION_HEADER));
  return new Response('flight',{headers:{'Content-Type':'text/x-component','Cache-Control':'public, max-age=999'}});
 }}})});
 const normal={Accept:'text/x-component',RSC:'1'},hint={...normal,[PUBLIC_CATALOG_NAVIGATION_HEADER]:'search-v1'};
 const run=(path,headers)=>worker.fetch(new Request('https://vii.spaplus.co'+path,{headers}),{},ctx);
 const thin=await run('/vacations/kinneret.rsc?guests=2',hint);
 assert.equal(observed.at(-1),'search-v1');assert.equal(reads,0);
 assert.equal(thin.headers.get('Cache-Control'),'private, no-store');
 for(const [path,headers]of [
  ['/vacations/kinneret.rsc',normal],
  ['/vacations/kinneret.rsc',{...hint,'Next-Router-Prefetch':'1'}],
  ['/vacations/kinneret.rsc',{...hint,'X-Vinext-Rsc-Render-Mode':'refresh'}],
  ['/vacations/kinneret.rsc',{...hint,Cookie:'vii_admin_session=private'}],
  ['/vacations/kinneret.rsc',{...hint,Authorization:'Bearer fixture'}],
  ['/events/search/north.rsc',hint],
  ['/vacations/kinneret.rsc?unknown=1',hint],
 ]){await run(path,headers);assert.equal(observed.at(-1),null,path+JSON.stringify(headers));}
 assert.ok(reads>=2,'ordinary public cache lookup is retained');
});
