import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runSupplierCatalogSync, compareSupplierCatalogEntries } from "../app/lib/supplier-catalog-sync.ts";
import { activateReadySupplierCatalogs, beginSupplierCatalogRun, finishSupplierCatalogRun, readSupplierCatalog, readSupplierCatalogDashboard, readSupplierCatalogRunDiagnostics } from "../app/lib/supplier-catalog-store.ts";
import { SupplierCatalogRedirectError } from "../app/lib/supplier-catalog-diagnostics.ts";
import { catalogResponse } from "../app/api/catalog/route.ts";
import { createSpaPlusCatalogClient } from "../app/lib/spaplus-catalog-client.ts";
import spaCatalog from "../app/data/spaplus-catalog.json" with { type: "json" };
import { validateSpaEditorialCandidate } from "../app/lib/spa-editorial-policy.ts";
import { localSupplierMediaUrl } from "../app/lib/supplier-media-identity.ts";
import {proveSupplierDetail,proveSupplierMediaDetail} from '../app/lib/supplier-detail-contract.ts';
import {syncSupplierCatalogWorld} from '../app/lib/supplier-catalog-runtime.ts';
import { runCatalogPullWithRetryPlan, runSupplierCatalogScheduleTick } from "../app/lib/supplier-catalog-retry-runner.ts";

const bundledSpaIds = spaCatalog.sites.map(site => site.id).sort((a, b) => a - b);

test("manual vacation and scheduled event preparation keep the old pointer until atomic activation", async () => {
  const db = await database();
  const before = [{ supplierId: 21, summary: { name: "Before" }, detail: { rooms: [{ id: 4 }] } }];
  const updated = [{ ...before[0], summary: { name: "After" } }];
  const later = new Date(at().getTime() + 60_000);
  const due = new Date(later.getTime() + 60_000);
  try {
    for (const [world, source] of [["vacations", "manual"], ["events", "scheduled"]]) {
      const run = (id, entries, time, deferActivation) => runSupplierCatalogSync(db, {
        id, world, source, baseline: before, now: () => time, deferActivation, reuseUnchangedDetails: true,
        fetchCandidate: async previous => ({ entries: entries.map(entry => ({ ...entry, detail: previous[0].detail })),
          fetchedAt: time.toISOString() }),
      });
      assert.equal((await run(`${world}-old`, before, at(), false)).status, "accepted");
      assert.equal((await run(`${world}-next`, updated, later, true)).status, "ready");
      assert.deepEqual((await readSupplierCatalog(db, world)).entries, before);
      assert.equal((await beginSupplierCatalogRun(db, { id: `${world}-overlap`, world, source: "manual-place",
        startedAt: due.toISOString(), lockUntil: new Date(due.getTime() + 60_000).toISOString() })), false);
      if (world === "events") {
        await db.prepare("UPDATE supplier_catalog_entries SET supplier_id = 22 WHERE run_id = 'events-next'").run();
      }
    }
    const results = await activateReadySupplierCatalogs(db, due);
    assert.deepEqual(Object.fromEntries(results.map(row => [row.world, row.status])), { vacations: "accepted", events: "failed" });
    assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, updated);
    assert.deepEqual((await readSupplierCatalog(db, "events")).entries, before);
    assert.deepEqual(await activateReadySupplierCatalogs(db, due), []);
  } finally { db.close(); }
});

test("a large gallery continues on the original manual or scheduled run and publishes only after R2 verification", async () => {
  const db = await database();
  const before = [{ supplierId: 21, summary: { name: "Before" }, detail: null }];
  const jpg = new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1]);
  const objects = new Map();
  let nextEtag = 0;
  const reads = [];
  const bucket = {
    async head(key) { return objects.get(key) || null; },
    async get(key) { return objects.get(key) || null; },
    async put(key, value, options) {
      const old = objects.get(key);
      if (options.onlyIf.etagMatches && options.onlyIf.etagMatches !== old?.etag) return null;
      if (options.onlyIf.etagDoesNotMatch === "*" && old) return null;
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
      const entry = { size: bytes.length, etag: String(++nextEtag), httpMetadata: options.httpMetadata,
        text: async () => new TextDecoder().decode(bytes), get body() { return new Response(bytes).body; } };
      objects.set(key, entry);
      return entry;
    },
  };
  const mediaArchive = { bucket, fetchImpl: async url => {
    reads.push(url);
    return new Response(jpg, { headers: { "content-type": "image/jpeg" } });
  } };
  try {
    await runSupplierCatalogSync(db, { id: "old-vacation-media", world: "vacations", source: "fixture",
      baseline: before, now: at, fetchCandidate: async () => ({ entries: before, fetchedAt: at().toISOString() }) });
    for (const [index, source] of ["manual", "scheduled"].entries()) {
      const start = new Date(at().getTime() + (index + 1) * 30 * 60_000);
      const id = `vacations-${source}-large-gallery`;
      const files = Array.from({ length: 26 }, (_, position) => `photo-${source}-${position}.jpg`);
      const names = files.map(name => `/api/vii/media/${name}`);
      const candidate = [{ ...before[0], summary: { name: source, images: names } }];
      let pulls = 0;
      const sync = async (world, origin, runId) => {
        assert.equal(world, "vacations");
        assert.equal(origin, source);
        assert.equal(runId, id);
        return runSupplierCatalogSync(db, { id, world, source, baseline: before, now: () => start, deferActivation: true,
          fetchCandidate: async () => { pulls++; return { entries: candidate, fetchedAt: start.toISOString() }; },
          validateCandidate: async () => files });
      };
      const staged = await runCatalogPullWithRetryPlan(db, { world: "vacations", source, runId: id, now: start, sync });
      assert.equal(staged.pendingGallery, true);
      const old = (await readSupplierCatalog(db, "vacations")).activeRunId;
      assert.notEqual(old, id);
      const first = await activateReadySupplierCatalogs(db, start, "vacations");
      assert.deepEqual(first, [{ id, world: "vacations", status: "archiving" }]);
      const runTick = minutes => runSupplierCatalogScheduleTick(db, {
        now: new Date(start.getTime() + minutes * 60_000), mediaArchive,
        sync: async (_world, _source, attemptId) => ({ id: attemptId, status: "skipped" }),
      });
      assert.equal((await runTick(2)).activations[0].status, "archiving");
      assert.equal(reads.length, 26 * index + 24);
      assert.equal((await readSupplierCatalog(db, "vacations")).activeRunId, old);
      assert.deepEqual((await runTick(4)).activations, [{ id, world: "vacations", status: "accepted" }]);
      assert.equal((await readSupplierCatalog(db, "vacations")).activeRunId, id);
      assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, candidate);
      assert.equal(reads.length, 26 * (index + 1));
      assert.equal(pulls, 1);
      assert.equal(await db.prepare("SELECT id FROM supplier_catalog_retry_jobs WHERE root_run_id = ? AND started_at IS NOT NULL").bind(id).first(), null);
    }
  } finally { db.close(); }
});

test("a 548-place scheduled generation stays within small writes and is published atomically", async () => {
  const db = await database();
  const entries = Array.from({ length: 548 }, (_, index) => ({
    supplierId: index + 1,
    summary: { name: `Place ${index + 1}` },
    detail: { description: "א".repeat(8_000), rooms: [{ id: index + 1 }] },
  }));
  const batch = db.batch.bind(db);
  let writes = 0;
  db.batch = async statements => {
    if (statements.length <= 8) writes += 1;
    // Bound both generation writes and the lightweight final transaction.
    assert.ok(statements.length <= 9, `oversized D1 batch: ${statements.length}`);
    return batch(statements);
  };
  try {
    const result = await runSupplierCatalogSync(db, { id: "bounded-scheduled-vacations", world: "vacations",
      source: "scheduled", baseline: entries, now: at,
      fetchCandidate: async previous => ({ fetchedAt: at().toISOString(), entries: previous }) });
    assert.equal(result.status, "accepted");
    assert.equal(writes, 69);
    assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, entries);
  } finally { db.close(); }
});

test("the scheduled vacation update reuses pinned details in five bounded D1 writes", async () => {
  const db = await database();
  const baseline = Array.from({ length: 549 }, (_, index) => ({
    supplierId: index + 1,
    summary: { name: `Place ${index + 1}` },
    detail: { description: "א".repeat(8_000), rooms: [{ id: index + 1 }] },
  }));
  const world = "vacations";
  const start = new Date(at().getTime() + 60_000);
  const run = (id, time, fetchCandidate, deferActivation) => runSupplierCatalogSync(db, {
    id, world, source: "scheduled", baseline, now: () => time, deferActivation,
    reuseUnchangedDetails: true,
    fetchCandidate: async previous => ({ entries: fetchCandidate(previous), fetchedAt: time.toISOString() }),
  });
  try {
    assert.equal((await run("pinned-vacations-old", at(), entries => entries, false)).status, "accepted");
    const batch = db.batch.bind(db);
    let stageBatches = 0;
    db.batch = async statements => {
      if (statements.some(statement => statement.sql.includes("INSERT INTO supplier_catalog_entries"))) stageBatches++;
      return batch(statements);
    };
    const modified = { summary: { name: "Updated" }, detail: { ...baseline[0].detail, description: "New detail" } };
    const result = await run("pinned-vacations-next", start, entries => entries.map((entry, index) =>
      index === 0 ? { ...entry, ...modified } : entry), true);
    assert.equal(result.status, "ready", JSON.stringify(result));
    assert.equal(stageBatches, 5);
    assert.equal((await readSupplierCatalog(db, world)).activeRunId, "pinned-vacations-old");
    assert.deepEqual(await activateReadySupplierCatalogs(db, start, world), [{ id: "pinned-vacations-next", world, status: "accepted" }]);
    const published = await readSupplierCatalog(db, world);
    assert.deepEqual(published.entries, baseline.map((entry, index) => index === 0 ? { ...entry, ...modified } : entry));
  } finally { db.close(); }
});

test('targeted runtime refresh fetches one detail and preserves every other accepted place even when list changes',async()=>{
 const db=await database(),previousToken=process.env.SERGEY_VII_API_TOKEN;process.env.SERGEY_VII_API_TOKEN='fixture-target';
 const baseline=[17,18].map(supplierId=>({supplierId,summary:{name:`Place ${supplierId}`},detail:{features:['Accessible'],images:['/gallery/old.jpg'],rooms:[{id:supplierId,features:['Bed'],images:['/gallery/old.jpg']}]}}));let bad=false;const reads=[];
 const fetchImpl=async url=>{const path=new URL(url).pathname;
  if(path.endsWith('/locations'))return Response.json({cities:[{id:1,title:'City',area:2}],areas:[{id:2,title:'Area'}]});
  if(path.endsWith('/types'))return Response.json({amenities:[],amenity_categories:[],roomTypes:[]});
  if(path.endsWith('/vacations'))return Response.json({places:[{siteID:17,siteName:'Place',active:true,location:{cityID:1},galleries:[],rooms:[{roomID:17}]},{siteID:18,active:false},{siteID:999,active:true,rooms:[]}]});
  const id=Number(path.split('/').at(-1));reads.push(id);return Response.json({id,active:true,name:'Place',api_version:1.1,created:at().toISOString(),location:{city:1},galleries:{1:{galleryID:1,title:'Main',pictures:['/gallery/current.jpg']}},rooms:[{roomID:bad?99:17,galleries:[]}]});
 };
 try{
  assert.equal((await runSupplierCatalogSync(db,{id:'target-baseline',world:'vacations',source:'test',baseline,now:at,fetchCandidate:async()=>({fetchedAt:at().toISOString(),entries:baseline})})).status,'accepted');
  await beginSupplierCatalogRun(db,{id:'full-overlap',world:'vacations',source:'scheduled',startedAt:at().toISOString(),lockUntil:new Date(at().getTime()+60000).toISOString()});
  const blocked=await syncSupplierCatalogWorld(db,'vacations','manual',{runId:'target-blocked',detailSupplierId:17,now:at,fetchImpl});
  assert.equal(blocked.status,'skipped');assert.deepEqual(reads,[]);
  await finishSupplierCatalogRun(db,{id:'full-overlap',world:'vacations',status:'failed',errorCode:'fixture_complete',finishedAt:at().toISOString()});
  const result=await syncSupplierCatalogWorld(db,'vacations','manual',{runId:'target-detail',detailSupplierId:17,now:at,fetchImpl});assert.equal(result.status,'accepted');assert.deepEqual(reads,[17]);assert.equal(result.placePath,'/business?id=vacation-17');
  const snapshot=await readSupplierCatalog(db,'vacations');assert.equal(snapshot.activeRunId,'target-baseline');assert.equal(snapshot.acceptedAt,at().toISOString());
  const accepted=snapshot.entries;assert.deepEqual(accepted.find(x=>x.supplierId===18),baseline[1]);assert.equal(accepted.length,2);assert.deepEqual(accepted[0].detail.features,['Accessible']);assert.deepEqual(accepted[0].detail.images,['/api/vii/media/current.jpg']);
  bad=true;const rejected=await syncSupplierCatalogWorld(db,'vacations','manual',{runId:'target-invalid',detailSupplierId:17,now:at,fetchImpl});assert.equal(rejected.status,'rejected');assert.equal(rejected.errorCode,'catalog_content_requires_review');assert.deepEqual((await readSupplierCatalog(db,'vacations')).entries,accepted);
  await assert.rejects(syncSupplierCatalogWorld(db,'vacations','scheduled',{detailSupplierId:17}),/invalid_supplier_refresh/);
 }finally{db.close();if(previousToken===undefined)delete process.env.SERGEY_VII_API_TOKEN;else process.env.SERGEY_VII_API_TOKEN=previousToken;}
});

test('actual atomic publish accepts media-only authority tied to its previous facts and rejects changed amenities',async()=>{
 const db=await database(),supplierId=17,old={supplierId,summary:{name:'Place'},detail:{features:['Accessible'],images:['/gallery/old.jpg'],rooms:[{id:2,features:['Bed'],images:['/gallery/old.jpg']}]}};
 const candidate=structuredClone(old);candidate.detail.images=['/gallery/current.jpg'];candidate.detail.rooms[0].images=[];
 const raw={api_version:1.1,created:at().toISOString(),id:supplierId,active:true,galleries:{1:{galleryID:1,title:'Main',pictures:['/gallery/current.jpg']}},rooms:[{roomID:2,galleries:[]}]};
 candidate.detailProof=await proveSupplierMediaDetail(raw,{siteID:supplierId,rooms:[{roomID:2}]},candidate,old,at());assert.ok(candidate.detailProof);
 const run=(id,entries)=>runSupplierCatalogSync(db,{id,world:'events',source:'test',baseline:[old],now:at,fetchCandidate:async()=>({fetchedAt:at().toISOString(),entries})});
 try{assert.equal((await run('media-only',[candidate])).status,'accepted');const accepted=(await readSupplierCatalog(db,'events')).entries[0];assert.deepEqual(accepted.detail.features,['Accessible']);assert.deepEqual(accepted.detail.images,['/gallery/current.jpg']);
 const bad=structuredClone(candidate);bad.detail.features=[];bad.detail.images=[];
 const rejected=await run('media-nonmedia-tamper',[bad]);assert.equal(rejected.status,'rejected');assert.equal(rejected.errorCode,'catalog_content_requires_review');assert.deepEqual((await readSupplierCatalog(db,'events')).entries[0].detail.features,['Accessible']);
 }finally{db.close();}
});

test('actual sync loads an immutable bundled baseline only when no accepted generation exists',async()=>{
 const db=await database();let loads=0;const entries=[{supplierId:1,summary:{packages:[]}}];
 const run=id=>runSupplierCatalogSync(db,{id,world:'spa',source:'test',baseline:[],loadBaseline:async()=>{loads++;return entries;},now:at,fetchCandidate:async previous=>({fetchedAt:at().toISOString(),entries:previous})});
 try{assert.equal((await run('lazy-baseline-first')).status,'accepted');assert.equal(loads,1);assert.equal((await run('lazy-baseline-second')).status,'accepted');assert.equal(loads,1);}finally{db.close();}
});

test('actual atomic catalog publish accepts a complete fresh site-page replacement and rejects a changed fingerprint',async()=>{
 const db=await database(),supplierId=17,baseline=[{supplierId,summary:{name:'Place'},detail:{images:['/gallery/old.jpg'],rooms:[{id:2,images:['/gallery/old.jpg']}]}}];
 const candidate={supplierId,summary:{name:'Place'},detail:{images:['/gallery/current.jpg'],rooms:[{id:2,images:['/gallery/current.jpg']}]}};
 const raw={api_version:1.1,created:at().toISOString(),id:supplierId,active:true,galleries:{1:{galleryID:1,title:'Main',pictures:['/gallery/current.jpg']}},shared_amenities:[],rooms:[{roomID:2,galleries:[],amenities:[],spaces:[]}]};
 candidate.detailProof=await proveSupplierDetail(raw,{siteID:supplierId,rooms:[{roomID:2}]},candidate,at());assert.ok(candidate.detailProof);
 try{const accepted=await runSupplierCatalogSync(db,{id:'complete-detail',world:'events',source:'test',baseline,now:at,fetchCandidate:async()=>({fetchedAt:at().toISOString(),entries:[candidate]})});assert.equal(accepted.status,'accepted');assert.deepEqual((await readSupplierCatalog(db,'events')).entries[0].detail.images,['/gallery/current.jpg']);
 const receipt=JSON.parse((await db.prepare('SELECT diagnostics_json AS data FROM supplier_catalog_runs WHERE id = ?').bind('complete-detail').first()).data);assert.equal(receipt.contentReplacements[0].supplierId,17);assert.equal(receipt.contentReplacements[0].normalizedFingerprint,candidate.detailProof.normalizedFingerprint);assert.equal(JSON.stringify(receipt).includes('/gallery/'),false);
 const tampered=structuredClone(candidate);tampered.detail.images=['/gallery/tampered.jpg'];
 const rejected=await runSupplierCatalogSync(db,{id:'tampered-detail',world:'events',source:'test',baseline,now:at,fetchCandidate:async()=>({fetchedAt:at().toISOString(),entries:[tampered]})});assert.equal(rejected.status,'rejected');assert.equal(rejected.errorCode,'catalog_content_requires_review');assert.deepEqual((await readSupplierCatalog(db,'events')).entries[0].detail.images,['/gallery/current.jpg']);
 }finally{db.close();}
});

test('actual atomic reviewed inactive generation accepts only the exact source proof and preserves archived entries',async()=>{
 const db=await database(),inactive=[210,225,342,727,2168,2508,2570],retained=Array.from({length:125},(_,i)=>({supplierId:10_000+i,summary:{name:'Place'},detail:{rooms:[{id:i+1}]}}));
 const previous=[...retained,...inactive.map(supplierId=>({supplierId,summary:{name:'Inactive'},detail:{rooms:[{id:supplierId}]}}))],candidate=[...retained,{supplierId:2230,summary:{}},{supplierId:2738,summary:{}}],proof={activeCount:127,previousInactiveIds:inactive,previousInactiveIdsTruncated:false,previousUnknownActivityIds:[],previousUnknownActivityIdsTruncated:false};
 const run=(id,sourceInventory)=>runSupplierCatalogSync(db,{id,world:'events',source:'test',baseline:previous,now:at,fetchCandidate:async()=>({fetchedAt:at().toISOString(),entries:candidate,sourceInventory})});
 try{assert.equal((await run('missing-inactive-proof')).status,'rejected');assert.equal((await run('reviewed-inactive',proof)).status,'accepted');assert.equal((await readSupplierCatalog(db,'events')).entries.length,127);
 const row=await db.prepare('SELECT COUNT(*) AS n FROM supplier_catalog_entries WHERE run_id = ?').bind('reviewed-inactive').first();assert.equal(row.n,127);
 }finally{db.close();}
});

async function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const name of ["0000_groovy_boomerang", "0001_brief_pixie", "0002_sour_tigra", "0003_catalog_diagnostics", "0007_catalog_retry_queue", "0013_adorable_moira_mactaggert"]) {
    const source = await readFile(new URL(`../drizzle/${name}.sql`, import.meta.url), "utf8");
    for (const sql of source.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) sqlite.exec(sql);
  }
  const prepare = (sql) => {
    let values = [];
    return {
      sql,
      bind(...args) { values = args; return this; },
      async run() { return { meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
      async first() { return sqlite.prepare(sql).get(...values) || null; },
      async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    };
  };
  return {
    prepare,
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
    close() { sqlite.close(); },
  };
}

const at = () => new Date("2026-10-12T12:00:00Z");
test("changed Spa facts are accepted while reviewed public prose remains protected", async () => {
  const db = await database();
  const site = spaCatalog.sites.find(x => x.id === 6);
  const reviewed = [{ supplierId: 6, summary: site }];
  try {
    const accepted = await runSupplierCatalogSync(db, { id: "editorial-approved", world: "spa", source: "test", baseline: reviewed, now: at,
      validateCandidate: validateSpaEditorialCandidate, fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: reviewed }) });
    assert.equal(accepted.status, "accepted");
    const refreshed = await runSupplierCatalogSync(db, { id: "editorial-changed", world: "spa", source: "test", baseline: reviewed, now: at,
      validateCandidate: validateSpaEditorialCandidate, fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: [{supplierId:6, summary:{...site,about:[...site.about,"new unreviewed supplier words"]}}] }) });
    assert.equal(refreshed.status, "accepted");
    const persisted = (await readSupplierCatalogDashboard(db)).runs.find((run) => run.id === "editorial-changed");
    assert.equal(persisted.status, "accepted");
    assert.deepEqual(refreshed.diff, { before: 1, after: 1, added: 0, changed: 1, removed: [], removedChildren: [] });
    assert.equal((await readSupplierCatalogDashboard(db)).states.find((state) => state.world === "spa").activeRunId, "editorial-changed");
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM supplier_catalog_entries WHERE run_id = ?").bind("editorial-changed").first()).n, 1);
    const publicBody = await (await catalogResponse(new Request("https://vii.spaplus.co/api/catalog?world=spa&id=6"), db)).json();
    assert.notDeepEqual(publicBody.entry.summary.about, site.about);
    assert.doesNotMatch(JSON.stringify(publicBody), /new unreviewed supplier words/);
    assert.deepEqual(publicBody.entry.summary.packages, site.packages.map((pack) => ({
      ...pack,
      image: localSupplierMediaUrl(pack.image) || "",
    })));
  } finally { db.close(); }
});
const baseline = [
  { supplierId: 1, summary: { id: 1, packages: [{ id: 10 }] } },
  { supplierId: 2, summary: { id: 2, packages: [{ id: 20 }] } },
];

test("rejection diagnostics persist counts and IDs privately without changing the accepted generation", async () => {
  const db = await database();
  try {
    await runSupplierCatalogSync(db, { id: "private-first", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: baseline }) });
    const before = await readSupplierCatalog(db, "spa");
    const rejected = await runSupplierCatalogSync(db, { id: "private-reject", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: [
        { supplierId: 1, summary: { id: 1, packages: [], contact: "must-not-be-stored-in-diagnostics" } },
        { supplierId: 3, summary: { id: 3, packages: [{ id: 30 }], key: "must-not-be-stored-in-diagnostics" } },
      ] }) });
    assert.equal(rejected.status, "rejected");
    assert.deepEqual(await readSupplierCatalog(db, "spa"), before);
    const dashboard = await readSupplierCatalogDashboard(db);
    const run = dashboard.runs.find((item) => item.id === "private-reject");
    assert.equal(run.beforeCount, 2);
    assert.equal(run.candidateCount, 2);
    const storedDiagnostics = JSON.parse((await db.prepare("SELECT diagnostics_json AS diagnosticsJson FROM supplier_catalog_runs WHERE id = ?").bind("private-reject").first()).diagnosticsJson);
    assert.deepEqual(storedDiagnostics.addedIds, [3]);
    assert.deepEqual(storedDiagnostics.removedIds, [2]);
    assert.equal(storedDiagnostics.units.removedTotal, 2);
    assert.equal(storedDiagnostics.units.removedWithPlaces, 1);
    assert.equal(storedDiagnostics.units.removedFromRetainedPlaces, 1);
    assert.doesNotMatch(JSON.stringify(run), /must-not-be-stored|contact|"key"|diagnosticsJson/);
    const publicDB = { prepare(sql) {
      assert.doesNotMatch(sql, /supplier_catalog_runs|diagnostics_json/);
      return db.prepare(sql);
    } };
    const response = await catalogResponse(new Request("https://vii.spaplus.co/api/catalog?world=spa"), publicDB);
    const payload = await response.json();
    assert.equal(response.status, 200); // Synthetic, unreviewed Spa text is never made public; the accepted release snapshot remains available.
    assert.equal(payload.source, "bundled-fallback");
    assert.deepEqual(payload.entries.map(entry => entry.supplierId).sort((a, b) => a - b), bundledSpaIds);
    assert.doesNotMatch(JSON.stringify(payload), /diagnostics|must-not-be-stored|private-reject/);
  } finally { db.close(); }
});

test("a rejected first generation keeps the public bundled fallback", async () => {
  const db = await database();
  try {
    const result = await runSupplierCatalogSync(db, { id: "initial-reject", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: [baseline[0]] }) });
    assert.equal(result.status, "rejected");
    assert.equal(result.diagnostics.before, 2);
    assert.equal(result.diagnostics.candidate, 1);
    assert.equal(await readSupplierCatalog(db, "spa"), null);
    const payload = await (await catalogResponse(new Request("https://vii.spaplus.co/api/catalog?world=spa"), db)).json();
    assert.equal(payload.source, "bundled-fallback");
    assert.deepEqual(payload.entries.map(entry => entry.supplierId).sort((a, b) => a - b), bundledSpaIds);
    assert.doesNotMatch(JSON.stringify(payload), /diagnostics|initial-reject/);
  } finally { db.close(); }
});

test("redirect diagnostics store only status and hostname, never credentials or URL components", async () => {
  const db = await database();
  try {
    const result = await runSupplierCatalogSync(db, { id: "redirect-private", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => { throw new SupplierCatalogRedirectError("spa_redirect_not_allowed", 302,
        "https://private-user:private-password@abuse.spd.co.il/private-path?key=private-key#private-fragment",
        "https://www.spaplus.co.il/vii/?key=private-base-key"); } });
    assert.equal(result.status, "failed");
    assert.deepEqual(result.diagnostics.redirect, { status: 302, hostname: "abuse.spd.co.il" });
    assert.deepEqual(result.diagnostics.failure, { stage: "source_fetch", category: "unknown", elapsedMs: 0, retryable: true });
    const stored = await db.prepare("SELECT diagnostics_json AS diagnosticsJson FROM supplier_catalog_runs WHERE id = ?").bind("redirect-private").first();
    const storedDiagnostics = JSON.parse(stored.diagnosticsJson);
    assert.deepEqual(storedDiagnostics, result.diagnostics);
    assert.doesNotMatch(JSON.stringify(storedDiagnostics), /private|https|\?|#/);
    assert.equal(await readSupplierCatalog(db, "spa"), null);
  } finally { db.close(); }
});

test("spa parse failures persist private metadata without staging or changing the active generation", async () => {
  const db = await database();
  try {
    await runSupplierCatalogSync(db, { id: "json-good", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: baseline }) });
    const before = await readSupplierCatalog(db, "spa");
    const client = createSpaPlusCatalogClient({ apiKey: "private-test-key", fetchImpl: async () =>
      new Response(" <html>private-body private-contact</html>", { headers: { "Content-Type": "text/html" } }) });
    const result = await runSupplierCatalogSync(db, { id: "json-failed", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: () => client.fetchCandidate() });
    assert.equal(result.status, "failed");
    assert.equal(result.errorCode, "invalid_spa_response");
    assert.deepEqual(await readSupplierCatalog(db, "spa"), before);
    const stored = await db.prepare("SELECT diagnostics_json AS diagnosticsJson FROM supplier_catalog_runs WHERE id = ?").bind("json-failed").first();
    const storedDiagnostics = JSON.parse(stored.diagnosticsJson);
    assert.deepEqual(storedDiagnostics, result.diagnostics);
    assert.equal(storedDiagnostics.spaJsonFailure.firstCharacterKind, "html-like");
    assert.doesNotMatch(stored.diagnosticsJson, /private|contact|body|prefix|Location/);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM supplier_catalog_entries WHERE run_id = ?").bind("json-failed").first()).n, 0);
    const publicDB = { prepare(sql) { assert.doesNotMatch(sql, /supplier_catalog_runs|diagnostics_json/); return db.prepare(sql); } };
    const response = await catalogResponse(new Request("https://vii.spaplus.co/api/catalog?world=spa"), publicDB);
    const publicPayload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(publicPayload.source, "bundled-fallback");
    assert.deepEqual(publicPayload.entries.map(entry => entry.supplierId).sort((a, b) => a - b), bundledSpaIds);
    assert.doesNotMatch(JSON.stringify(publicPayload), /spaJsonFailure|diagnostics|private-body|private-contact|json-failed/);
  } finally { db.close(); }
});

test("compares nested supplier inventory before publication", () => {
  const diff = compareSupplierCatalogEntries("spa", baseline, [
    { supplierId: 1, summary: { id: 1, packages: [] } },
    { supplierId: 3, summary: { id: 3, packages: [{ id: 30 }] } },
  ]);
  assert.deepEqual(diff.removed, [2]);
  assert.deepEqual(diff.removedChildren, [{ supplierId: 1, childId: 10 }]);
  assert.equal(diff.added, 1);
});

test("one guarded runner serves manual and scheduled triggers without replacing a good generation on rejection", async () => {
  const db = await database();
  try {
    const accepted = await runSupplierCatalogSync(db, {
      id: "catalog-run-1", world: "spa", source: "spaplus-api", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: baseline }),
    });
    assert.equal(accepted.status, "accepted");
    assert.equal((await readSupplierCatalog(db, "spa")).entries.length, 2);

    const rejected = await runSupplierCatalogSync(db, {
      id: "catalog-run-2", world: "spa", source: "spaplus-api", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: [baseline[0]] }),
    });
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.errorCode, "catalog_removal_requires_review");
    assert.equal((await readSupplierCatalog(db, "spa")).entries.length, 2);
  } finally {
    db.close();
  }
});

test("the guarded runner reads the accepted generation before supplier fetch and passes it to the candidate builder", async () => {
  const db = await database();
  try {
    await runSupplierCatalogSync(db, {
      id: "previous-first", world: "spa", source: "test", baseline, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: baseline }),
    });
    let observedPrevious;
    const result = await runSupplierCatalogSync(db, {
      id: "previous-second", world: "spa", source: "test", baseline: [], now: at,
      fetchCandidate: async (previous) => {
        observedPrevious = previous;
        return { fetchedAt: at().toISOString(), entries: previous };
      },
    });
    assert.equal(result.status, "accepted");
    assert.deepEqual(observedPrevious, baseline.map((entry) => ({ ...entry, detail: null })));
  } finally { db.close(); }
});

test("publication reuses the pinned in-memory generations and never rereads full JSON documents", async () => {
  const db = await database();
  const many = Array.from({ length: 81 }, (_, index) => ({
    supplierId: index + 1,
    summary: { id: index + 1, packages: [] },
    detail: { body: `large-detail-${index + 1}` },
  }));
  let fullGenerationReads = 0;
  const bounded = {
    ...db,
    prepare(sql) {
      if (/FROM supplier_catalog_entries WHERE run_id = \? AND world = \?/.test(sql)
        && /summary_json AS summaryJson/.test(sql)
        && !/supplier_id > \?/.test(sql)) fullGenerationReads += 1;
      return db.prepare(sql);
    },
  };
  try {
    const result = await runSupplierCatalogSync(bounded, {
      id: "publish-without-json-reread", world: "spa", source: "test", baseline: many, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: many }),
    });
    assert.equal(result.status, "accepted");
    assert.equal(fullGenerationReads, 0);
    assert.equal((await readSupplierCatalog(db, "spa")).entries.length, many.length);
  } finally { db.close(); }
});

test("a small withdrawal is published, while a catalog collapse stays blocked", async () => {
  const db = await database();
  const many = Array.from({ length: 100 }, (_, index) => ({
    supplierId: index + 1, summary: { id: index + 1, packages: [{ id: index + 1001 }] },
  }));
  try {
    const initial = await runSupplierCatalogSync(db, {
      id: "catalog-many-1", world: "spa", source: "test", baseline: many, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: many }),
    });
    assert.equal(initial.status, "accepted");
    const withdrawn = await runSupplierCatalogSync(db, {
      id: "catalog-many-2", world: "spa", source: "test", baseline: many, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: many.slice(1) }),
    });
    assert.equal(withdrawn.status, "accepted");
    assert.equal(withdrawn.diff.removed.length, 1);
    assert.equal((await readSupplierCatalog(db, "spa")).entries.length, 99);
    const collapse = await runSupplierCatalogSync(db, {
      id: "catalog-many-3", world: "spa", source: "test", baseline: many, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: many.slice(50) }),
    });
    assert.equal(collapse.status, "rejected");
    assert.equal((await readSupplierCatalog(db, "spa")).entries.length, 99);
  } finally {
    db.close();
  }
});

test("spa media loss cannot replace an accepted catalog", async () => {
  const db = await database();
  const pictured = Array.from({ length: 20 }, (_, index) => ({
    supplierId: index + 1,
    summary: { id: index + 1, image: `https://www.spaplus.co.il/gallery/site-${index}.jpg`,
      gallery: [`https://www.spaplus.co.il/gallery/extra-${index}.jpg`],
      packages: [{ id: index + 1001, image: `https://www.spaplus.co.il/gallery/pack-${index}.jpg` }] },
  }));
  try {
    const accepted = await runSupplierCatalogSync(db, { id: "media-initial", world: "spa", source: "test",
      baseline: pictured, now: at, fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: pictured }) });
    assert.equal(accepted.status, "accepted");
    for (const [id, entries] of [
      ["media-sites-lost", pictured.map((entry) => ({ ...entry, summary: { ...entry.summary, image: null } }))],
      ["media-packages-lost", pictured.map((entry) => ({ ...entry, summary: { ...entry.summary,
        packages: entry.summary.packages.map((pack) => ({ ...pack, image: null })) } }))],
      ["media-galleries-lost", pictured.map((entry) => ({ ...entry, summary: { ...entry.summary, gallery: [] } }))],
    ]) {
      const result = await runSupplierCatalogSync(db, { id, world: "spa", source: "test",
        baseline: pictured, now: at, fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries }) });
      assert.equal(result.status, "rejected");
      assert.equal(result.errorCode, "catalog_media_requires_review");
      assert.equal((await readSupplierCatalog(db, "spa")).entries.filter((entry) => entry.summary.image).length, 20);
    }
  } finally { db.close(); }
});

test("a partial vacation detail generation is rejected and the accepted generation persists", async () => {
  const db = await database();
  const complete = [{ supplierId: 17, summary: { slug: "vacation-17" }, detail: {
    images: ["/api/vii/media/a.jpg"],
    galleryGroups: [{ title: "המתחם", images: ["/api/vii/media/a.jpg"] }],
    features: ["בריכה"], featureGroups: [{ title: "מתקנים", items: ["בריכה"] }],
    rooms: [{ id: 55, images: ["/api/vii/media/a.jpg"], features: ["מיטה זוגית"],
      featureGroups: [{ title: "חדר שינה", items: ["מיטה זוגית"] }] }],
  } }];
  try {
    const accepted = await runSupplierCatalogSync(db, { id: "vacation-complete", world: "vacations",
      source: "test", baseline: complete, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: complete }) });
    assert.equal(accepted.status, "accepted");
    const partial = structuredClone(complete);
    partial[0].detail.galleryGroups = [];
    partial[0].detail.rooms[0].images = [];
    const rejected = await runSupplierCatalogSync(db, { id: "vacation-partial", world: "vacations",
      source: "test", baseline: complete, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: partial }) });
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.errorCode, "catalog_content_requires_review");
    assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, complete);
  } finally { db.close(); }
});

test("partial vacation content rejection persists sanitized integrity diagnostics", async () => {
  const db = await database();
  const previous = [{ supplierId: 77, summary: { id: 77 }, detail: {
    images: ["a.jpg"], rooms: [{ id: 40, images: ["room.jpg"] }], galleryGroups: [{ title: "Private", images: ["a.jpg"] }],
  } }];
  try {
    const result = await runSupplierCatalogSync(db, { id: "content-integrity-diagnostics", world: "vacations", source: "test", baseline: previous, now: at,
      fetchCandidate: async () => ({ fetchedAt: at().toISOString(), entries: [{ supplierId: 77, summary: { id: 77 }, detail: { images: [], rooms: [{ id: 40, images: [] }], galleryGroups: [] } }] }) });
    assert.equal(result.status, "rejected");
    const row = await db.prepare("SELECT diagnostics_json AS diagnosticsJson FROM supplier_catalog_runs WHERE id = ?").bind("content-integrity-diagnostics").first();
    const diagnostics = JSON.parse(row.diagnosticsJson);
    assert.deepEqual(diagnostics.contentIntegrity.issues, [
      { supplierId: 77, path: "detail.images", reason: "collection_missing" },
      { supplierId: 77, path: "detail.galleryGroups", reason: "collection_missing" },
      { supplierId: 77, path: "detail.images", reason: "item_removed" },
      { supplierId: 77, path: "detail.galleryGroups", reason: "item_removed" },
      { supplierId: 77, path: "detail.rooms.40.images", reason: "collection_missing" },
    ]);
    assert.equal((await readSupplierCatalog(db, "vacations")), null);
  } finally { db.close(); }
});

test("a bulk sync publishes other fresh fields while retaining and logging a suspicious amenity scope", async () => {
  const db = await database();
  const old = { supplierId: 21, summary: { name: "המקום" }, detail: {
    features: ["בריכה", "מדשאה", "חניה"], rooms: [],
  } };
  const next = { ...old, summary: { name: "שם מעודכן" },
    detail: { ...old.detail, features: ["חניה"] } };
  const later = new Date(at().getTime() + 60_000);
  try {
    const run = (id, entry, time) => runSupplierCatalogSync(db, {
      id, world: "vacations", source: "scheduled", baseline: [old], now: () => time,
      fetchCandidate: async () => ({ entries: [entry], fetchedAt: time.toISOString() }),
    });
    assert.equal((await run("amenity-old", old, at())).status, "accepted");
    assert.equal((await run("amenity-next", next, later)).status, "accepted");
    assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, [
      { ...next, detail: old.detail },
    ]);
    const runEntry = await readSupplierCatalogRunDiagnostics(db, "vacations", "amenity-next");
    assert.deepEqual(runEntry.diagnostics.amenityRetention, {
      total: 1, scopes: [{ supplierId: 21, before: 3, received: 1 }],
    });
  } finally { db.close(); }
});
