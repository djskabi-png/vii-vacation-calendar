import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import worker from "../src/index.ts";

const fromWrangler = createRequire(createRequire(import.meta.url).resolve("wrangler"));
const { Miniflare } = fromWrangler("miniflare");
const { buildSync } = fromWrangler("esbuild");
const host = "https://vii.spaplus.co";

test("the Cloudflare service binding keeps the public hostname for all VII flows", async () => {
  const edge = buildSync({
    entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
    bundle: true, format: "esm", write: false, target: "es2022",
  }).outputFiles[0].text;
  const application = `
    export default {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.hostname !== 'vii.spaplus.co') return new Response(null, { status: 400 });
        if (url.pathname === '/api/catalog/revision') return new Response(null, { status: 500 });
        if (url.pathname === '/vacations/search/city-glyl-alyvn-1admy'
          && url.searchParams.get('guests') === '4' && request.headers.get('Cache-Control') !== 'no-cache') {
          return new Response('Temporary upstream failure', { status: 503 });
        }
        if (url.pathname === '/api/auth/google/callback') return new Response(null, {status: 302, headers: {
          Location: '/account',
          'Set-Cookie': 'vii_customer_session=fixture; Secure; HttpOnly; Path=/',
          'Cache-Control': 'no-store'
        }});
        if (url.pathname === '/api/vii/booking') return Response.json({
          method: request.method, origin: request.headers.get('Origin'), cookie: request.headers.get('Cookie'),
          payload: await request.json(),
        }, {headers: {'Cache-Control': 'no-store'}});
        return new Response('<html>owned</html>', { headers: {
          'Content-Type': 'text/html', 'X-VII-Cache-Build': 'fixture-build',
          'X-VII-Cache-Until': String(Date.now() + 60_000), 'X-VII-Catalog-Revision': 'owned-fixture-2026:',
          'X-Fixture-Cookie-Seen': String(request.headers.has('Cookie'))
        }});
      }
    };
  `;
  const runtime = new Miniflare({ workers: [
    { name: "edge", modules: [{ type: "ESModule", path: "edge.mjs", contents: edge }],
      compatibilityDate: "2026-05-15", bindings: { VII_ORIGIN_MODE: "owned", EXPECTED_BUILD: "fixture-build", CATALOG_REVISIONS: "1" },
      serviceBindings: { OWNED_APP: "owned-app" }, d1Databases: ["CATALOG_DB"] },
    { name: "owned-app", modules: [{ type: "ESModule", path: "owned-app.mjs", contents: application }], compatibilityDate: "2026-05-15" },
  ] });
  try {
    const db = await runtime.getD1Database("CATALOG_DB", "edge");
    await db.batch([
      db.prepare("CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT, accepted_at TEXT)"),
      db.prepare("CREATE TABLE supplier_catalog_runs (id TEXT, world TEXT, source TEXT, status TEXT, started_at TEXT)"),
      db.prepare("INSERT INTO supplier_catalog_state VALUES ('vacations', 'owned-fixture-2026', '2026-11-26'), ('events', 'owned-fixture-2026', '2026-11-26')"),
    ]);
    for (const path of ["/search", "/business?id=vacation-95001", "/events", "/booking"]) {
      const page = await runtime.dispatchFetch(host + path, { headers: { Accept: "text/html", Cookie: "vii_customer_session=fixture" } });
      assert.equal(page.status, 200);
      assert.match(await page.text(), /owned/);
      if (path !== "/booking") assert.equal(page.headers.get("X-Fixture-Cookie-Seen"), "false");
    }
    const concurrent = await Promise.all(["/search", "/last-minute", "/events"].map(path =>
      runtime.dispatchFetch(host + path, { headers: { Accept: "text/html" } }),
    ));
    for (const page of concurrent) {
      assert.equal(page.status, 200);
      assert.match(await page.text(), /owned/);
      assert.equal(page.headers.get("X-VII-Catalog-Revision"), "owned-fixture-2026:");
    }
    await db.prepare("INSERT INTO supplier_catalog_runs VALUES ('new-place', 'vacations', 'manual-place', 'accepted', '2026-11-28')").run();
    const revisionMismatch = await runtime.dispatchFetch(host + "/business?id=vacation-95001", { headers: { Accept: "text/html" } });
    assert.equal(revisionMismatch.headers.get("X-VII-Edge-Cache-Skip"), "catalog_revision_mismatch");
    assert.equal(revisionMismatch.headers.get("Cache-Control"), "no-store");
    await revisionMismatch.text();
    const retried = await runtime.dispatchFetch(host + "/vacations/search/city-glyl-alyvn-1admy?guests=4", {
      headers: { Accept: "text/html" },
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.headers.get("X-VII-Edge-Origin-Attempts"), "2");
    assert.match(await retried.text(), /owned/);
    const redirect = await runtime.dispatchFetch(host + "/api/auth/google/callback?code=fixture", { redirect: "manual" });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get("Location"), "/account");
    assert.match(redirect.headers.get("Set-Cookie"), /^vii_customer_session=fixture;/);
    const booking = await runtime.dispatchFetch(host + "/api/vii/booking", {
      method: "POST", headers: { Origin: host, Cookie: "vii_customer_session=fixture", "Content-Type": "application/json" },
      body: JSON.stringify({ siteID: 95001 }),
    });
    assert.equal(booking.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await booking.json(), { method: "POST", origin: host, cookie: "vii_customer_session=fixture", payload: { siteID: 95001 } });
    assert.equal((await runtime.dispatchFetch("https://www.vii.co.il/search")).status, 421);
  } finally { await runtime.dispose(); }
});

test("owned-mode configuration and booking errors never fall through to Sites", async () => {
  const original = globalThis.fetch;
  let publicOriginCalls = 0;
  let appCalls = 0;
  globalThis.fetch = async () => { publicOriginCalls++; throw new Error("non-owned origin"); };
  try {
    const context = { waitUntil() {} };
    const config = { VII_ORIGIN_MODE: "owned", EXPECTED_BUILD: "fixture-build" };
    const page = await worker.fetch(new Request(host + "/api/catalog?world=events"), config, context);
    assert.equal(page.status, 503);
    assert.match(page.headers.get("Cache-Control"), /\bno-store\b/);
    const failure = await worker.fetch(new Request(host + "/api/vii/booking", {
      method: "POST", body: '{"siteID":95001}', headers: { Origin: host },
    }), { ...config, OWNED_APP: { async fetch() { appCalls++; return new Response("Provider unavailable", { status: 503 }); } } }, context);
    assert.equal(failure.status, 503);
    assert.equal(appCalls, 1);
    assert.equal(publicOriginCalls, 0);
  } finally { globalThis.fetch = original; }
});

test("enabled primary host preserves the exact origin across public reads, Google and booking", async () => {
  const primary = "https://www.vii.co.il";
  const apex = "https://vii.co.il";
  const context = { waitUntil() {} };
  const forwarded = [];
  const env = { VII_ORIGIN_MODE: "owned", VII_PRIMARY_HOST_ENABLED: "1", EXPECTED_BUILD: "fixture-build",
    OWNED_APP: { async fetch(request) {
      const url = new URL(request.url);
      forwarded.push(url.href);
      if (url.pathname === "/api/auth/google") {
        return Response.redirect("https://accounts.google.com/?redirect_uri=" +
          encodeURIComponent(url.origin + "/api/auth/google/callback"), 302);
      }
      if (url.pathname === "/api/vii/booking") return Response.json({
        origin: request.headers.get("Origin"), cookie: request.headers.get("Cookie"), body: await request.json(),
      }, { headers: { "Cache-Control": "no-store" } });
      return Response.json({ origin: url.origin, path: url.pathname, search: url.search });
    } } };
  const request = (origin, path, options) => worker.fetch(new Request(origin + path, options), env, context);
  for (const origin of [primary, apex, host]) {
    for (const path of ["/search?guests=4", "/robots.txt", "/s/israel/16101"]) {
      const response = await request(origin, path, { headers: { Accept: "text/html" } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).origin, origin);
      assert.equal(forwarded.at(-1), origin + path);
    }
  }
  const auth = await request(primary, "/api/auth/google");
  assert.equal(new URL(auth.headers.get("Location")).searchParams.get("redirect_uri"), primary + "/api/auth/google/callback");
  const booking = await request(primary, "/api/vii/booking", { method: "POST", headers: {
    Origin: primary, Cookie: "vii_customer_session=fixture", "Content-Type": "application/json",
  }, body: '{"siteID":95001}' });
  assert.equal(booking.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await booking.json(), { origin: primary, cookie: "vii_customer_session=fixture", body: { siteID: 95001 } });
  const before = forwarded.length;
  assert.equal((await request("https://unrelated.example", "/search")).status, 421);
  assert.equal((await request("http://www.vii.co.il", "/search")).status, 421);
  assert.equal(forwarded.length, before);
});
