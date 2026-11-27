import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readSupplierCatalog } from "../app/lib/supplier-catalog-store.ts";
import { runSupplierCatalogSync } from "../app/lib/supplier-catalog-sync.ts";
import { syncSupplierCatalogWorld } from "../app/lib/supplier-catalog-runtime.ts";
import { assertGallerySourceProjection } from "../app/lib/supplier-gallery-contract.ts";
import { runOwnedGalleryArchiveBatch, runOwnedGalleryArchiveTick } from "../infrastructure/cloudflare/owned-gallery-archive.ts";
import { supplierMediaToken } from "../app/lib/supplier-media-identity.ts";

async function database() { const sqlite = new DatabaseSync(":memory:"); sqlite.exec("PRAGMA foreign_keys = ON"); for (const name of ["0000_groovy_boomerang", "0001_brief_pixie", "0002_sour_tigra", "0003_catalog_diagnostics", "0013_adorable_moira_mactaggert"]) { const source = await readFile(new URL(`../drizzle/${name}.sql`, import.meta.url), "utf8"); for (const sql of source.split("--> statement-breakpoint").map(x => x.trim()).filter(Boolean)) sqlite.exec(sql); } const prepare = sql => { let values = []; return { bind(...args) { values = args; return this; }, async run() { return { meta: { changes: sqlite.prepare(sql).run(...values).changes } }; }, async first() { return sqlite.prepare(sql).get(...values) || null; }, async all() { return { results: sqlite.prepare(sql).all(...values) }; } }; }; return { prepare, async batch(xs) { sqlite.exec("BEGIN"); try { const out = []; for (const x of xs) out.push(await x.run()); sqlite.exec("COMMIT"); return out; } catch (e) { sqlite.exec("ROLLBACK"); throw e; } }, close() { sqlite.close(); } }; }
const now = () => new Date("2026-10-12T12:00:00Z");
const old = { supplierId: 17, summary: { name: "Place", images: ["/gallery/old.jpg"] }, detail: { features: ["Pool"], images: ["/gallery/old.jpg"], rooms: [{ id: 1701, features: ["Bed"], images: ["/gallery/old-room.jpg"] }] } };
const jpeg = new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1]);

test("private archive adds a second batch only on a clean eligible tick", async t => {
  const fixed = Date.parse("2026-10-12T12:00:00Z");
  const namespace = "operations/owned-gallery-archive/v1/";
  const manifest = "b".repeat(64);
  const stateKey = namespace + "state.json";
  const lines = [1, 2, 3].map(id => JSON.stringify(["legacy", `${id}.jpg`, null, null]) + "\n");
  const archive = lines.join("");
  const state = { manifest, offsets: [0, lines[0].length, lines[0].length + lines[1].length, archive.length],
    cursor: 0, verified: 0, failed: 0, expiresAt: new Date(fixed + 600_000).toISOString() };
  let timestamp = fixed;
  let failure = false;
  let delay = 0;
  let pauseCount = 0;
  t.mock.method(globalThis, "fetch", async () => {
    timestamp += delay;
    return failure ? new Response(null, { status: 503 }) : new Response(jpeg, { headers: { "content-type": "image/jpeg" } });
  });
  const timing = { now: () => timestamp, pause: async ms => { pauseCount += 1; timestamp += ms; } };
  async function run(slot) {
    const objects = new Map();
    const memory = {
      async put(key, value, options) {
        const bytes = await new Response(value).arrayBuffer();
        const object = { bytes, etag: String(objects.size), httpMetadata: options?.httpMetadata };
        objects.set(key, object);
        return object;
      },
      async get(key, options) {
        const entry = objects.get(key);
        if (!entry) return null;
        const range = options?.range;
        const bytes = range ? entry.bytes.slice(range.offset, range.offset + range.length) : entry.bytes;
        const text = () => new TextDecoder().decode(bytes);
        return { ...entry, size: bytes.byteLength, text, json: () => JSON.parse(text()), arrayBuffer: () => bytes };
      },
    };
    await memory.put(namespace + manifest + ".ndjson", archive);
    await memory.put(stateKey, JSON.stringify(state));
    await runOwnedGalleryArchiveTick(memory, fixed + slot * 60_000, timing);
    return (await memory.get(stateKey)).json();
  }
  assert.equal((await run(0)).cursor, 2);
  assert.equal(pauseCount, 1);
  assert.equal((await run(1)).cursor, 1);
  delay = 19_000;
  assert.equal((await run(0)).cursor, 1);
  delay = 0;
  failure = true;
  assert.deepEqual(await run(0), { ...state, cursor: 1, failed: 1, leasedUntil: 0 });
  assert.equal(pauseCount, 1);
});

test("owned archive recovers pinned supplier photos and validates headerless legacy JFIF", async t => {
  const oldDomain = "https://www.vii.co.il/gallery/";
  const liveMirror = "https://vii.spaplus.co/api/vii/supplier-media/";
  const spaSource = "https://www.spaplus.co.il/gallery/1735026124332576.jpeg";
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", jpeg)).toString("hex");
  const otherSha = "0".repeat(64);
  const lines = [
    ["spa", spaSource, sha, jpeg.length],
    ["legacy", "valid.jfif", null, null],
    ["legacy", "html.jfif", null, null],
    ["spa", "https://www.spaplus.co.il/gallery/invalid.jpeg", otherSha, jpeg.length],
  ].map(entry => JSON.stringify(entry)).join("\n");
  const namespace = "operations/owned-gallery-archive/v1/";
  const manifest = "a".repeat(64);
  const objects = new Map();
  const scratch = {
    async head(key) { return objects.get(key) ?? null; },
    async get(key) { return objects.get(key) ?? null; },
    async put(key, value, options = {}) {
      const body = await new Response(value).arrayBuffer();
      const object = { size: body.byteLength, etag: String(objects.size), httpMetadata: options.httpMetadata,
        customMetadata: options.customMetadata, arrayBuffer: async () => body,
        text: async () => new TextDecoder().decode(body), json: async () => JSON.parse(new TextDecoder().decode(body)) };
      objects.set(key, object);
      return object;
    },
  };
  await scratch.put(namespace + manifest + ".ndjson", lines);
  await scratch.put(namespace + "state.json", JSON.stringify({ manifest, offsets: [0, lines.length], cursor: 0,
    verified: 0, failed: 0, expiresAt: "2026-10-13T00:00:00Z" }));
  t.mock.method(globalThis, "fetch", async url => {
    if (url === oldDomain + "valid.jfif") return new Response(jpeg);
    if (url === oldDomain + "html.jfif") return new Response(Buffer.from("<html>invalid gallery</html>"));
    if (url === "https://vii.spaplus.co/api/vii/media/html.jfif") return new Response(null, { status: 404 });
    if (url.startsWith(liveMirror)) return new Response(jpeg, { headers: { "content-type": "image/jpeg" } });
    return new Response(new Uint8Array([...jpeg.slice(0, -1), 8]), { headers: { "content-type": "image/jpeg" } });
  });
  await runOwnedGalleryArchiveBatch(scratch, now().getTime());
  const results = await (await scratch.get(namespace + manifest + "/0.json")).json();
  assert.deepEqual(results.filter(row => row.ok).map(row => row.sha256), [sha, sha]);
  assert.equal(results.find(row => row.id === "html.jfif").ok, false);
  assert.equal(results.find(row => row.id.endsWith("invalid.jpeg")).reason, "source_hash_mismatch");
  assert.ok([...objects.keys()].some(key => key.endsWith(supplierMediaToken(spaSource) + ".json")));

  const restoredUrl = "https://www.spaplus.co.il/gallery/restored-original.jpeg";
  const recoveryManifest = "c".repeat(64);
  const recoveryLine = JSON.stringify(["spa", restoredUrl, sha, jpeg.length]);
  await scratch.put(namespace + recoveryManifest + ".ndjson", recoveryLine);
  await scratch.put(namespace + "recovery-input/" + sha + ".jpeg", jpeg, { httpMetadata: { contentType: "image/jpeg" } });
  await scratch.put(namespace + "state.json", JSON.stringify({ manifest: recoveryManifest,
    offsets: [0, recoveryLine.length], cursor: 0, verified: 0, failed: 0,
    expiresAt: "2026-10-13T00:00:00Z", pinnedRecoveryInput: true }));
  const networkCalls = fetch.mock.callCount();
  assert.equal(await runOwnedGalleryArchiveBatch(scratch, now().getTime()), true);
  assert.deepEqual(await (await scratch.get(namespace + recoveryManifest + "/0.json")).json(),
    [{ kind: "spa", id: restoredUrl, ok: true, sha256: sha }]);
  assert.equal(fetch.mock.callCount(), networkCalls);
});
function bucket({ valid = true, beforePut = async () => {} } = {}) { const objects = new Map(); const puts = []; const headCalls = []; return { puts, headCalls, async head(key) { headCalls.push(key); if (!key.endsWith("new.jpg")) return null; return { size: jpeg.length, httpMetadata: { contentType: valid ? "image/jpeg" : "text/html" } }; }, async put(key, value) { await beforePut(); puts.push({ key }); objects.set(key, value); return { etag: "saved" }; }, async get(key) { const data=objects.get(key)||(key.endsWith("new.jpg")?jpeg:null);return data?{size:data.length,httpMetadata:{contentType:"image/jpeg"},body:new Response(data).body}:null; } }; }
function apiFetch(url) { const path = new URL(url).pathname; if (path.endsWith("/locations")) return Promise.resolve(Response.json({ cities: [{ id: 1, title: "City", area: 2 }], areas: [{ id: 2, title: "Area" }] })); if (path.endsWith("/types")) return Promise.resolve(Response.json({ amenities: [], amenity_categories: [], roomTypes: [] })); if (path.endsWith("/vacations")) return Promise.resolve(Response.json({ places: [{ siteID: 17, siteName: "Place", active: true, location: { cityID: 1 }, galleries: { 1: { galleryID: 1, title: "Main", pictures: ["/gallery/new.jpg"] } }, rooms: [{ roomID: 1701 }] }] })); return Promise.resolve(Response.json({ api_version: 1.1, created: now().toISOString(), id: 17, active: true, name: "Place", location: { city: 1 }, shared_amenities: [], galleries: { 1: { galleryID: 1, title: "Main", pictures: ["/gallery/new.jpg"] } }, rooms: [{ roomID: 1701, galleries: [{ galleryID: 2, title: "Unit", pictures: ["/gallery/new-room.jpg"] }], amenities: [], spaces: [] }] })); }

test("runtime archive gate blocks invalid media and accepts prearchived official media", async () => {
  const previousToken = process.env.SERGEY_VII_API_TOKEN;
  process.env.SERGEY_VII_API_TOKEN = "local-fixture-only";
  const db = await database(); try { assert.equal((await runSupplierCatalogSync(db, { id: "seed-runtime", world: "vacations", source: "test", baseline: [old], now, fetchCandidate: async () => ({ fetchedAt: now().toISOString(), entries: [old] }) })).status, "accepted");
    const bad = bucket({ valid: false }); const rejected = await syncSupplierCatalogWorld(db, "vacations", "manual", { runId: "runtime-bad-media", detailSupplierId: 17, now, fetchImpl: apiFetch, mediaArchive: { bucket: bad, fetchImpl: async () => { throw Error("no_network"); } } }); assert.equal(rejected.status, "failed"); assert.deepEqual((await readSupplierCatalog(db, "vacations")).entries, [old]); assert.ok(bad.headCalls.some(key => key.endsWith("new.jpg")));
    const good = bucket({ beforePut: async () => assert.equal((await readSupplierCatalog(db, "vacations")).entries[0].detail.images[0], "/gallery/old.jpg") }); let mediaGets = 0; const accepted = await syncSupplierCatalogWorld(db, "vacations", "manual", { runId: "runtime-good-media", detailSupplierId: 17, now, fetchImpl: apiFetch, mediaArchive: { bucket: good, fetchImpl: async () => { mediaGets++; return new Response(jpeg, { status: 200, headers: { "content-type": "image/jpeg", "content-length": String(jpeg.length) } }); } } }); assert.equal(accepted.status, "accepted"); assert.equal(mediaGets, 1); assert.ok(good.puts.length >= 1); const current = await readSupplierCatalog(db, "vacations"); assert.equal(current.entries[0].detail.images[0], "/api/vii/media/new.jpg");
  } finally { db.close(); if (previousToken === undefined) delete process.env.SERGEY_VII_API_TOKEN; else process.env.SERGEY_VII_API_TOKEN = previousToken; }
});

test("publication projection gate rejects a reordered source gallery", async () => {
  await assert.rejects(() => assertGallerySourceProjection("vacations", 17,
    { galleries: [{ galleryID: 1, title: "Main", pictures: ["/gallery/first.jpg", "/gallery/second.jpg"] }], rooms: [] },
    { supplierId: 17, summary: {}, detail: { galleryGroups: [{ id: "1", title: "Main", images: ["/api/vii/media/second.jpg", "/api/vii/media/first.jpg"] }], images: ["/api/vii/media/second.jpg", "/api/vii/media/first.jpg"], rooms: [] } }), /supplier_gallery_projection_mismatch/);
});
