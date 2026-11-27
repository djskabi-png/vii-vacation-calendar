import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createSignedValue, ADMIN_SESSION_COOKIE } from "../app/lib/google-auth.ts";

const fromWrangler = createRequire(createRequire(import.meta.url).resolve("wrangler"));
const { Miniflare } = fromWrangler("miniflare");
const { buildSync } = fromWrangler("esbuild");
const secret = "synthetic-local-catalog-admin-credential";
const origin = "https://catalog.example.test";

test("signed admin updates one active place and both public projections get the new facts in Workers", async () => {
  const workerSource = `
    import { POST } from './app/api/admin/catalog-sync/route.ts';
    import { catalogResponse } from './app/api/catalog/route.ts';
    let siblingRequests = 0;
    globalThis.fetch = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/locations')) return Response.json({cities:[{id:1,title:'City',area:2}],areas:[{id:2,title:'Area'}]});
      if (path.endsWith('/types')) return Response.json({amenities:[],amenity_categories:[],roomTypes:[]});
      const place = (id,name) => ({id,siteID:id,active:true,name,siteName:name,api_version:1.1,
        created:new Date().toISOString(),location:{city:1,cityID:1},shared_amenities:[],rooms:[],policy:{remarks:'Updated policy'},
        galleries:{1:{galleryID:1,title:'Main',pictures:['/gallery/qa-fixture.jpg']}}});
      if (/\\/(vacations|events)$/.test(path)) return Response.json({places:[place(95001,'Updated place'),place(95002,'Other place')]});
      if (path.endsWith('/95001')) return Response.json(place(95001,'Updated place'));
      siblingRequests++;
      throw new Error('unexpected provider request');
    };
    export default { async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname === '/api/admin/catalog-sync') return POST(request);
      if (url.pathname === '/api/catalog') return catalogResponse(request, env.DB);
      return Response.json({siblingRequests});
    }};
  `;
  const { outputFiles } = buildSync({
    stdin: { contents: workerSource, resolveDir: process.cwd(), sourcefile: "single-place-runtime.ts" },
    bundle: true, format: "esm", target: "es2022", write: false, external: ["cloudflare:*", "node:*"],
  });
  const runtime = new Miniflare({
    modules: [{ type: "ESModule", path: "single-place-runtime.mjs", contents: outputFiles[0].text }], compatibilityDate: "2026-05-15",
    compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], r2Buckets: ["UPLOADS"],
    bindings: {
      VII_AUTH_SECRET: secret, VII_ADMIN_EMAILS: "owner@example.test",
      VII_ACCESS_MANAGER_EMAILS: "owner@example.test", SERGEY_VII_API_TOKEN: "synthetic-supplier-fixture",
    },
  });
  try {
    const db = await runtime.getD1Database("DB");
    for (const migration of ["0000_groovy_boomerang", "0001_brief_pixie", "0002_sour_tigra", "0003_catalog_diagnostics", "0008_content_studio", "0013_adorable_moira_mactaggert"]) {
      const sql = await readFile(new URL(`../drizzle/${migration}.sql`, import.meta.url), "utf8");
      for (const statement of sql.split("--> statement-breakpoint").map(line => line.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
    const token = await createSignedValue({ email: "owner@example.test", sub: "fixture-admin", provider: "google",
      name: "Test Admin", exp: Math.floor(Date.now()/1000) + 600 }, secret);
    const headers = { Origin: origin, Cookie: `${ADMIN_SESSION_COOKIE}=${token}`, "Content-Type": "application/json" };
    const supplierId = 95001;
    for (const world of ["vacations", "events"]) {
      const generation = `old-${world}`;
      const previousDate = new Date(Date.now() - 600_000).toISOString();
      await db.prepare("INSERT INTO supplier_catalog_runs (id,world,source,status,started_at) VALUES (?,?,'fixture','accepted',?)")
        .bind(generation, world, previousDate).run();
      await db.prepare("INSERT INTO supplier_catalog_state (world,active_run_id,active_count,accepted_at) VALUES (?,?,2,?)")
        .bind(world, generation, previousDate).run();
      for (const [id, name] of [[supplierId, "Old place"], [95002, "Other place"]]) {
        await db.prepare("INSERT INTO supplier_catalog_entries (id,run_id,world,supplier_id,summary_json,detail_json) VALUES (?,?,?,?,?,?)")
          .bind(`${world}-${id}`, generation, world, id, JSON.stringify({supplierId:id,name,world,slug:`${world === "events" ? "event" : "vacation"}-${id}`,location:"City",area:"Area",images:["/api/vii/media/qa-fixture.jpg"],description:"",features:[],eventTypes:[],searchFilterIds:[],audiences:[],badges:[]}),
            JSON.stringify({name,images:["/api/vii/media/qa-fixture.jpg"],rooms:[]})).run();
      }
      const api = `${origin}/api/admin/catalog-sync`;
      const response = await runtime.dispatchFetch(api, { method: "POST", headers, body: JSON.stringify({world,supplierId}) });
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.equal(result.status, "accepted");
      const detail = await runtime.dispatchFetch(`${origin}/api/catalog?world=${world}&id=${supplierId}`).then(r => r.json());
      const search = await runtime.dispatchFetch(`${origin}/api/catalog?world=${world}&view=search`).then(r => r.json());
      assert.equal(detail.entry.summary.name, "Updated place");
      assert.equal(detail.source, "runtime");
      assert.equal(detail.entry.detail.policy.remarks, "Updated policy");
      assert.equal(search.source, "runtime");
      assert.equal(search.entries.find(row => row.supplierId === supplierId).summary.name, "Updated place");
      assert.equal(search.entries.find(row => row.supplierId === 95002).summary.name, "Other place");
      const active = await db.prepare("SELECT active_run_id,accepted_at FROM supplier_catalog_state WHERE world=?").bind(world).first();
      assert.deepEqual(active, {active_run_id:generation,accepted_at:previousDate});
      const related = await db.prepare("SELECT COUNT(*) as total FROM supplier_catalog_entries WHERE run_id=?").bind(result.id).first();
      assert.equal(related.total, 0);
    }
    const observed = await runtime.dispatchFetch(origin).then(r => r.json());
    assert.equal(observed.siblingRequests, 0);
  } finally { await runtime.dispose(); }
});

