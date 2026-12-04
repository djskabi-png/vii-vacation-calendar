import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {warmColocatedPublicDocuments} from '../src/index.ts';
import {globalPublicVariant,readGlobalPublicCache,writeGlobalPublicCache} from '../src/global-public-cache.ts';

function bucket(){const data=new Map();return {data,reads:0,writes:0,async get(key){this.reads++;const value=data.get(key);return value?{size:value.byteLength,body:new Response(value.slice()).body}:null;},async put(key,value){this.writes++;data.set(key,value.slice());}};}
function fixture(){
 const priorFetch=globalThis.fetch,priorCaches=globalThis.caches,store=bucket(),tasks=[];let calls=0,build='global-build';
 const env={EXPECTED_BUILD:build,PUBLIC_CACHE:store},ctx={waitUntil(p){tasks.push(p);}};
 globalThis.fetch=async request=>{calls++;const path=new URL(request.url).pathname;return new Response(path.startsWith('/api/')?JSON.stringify({path,entries:[{supplierId:1}]}):`public ${path}`,{headers:{'Content-Type':path.startsWith('/api/')?'application/json':request.url.includes('.rsc')?'text/x-component':'text/html','X-VII-Cache-Build':build,'X-VII-Cache-Until':String(Date.now()+180_000),'Content-Security-Policy':"default-src 'self'"}});};
 const region=()=>{const map=new Map();globalThis.caches={default:{async match(key){return map.get(key.url)?.clone();},async put(key,value){map.set(key.url,value.clone());}}};};region();
 return {store,env,ctx,region,get calls(){return calls;},build(value){build=value;env.EXPECTED_BUILD=value;},async drain(){while(tasks.length)await Promise.allSettled(tasks.splice(0));},restore(){globalThis.fetch=priorFetch;globalThis.caches=priorCaches;}};
}
const request=(path='/',headers={Accept:'text/html'})=>new Request('https://vii.spaplus.co'+path,{headers});

test('explicit two-guest region survives a regional cache miss without sharing other party intent',async()=>{
 const f=fixture();try{
  const path='/vacations/kinneret?guests=2';
  const first=await worker.fetch(request(path),f.env,f.ctx);await first.text();await f.drain();f.region();
  const hit=await worker.fetch(request(path),f.env,f.ctx);await hit.text();await f.drain();
  assert.equal(hit.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');assert.equal(f.calls,1);
  for(const query of ['guests=3','guests=2&guests=2','guests=2&children=1','guests=2&rooms=2','guests=2&from=2026-11-26','guests=02','guests=2&unknown=1'])assert.equal(globalPublicVariant(request('/vacations/kinneret?'+query),'global-build'),false,query);
  assert.equal(globalPublicVariant(request('/events?guests=2'),'global-build'),false);
  const other=await worker.fetch(request('/vacations/kinneret'),f.env,f.ctx);await other.text();await f.drain();assert.equal(f.calls,2,'canonical and explicit party retain separate keys');
 }finally{f.restore();}
});

test('period pages reuse global R2 across regions but never across cutoff or midnight', async t => {
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-07T11:59:59.500Z')});
 for(const [before,after] of [['2026-11-07T11:59:59.500Z','2026-11-07T12:00:00Z'],['2026-11-07T21:59:59.500Z','2026-11-07T22:00:00Z']]) {
  for(const path of ['/last-minute','/weekend/friday-to-sunday']) for(const rsc of [false,true]) {
   t.mock.timers.setTime(Date.parse(before));const f=fixture();
   const req=()=>request(path+(rsc?'.rsc?_rsc=KsQaSH2L7Z4e6Q5N':''),rsc?{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/'}:{Accept:'text/html'});
   try {
    const first=await worker.fetch(req(),f.env,f.ctx);await first.arrayBuffer();await f.drain();
    assert.equal(first.headers.get('X-VII-Cache-Until'),String(Date.parse(after)));
    assert.equal(f.store.writes,1);const oldKey=[...f.store.data.keys()][0];
    f.region();const cross=await worker.fetch(req(),f.env,f.ctx);await cross.arrayBuffer();await f.drain();
    assert.equal(cross.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');assert.equal(f.calls,1);
    t.mock.timers.setTime(Date.parse(after));f.region();
    const next=await worker.fetch(req(),f.env,f.ctx);await next.arrayBuffer();await f.drain();
    assert.equal(next.headers.get('X-VII-Edge-Delivery'),'MISS');assert.equal(f.calls,2);
    assert.equal(f.store.writes,2);assert.notEqual([...f.store.data.keys()][1],oldKey);
   } finally { f.restore(); }
  }
 }
});

test('a fresh anonymous document is reused across empty regional caches with exact headers and build',async()=>{
 const f=fixture();try{
  const first=await worker.fetch(request(),f.env,f.ctx);assert.equal(first.headers.get('X-VII-Edge-Delivery'),'MISS');const body=await first.text();await f.drain();assert.equal(f.store.writes,1);
  f.region();const cross=await worker.fetch(request(),f.env,f.ctx);assert.equal(cross.headers.get('X-VII-Edge-Delivery'),'HIT');assert.equal(cross.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');assert.equal(await cross.text(),body);assert.equal(cross.headers.get('Content-Security-Policy'),"default-src 'self'");assert.equal(cross.headers.get('X-VII-Cache-Build'),'global-build');await f.drain();assert.equal(f.calls,1);
  const local=await worker.fetch(request(),f.env,f.ctx);assert.equal(local.headers.get('X-VII-Edge-Cache-Backend'),'available');assert.equal(f.calls,1);
 }finally{f.restore();}
});

test('the global tier serves exact browser RSC variants without collapsing router state or transactional variants',async()=>{
 const f=fixture();try{
  const nav=()=>request('/spas.rsc?_rsc=SUw32WOW_LzIbw0P',{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/spas'});
  await (await worker.fetch(nav(),f.env,f.ctx)).arrayBuffer();await f.drain();f.region();const hit=await worker.fetch(nav(),f.env,f.ctx);assert.equal(hit.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');assert.match(hit.headers.get('Content-Type'),/text\/x-component/);await hit.arrayBuffer();await f.drain();
  for(const [query,headers] of [['bad',{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/spas'}],['SUw32WOW_LzIbw0P',{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/spas','Next-Url':'/spas'}],['SUw32WOW_LzIbw0P',{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/spas','Next-Router-State-Tree':'state'}]]){const reads=f.store.reads,writes=f.store.writes;await (await worker.fetch(request(`/spas.rsc?_rsc=${query}`,headers),f.env,f.ctx)).arrayBuffer();await f.drain();assert.equal(f.store.reads,reads);assert.equal(f.store.writes,writes);}
  for(const [path,headers] of [['/spas.rsc?_rsc=state',{Accept:'text/x-component',RSC:'1','Next-Router-State-Tree':'other'}],['/search?from=2026-11-26',{Accept:'text/html'}],['/admin',{Accept:'text/html'}],['/api/catalog?world=vacations',{Accept:'application/json'}],['/unknown',{Accept:'text/html'}],['/events?guests=6',{Accept:'text/html'}]]){
   const reads=f.store.reads,writes=f.store.writes;await (await worker.fetch(request(path,headers),f.env,f.ctx)).arrayBuffer();await f.drain();assert.ok(f.store.reads>=reads,path);assert.ok(f.store.writes>=writes,path);
  }
 }finally{f.restore();}
});

test('expired or different-build objects cannot become fresh through promotion',async()=>{
 const f=fixture(),oldNow=Date.now;let clock=oldNow();Date.now=()=>clock;
 try{await (await worker.fetch(request(),f.env,f.ctx)).arrayBuffer();await f.drain();clock+=181_000;f.region();const expired=await worker.fetch(request(),f.env,f.ctx);assert.equal(expired.headers.get('X-VII-Edge-Delivery'),'MISS');await expired.arrayBuffer();await f.drain();assert.equal(f.calls,2);
  f.build('next-build');f.region();const next=await worker.fetch(request(),f.env,f.ctx);assert.equal(next.headers.get('X-VII-Edge-Delivery'),'MISS');assert.equal(next.headers.get('X-VII-Cache-Build'),'next-build');await next.arrayBuffer();await f.drain();assert.equal(f.calls,3);
 }finally{Date.now=oldNow;f.restore();}
});

test('an expired exact-build document is used only as a stale-if-error recovery and avoids a retry storm',async()=>{
 const f=fixture(),oldNow=Date.now;let clock=oldNow();Date.now=()=>clock;
 try{
  const first=await worker.fetch(request('/events'),f.env,f.ctx);await first.arrayBuffer();await f.drain();
  clock+=181_000;f.region();
  globalThis.fetch=async()=>{throw new TypeError('origin overloaded')};
  const recovered=await worker.fetch(request('/events'),f.env,f.ctx);
  assert.equal(recovered.status,200);assert.equal(recovered.headers.get('X-VII-Edge-Delivery'),'STALE');
  assert.equal(recovered.headers.get('X-VII-Edge-Cache-Backend'),'global-r2-stale');
  assert.equal(recovered.headers.get('X-VII-Edge-Origin-Attempts'),'1');
  assert.equal(recovered.headers.get('X-VII-Edge-Recovery'),'stale_if_origin_transport');
  assert.match(recovered.headers.get('Warning'),/^110/);assert.match(await recovered.text(),/public \/events/);
 }finally{Date.now=oldNow;f.restore();}
});

test('an exact public catalog snapshot survives origin overload without sharing malformed or private variants',async()=>{
 const f=fixture(),oldNow=Date.now;let clock=oldNow();Date.now=()=>clock;
 try{
  const catalog=request('/api/catalog?world=events&view=search',{Accept:'application/json'});
  const first=await worker.fetch(catalog,f.env,f.ctx);assert.equal(first.status,200);await first.arrayBuffer();await f.drain();
  clock+=181_000;f.region();globalThis.fetch=async()=>{throw new TypeError('origin overloaded')};
  const recovered=await worker.fetch(catalog,f.env,f.ctx);assert.equal(recovered.status,200);assert.equal(recovered.headers.get('X-VII-Edge-Delivery'),'STALE');assert.equal(recovered.headers.get('X-VII-Edge-Origin-Attempts'),'1');assert.deepEqual((await recovered.json()).entries,[{supplierId:1}]);
  const reads=f.store.reads;
  await (await worker.fetch(request('/api/catalog?world=events&view=search&view=search',{Accept:'application/json'}),f.env,f.ctx)).arrayBuffer();
  assert.equal(f.store.reads,reads,'duplicate query never consults shared storage');
 }finally{Date.now=oldNow;f.restore();}
});

test('private requests, suspended builds and unknown cookies never read or persist shared storage',async()=>{
 const f=fixture();try{
  for(const headers of [{Accept:'text/html',Authorization:'private'},{Accept:'text/html',Cookie:'unknown_private_session=x'},{Accept:'text/html','Next-Action':'mutation'}]){await(await worker.fetch(request('/',headers),f.env,f.ctx)).arrayBuffer();await f.drain();}
  assert.equal(f.store.reads,0);assert.equal(f.store.writes,0);assert.equal(globalPublicVariant(request(),'pending-next'),false);
 }finally{f.restore();}
});

test('global storage failures, malformed and oversized envelopes fall through without retries',async()=>{
 const key=request('/__vii-edge/key'),build='test',headers=new Headers({'Content-Type':'text/html','X-VII-Cache-Build':build,'X-VII-Cache-Until':String(Date.now()+10000),'Cache-Control':'public,max-age=10'});
 const store=bucket();await writeGlobalPublicCache(store,key,build,new Uint8Array([1,2]),headers);assert.equal(store.writes,1);assert.equal((await readGlobalPublicCache(store,key,build)).status,200);
 for(const value of [new Uint8Array([0,0,0,1,123]),new Uint8Array(2*1024*1024+16389)]){for(const k of store.data.keys())store.data.set(k,value);assert.equal(await readGlobalPublicCache(store,key,build),undefined);}
 let reads=0;assert.equal(await readGlobalPublicCache({async get(){reads++;throw Error('storage');}},key,build),undefined);assert.equal(reads,1);
 const hanging={get:()=>new Promise(()=>{})};const start=Date.now();assert.equal(await readGlobalPublicCache(hanging,key,build),undefined);assert.ok(Date.now()-start<1000);
});

test('global writes reject private policy, empty bodies and extended freshness rather than extending discovery authority',async()=>{
 const store=bucket(),key=request('/__vii-edge/key'),build='test';
 const base={'Content-Type':'text/html','X-VII-Cache-Build':build,'X-VII-Cache-Until':String(Date.now()+10000),'Cache-Control':'public,max-age=10'};
 for(const policy of ['private,max-age=10','no-store','no-cache']) await writeGlobalPublicCache(store,key,build,new Uint8Array([1]),new Headers({...base,'Cache-Control':policy}));
 await writeGlobalPublicCache(store,key,build,new Uint8Array(),new Headers(base));
 await writeGlobalPublicCache(store,key,build,new Uint8Array([1]),new Headers({...base,'X-VII-Cache-Until':String(Date.now()+901_000)}));
 assert.equal(store.writes,0);
});

test('canonical locations, locale, place identity and exact SPA package entry reuse global storage without admitting arbitrary query state',async()=>{
 const f=fixture();try{
  for(const path of ['/vacations/north','/en/events/search/center','/discover/place/hourly-1902','/business?id=vacation-164','/discover/place/spa-25?date=2026-11-13&package=4193']){
   const first=await worker.fetch(request(path),f.env,f.ctx);const body=await first.text();await f.drain();f.region();
   const next=await worker.fetch(request(path),f.env,f.ctx);assert.equal(next.headers.get('X-VII-Edge-Cache-Backend'),'global-r2',path);assert.equal(await next.text(),body);await f.drain();
  }
  for(const path of ['/business?id=vacation-164&from=2026-11-06','/business?id=vacation-164&id=vacation-999','/business?id=private-account','/en/admin','/events?sort=price','/discover/place/spa-25?date=2026-11-13','/discover/place/spa-25?date=13-11-2026&package=4193','/discover/place/spa-25?date=2026-11-13&package=4193&booking=4193'])assert.equal(globalPublicVariant(request(path),'test'),false,path);
 }finally{f.restore();}
});

test('detail authority can retain up to fifteen minutes in the global tier without extending the origin window',async()=>{
 const store=bucket(),key=request('/__vii-edge/detail'),build='test',original=Date.now()+800_000;
 const headers=new Headers({'Content-Type':'text/html','X-VII-Cache-Build':build,'X-VII-Cache-Until':String(original),'Cache-Control':'public,max-age=800'});
 await writeGlobalPublicCache(store,key,build,new Uint8Array([1]),headers);
 const read=await readGlobalPublicCache(store,key,build);assert.ok(read);assert.ok(Number(read.headers.get('X-VII-Cache-Until'))<=Date.now()+900_000);assert.equal(headers.get('X-VII-Cache-Until'),String(original));
});

test('co-located public search shares a quick filter across regions and skips a duplicate storage lookup only on its own miss',async()=>{
 const f=fixture();const upstream=globalThis.fetch;const reads=[];
 try{
  f.env.VII_ORIGIN_MODE='owned';
  f.env.OWNED_APP={fetch:(request,checked)=>{reads.push({path:new URL(request.url).search,checked});return upstream(request);}};
  for(const path of ['/search','/search?pool=1']){
   f.region();
   const cold=await worker.fetch(request(path),f.env,f.ctx);assert.equal(cold.headers.get('X-VII-Edge-Delivery'),'MISS');
   await cold.text();await f.drain();f.region();
   const warm=await worker.fetch(request(path),f.env,f.ctx);
   assert.equal(warm.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');
   await warm.text();await f.drain();
  }
  assert.equal(f.store.writes,2);
  assert.deepEqual(reads,[{path:'',checked:true},{path:'?pool=1',checked:true}]);
  for(const query of ['pool=0','pool=1&spa=1','pool=1&pool=1','pool=1&from=2026-11-28','guests=2']){
   assert.equal(globalPublicVariant(request('/search?'+query),'global-build'),false,query);
  }
  const dated=await worker.fetch(request('/search?pool=1&from=2026-11-28'),f.env,f.ctx);
  await dated.text();await f.drain();assert.equal(reads.at(-1).checked,undefined);
 }finally{f.restore();}
});
test('only ordinary co-located regional search navigation can reuse the edge persistent read', async()=>{
 const f=fixture(); const upstream=globalThis.fetch; const seen=[];
 const href='/vacations/center.rsc?_rsc=hEdSYtBncL1HUmIT';
 const headers={Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/search'};
 try{
  f.env.VII_ORIGIN_MODE='owned';
  f.env.OWNED_APP={fetch:(request,checked)=>{seen.push(checked);return upstream(request);}};
  const cold=await worker.fetch(request(href,headers),f.env,f.ctx);
  assert.equal(cold.headers.get('X-VII-Edge-Delivery'),'MISS');await cold.text();await f.drain();
  f.region();
  const warm=await worker.fetch(request(href,headers),f.env,f.ctx);
  assert.equal(warm.headers.get('X-VII-Edge-Cache-Backend'),'global-r2');await warm.text();await f.drain();
  const thin=await worker.fetch(request(href+'&guests=3',{...headers,'X-VII-Catalog-Navigation':'search-v1'}),f.env,f.ctx);
  assert.equal(thin.headers.get('X-VII-Edge-Cache-Skip'),'client_catalog_navigation');await thin.text();await f.drain();
  assert.deepEqual(seen,[true,undefined]);
 }finally{f.restore();}
});

test('the colocated scheduled fill makes a cold-region visitor hit the global cache without rendering', async () => {
  const f = fixture();
  try {
    f.env.VII_ORIGIN_MODE = 'owned';
    f.env.COLOCATED_APP = true;
    f.env.OWNED_APP = { fetch: request => globalThis.fetch(request) };
    const report = await warmColocatedPublicDocuments(f.env, f.ctx, 0);
    assert.equal(report.completed, 1);
    assert.equal(report.misses, 1);
    assert.equal(f.calls, 1);
    assert.equal(f.store.writes, 1);
    f.region();
    const coldRegion = await worker.fetch(request(), f.env, f.ctx);
    assert.equal(coldRegion.headers.get('X-VII-Edge-Cache-Backend'), 'global-r2');
    assert.equal(await coldRegion.text(), 'public /');
    assert.equal(f.calls, 1, 'cold visitor must not wait for another render');
    await f.drain();
  } finally { f.restore(); }
});

test('the scheduled SPA Flight is reused across regions without sharing dated, private or different router variants', async () => {
  const f = fixture();
  const path = '/spas.rsc?_rsc=KsQaSH2L7Z4e6Q5N';
  const headers = { Accept: 'text/x-component', RSC: '1', 'X-Vinext-Interception-Context': '/' };
  try {
    f.env.VII_ORIGIN_MODE = 'owned';
    f.env.COLOCATED_APP = true;
    f.env.OWNED_APP = { fetch: incoming => globalThis.fetch(incoming) };
    const warmed = await warmColocatedPublicDocuments(f.env, f.ctx, 5 * 120_000);
    assert.equal(warmed.completed, 1);
    assert.equal(f.calls, 1);
    f.region();
    const cross = await worker.fetch(request(path, headers), f.env, f.ctx);
    assert.equal(cross.headers.get('X-VII-Edge-Cache-Backend'), 'global-r2');
    assert.equal(await cross.text(), 'public /spas.rsc');
    assert.equal(f.calls, 1);
    for (const req of [request(path + '&date=2026-12-06', headers), request(path, {...headers, 'Next-Url': '/spas'}), request(path, {...headers, Cookie:'private_preview=opaque'})]) {
      const reads=f.store.reads,writes=f.store.writes;
      await (await worker.fetch(req, f.env, f.ctx)).arrayBuffer(); await f.drain();
      assert.equal(f.store.reads,reads);assert.equal(f.store.writes,writes);
    }
  } finally { f.restore(); }
});

test('colocated scheduled warming stops after one origin failure without a retry', async () => {
  const f = fixture();
  try {
    let calls = 0;
    f.env.VII_ORIGIN_MODE = 'owned';
    f.env.COLOCATED_APP = true;
    f.env.OWNED_APP = { fetch: async () => {
      calls++;
      return new Response('origin unavailable', { status: 503 });
    }};
    const report = await warmColocatedPublicDocuments(f.env, f.ctx, 0);
    assert.equal(report.failed, 1);
    assert.equal(report.attempted, 1);
    assert.equal(calls, 1);
    assert.equal(f.store.writes, 0);
  } finally { f.restore(); }
});
