import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";

const requireFromWrangler = createRequire(createRequire(import.meta.url).resolve("wrangler"));
const { Miniflare } = requireFromWrangler("miniflare");
const { buildSync } = requireFromWrangler("esbuild");

const origin = "https://vii-catalog.example.test";
const current = 95001;
const retired = 95002;
const room = 95101;
const from = "2027-01-12";
const till = "2027-01-13";
const reference = "VII-catalog-cutover-fixture";
const guest = { firstName: "Fixture", lastName: "Guest", phone: "0501111111", email: "fixture@example.test", remarks: "" };

test("Workers login, public search, detail and booking honor the active catalog generation", async () => {
  const entry = `
    import { GET as login } from './app/api/auth/google/route.ts';
    import { GET as callback } from './app/api/auth/google/callback/route.ts';
    import { GET as session } from './app/api/auth/session/route.ts';
    import { catalogResponse } from './app/api/catalog/route.ts';
    import { POST as book } from './app/api/vii/booking/route.ts';
    let writes = 0;
    const summary = { siteID: ${current}, from: '${from}', till: '${till}', nights: 1,
      currency: 'ILS', rooms: [{ roomID: ${room}, pax: { adults: 2 } }], totals: { total: 100 } };
    const confirmed = { partnerRef: '${reference}', status: 'confirmed', bookingID: 77,
      guest: ${JSON.stringify(guest)}, summary };
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') {
        if (init.body.get('code') !== 'fixture-code' || init.body.get('redirect_uri') !== '${origin}/api/auth/google/callback') return new Response(null, { status: 400 });
        return Response.json({ access_token: 'synthetic-google-access' });
      }
      if (url.origin === 'https://openidconnect.googleapis.com' && url.pathname === '/v1/userinfo') {
        if (init.headers.Authorization !== 'Bearer synthetic-google-access') return new Response(null, { status: 401 });
        return Response.json({ sub: 'fixture-google-id', name: 'Fixture Guest', email: 'fixture@example.test', email_verified: true });
      }
      if (url.origin === 'https://bizonline.co.il') {
        if (url.pathname.endsWith('/vacations/search')) {
          return Response.json({ sites: [{ siteID: ${current}, available: true, cheapest: summary }] });
        }
        if (url.pathname.endsWith('/vacations/${current}/vacancy')) return Response.json({ available: true, onlineBooking: true, summary });
        if (url.pathname.endsWith('/vacations/${current}/booking')) {
          if (init.method === 'GET') return writes ? Response.json(confirmed) : new Response(null, { status: 404 });
          writes++;
          return Response.json(confirmed, { status: 201 });
        }
      }
      throw new Error('Unexpected external request in fixture: ' + url.origin + url.pathname);
    };
    export default { fetch(request, env) {
      switch(new URL(request.url).pathname) {
        case '/api/auth/google': return login(request);
        case '/api/auth/google/callback': return callback(request);
        case '/api/auth/session': return session(request);
        case '/api/catalog': return catalogResponse(request, env.DB);
        case '/api/vii/booking': return book(request);
        case '/fixture-writes': return Response.json({ writes });
        default: return new Response(null, { status: 404 });
      }
    }};
  `;
  const { outputFiles } = buildSync({
    stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "cloudflare-catalog-cutover-fixture.ts" },
    bundle: true, write: false, format: "esm", target: "es2022", external: ["cloudflare:*", "node:*"],
  });
  const runtime = new Miniflare({
    modules: [{ type: "ESModule", path: "cloudflare-catalog-cutover-fixture.mjs", contents: outputFiles[0].text }],
    compatibilityDate: "2026-05-15", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"],
    bindings: {
      VII_AUTH_SECRET: "local-synthetic-signing-key-for-catalog-cutover",
      GOOGLE_OAUTH_CLIENT_ID: "synthetic-oauth-client",
      GOOGLE_OAUTH_CLIENT_SECRET: "synthetic-oauth-secret",
      SERGEY_VII_API_TOKEN: "synthetic-booking-provider-token",
    },
  });
  try {
    const db = await runtime.getD1Database("DB");
    for (const migration of ["0000_groovy_boomerang", "0001_brief_pixie", "0002_sour_tigra", "0008_content_studio"]) {
      const sql = await readFile(new URL(`../drizzle/${migration}.sql`, import.meta.url), "utf8");
      for (const statement of sql.split("--> statement-breakpoint").map(line => line.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
    await db.prepare("CREATE TABLE vii_booking_rate (bucket TEXT PRIMARY KEY, attempts INTEGER, hour INTEGER)").run();

    const acceptedAt = new Date().toISOString();
    for (const [generation, id, name] of [["previous", retired, "Retired place"], ["current", current, "New place"]]) {
      await db.prepare("INSERT INTO supplier_catalog_runs (id,world,source,status,started_at) VALUES (?,'vacations','fixture','accepted',?)")
        .bind(generation, acceptedAt).run();
      const place = { supplierId: id, name, world: "vacations", slug: `vacation-${id}`, location: "City", area: "Area",
        images: ["/api/vii/media/fixture.jpg"], description: "", features: [], eventTypes: [], searchFilterIds: [], audiences: [], badges: [] };
      await db.prepare("INSERT INTO supplier_catalog_entries (id,run_id,world,supplier_id,summary_json,detail_json) VALUES (?,?,'vacations',?,?,?)")
        .bind(`vacation-${id}`, generation, id, JSON.stringify(place), JSON.stringify({ name, images: place.images, rooms: [] })).run();
    }
    await db.prepare("INSERT INTO supplier_catalog_state (world,active_run_id,active_count,accepted_at) VALUES ('vacations','current',1,?)")
      .bind(acceptedAt).run();

    const start = await runtime.dispatchFetch(`${origin}/api/auth/google?returnTo=/account`, { redirect: "manual" });
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const nonce = start.headers.getSetCookie()[0].split(";")[0];
    const callbackUrl = `${origin}/api/auth/google/callback?${new URLSearchParams({ state, code: "fixture-code" })}`;
    const rejectedCallback = await runtime.dispatchFetch(callbackUrl, { redirect: "manual" });
    assert.match(rejectedCallback.headers.get("location"), /invalid_state$/);
    const signedIn = await runtime.dispatchFetch(callbackUrl, { redirect: "manual", headers: { Cookie: nonce } });
    assert.equal(signedIn.headers.get("location"), "/account");
    const cookie = signedIn.headers.getSetCookie().find(value => value.startsWith("vii_customer_session=")).split(";")[0];
    const account = await runtime.dispatchFetch(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }).then(response => response.json());
    assert.equal(account.account.email, guest.email);

    const catalog = `${origin}/api/catalog?world=vacations`;
    const search = await runtime.dispatchFetch(`${catalog}&view=search`).then(response => response.json());
    assert.equal(search.source, "runtime");
    assert.deepEqual(search.entries.map(row => row.supplierId), [current]);
    const detail = await runtime.dispatchFetch(`${catalog}&id=${current}`).then(response => response.json());
    assert.equal(detail.entry.summary.name, "New place");
    assert.equal((await runtime.dispatchFetch(`${catalog}&id=${retired}`)).status, 404);

    const submit = siteID => runtime.dispatchFetch(`${origin}/api/vii/booking`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
      body: JSON.stringify({ siteID, roomID: room, from, till, guests: 2, expectedTotal: 100, partnerRef: reference,
        guest, privacyAccepted: true }),
    });
    assert.equal((await submit(retired)).status, 400);
    const booked = await submit(current);
    assert.equal(booked.status, 200);
    assert.equal((await booked.json()).status, "confirmed");
    assert.equal((await (await submit(current)).json()).replay, true);
    assert.deepEqual(await runtime.dispatchFetch(`${origin}/fixture-writes`).then(response => response.json()), { writes: 1 });
    const audit = await db.prepare("SELECT place_id, status FROM vii_booking_audit WHERE id=?").bind(reference).first();
    assert.deepEqual(audit, { place_id: `vacation-${current}`, status: "supplier_accepted" });
  } finally {
    await runtime.dispose();
  }
});
