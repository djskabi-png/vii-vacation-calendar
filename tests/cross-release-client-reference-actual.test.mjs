import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const version = process.env.VII_FLIGHT_PREDECESSOR || 'v928';
const previousEntry = process.env.VII_FLIGHT_PREDECESSOR_ENTRY;
const referenceIds = (source) => new Set([...source.matchAll(/([a-f0-9]{12})"?:async\(\)=>\{/g)].map(([, id]) => id));
assert.ok(previousEntry || ['v822', 'v928'].includes(version), 'use an observed deployed entry or a known historical receipt');
const receipt = previousEntry ? {clientReferenceIds: [...referenceIds(readFileSync(pathToFileURL(previousEntry), 'utf8'))]}
  : JSON.parse(readFileSync(new URL(`./fixtures/${version}-client-reference-ids.json`, import.meta.url)));
const known = new Set(receipt.clientReferenceIds);
assert.ok(known.size > 40, 'previous deployment must supply its complete browser registry');
const workerPromise=import(new URL('../dist/server/index.js',import.meta.url).href);
test('the candidate browser registry can load the retained framework shims', async () => {
  const directory = new URL('../dist/client/assets/', import.meta.url);
  const manifest = await import(new URL('../dist/server/__vite_rsc_assets_manifest.js', import.meta.url).href);
  const entryName = (manifest.default?.bootstrapScriptContent || manifest.bootstrapScriptContent || '').match(/\/assets\/(index-[\w-]+\.js)/)?.[1];
  assert.ok(entryName, 'find the active browser entry even when predecessor assets are retained');
  const references = referenceIds(readFileSync(new URL(entryName, directory), 'utf8'));
  assert.ok(references.size > 40);
  for (const id of Object.keys(receipt.retainedShimExports ?? {})) {
    assert.ok(references.has(id), `candidate browser is missing the retained shim ${id}`);
  }
});
for(const [path,world] of [['/','all'],['/spas','spa'],['/hourly','hourly'],['/events','events'],['/vacations/kinneret?guests=2','vacations'],['/events/place/event-779','events'],['/business?id=vacation-164','all']]){
 test(`predecessor client understands actual next-release Flight for ${path}`,async()=>{
  const url=new URL(path,'https://vii.spaplus.co');url.pathname+='.rsc';url.searchParams.set('_rsc','KsQaSH2L7Z4e6Q5N');
  const {default:worker}=await workerPromise;
  const r=await worker.fetch(new Request(url,{headers:{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/'}}),{ASSETS:{fetch:async()=>new Response('Not found',{status:404})}},{waitUntil(p){p.catch(()=>{});},passThroughOnException(){}});
  assert.equal(r.status,200);const flight=await r.text();
  const imports = [...flight.matchAll(/^[0-9a-f]+:I(\[[^\r\n]+\])$/gm)].map(([, json]) => JSON.parse(json));
  const refs = [...new Set(imports.map(([id]) => id))];
  assert.ok(refs.length>5,'exercise real serialized client references');
  assert.deepEqual(refs.filter(id => !known.has(id)), [], `${previousEntry ? 'deployed predecessor' : version} browser cannot resolve new client modules without a reload: ${path}`);
  for (const [id, , name] of imports) {
    const exports = receipt.retainedShimExports?.[id];
    if (exports) assert.ok(exports.includes(name), `${version} is missing ${name} for ${id}`);
  }
  assert.ok(flight.includes(`/assets/vii-public-${world}-`),'destination stylesheet is carried as a native server resource');
 });
}
