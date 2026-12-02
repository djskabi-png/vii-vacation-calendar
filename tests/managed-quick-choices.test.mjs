import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { adminRouteAllowed } from "../app/lib/admin-permissions.ts";
import { ADMIN_SESSION_COOKIE, createSignedValue } from "../app/lib/google-auth.ts";
import { QUICK_DESTINATIONS } from "../app/lib/destination-picker.ts";
import { builtInQuickDestination, defaultQuickChoices, parseQuickChoices, quickChoiceWorlds } from "../app/lib/quick-choices.ts";

const require = createRequire(createRequire(import.meta.url).resolve("wrangler"));
const { Miniflare } = require("miniflare");
const { buildSync } = require("esbuild");
const origin = "https://vii-quick-choices.example.test";
const owner = "owner@example.test";
const viewer = "viewer@example.test";
const secret = "fixture-only-quick-choice-signing-key-vii";
const adminPath = "/api/admin/quick-choices";
const publicPath = "/api/vii/quick-choices";

test("quick-choice defaults preserve every original route intent and URL validation accepts only usable links", () => {
  const defaults = defaultQuickChoices();
  assert.deepEqual(defaults.map(row => row.label), ["קרוב אליי", ...QUICK_DESTINATIONS]);
  assert.deepEqual(defaults.slice(1).map(row => builtInQuickDestination(row.id)), QUICK_DESTINATIONS);
  assert.deepEqual(defaults.map(row => row.icon), ["nearby", "country", "district", "district", "district", "area", "area"]);
  assert(defaults.every(row => !row.href && row.state === "active"));
  assert.deepEqual(parseQuickChoices(defaults), defaults);
  const custom = { id: "custom", label: "קיצור", icon: "star", href: "/vacations/north", state: "active" };
  assert.deepEqual(parseQuickChoices([custom]), [custom]);
  assert.equal(parseQuickChoices([{ ...custom, href: "https://vii.spaplus.co/vacations/north?guests=3" }])[0].href, "/vacations/north?guests=3");
  assert.equal(parseQuickChoices([{ ...custom, href: "https://example.test/sale" }])[0].href, "https://example.test/sale");
  for (const href of ["", "//example.test/", "http://example.test", "/admin", "/en/api/admin/quick-choices"]) {
    assert.equal(parseQuickChoices([{ ...custom, href }]), null, href);
  }
  assert.equal(parseQuickChoices([custom, custom]), null);
  assert.equal(adminRouteAllowed({ fullAccess: false, manageUsers: false, permissions: { content: "view" } }, adminPath, "POST"), false);
});

test("the actual admin and public Worker routes preserve the original lists and enforce independent saved world revisions", { timeout: 25000 }, async () => {
  const entry = [
    'import { GET as admin, POST as save } from "./app/api/admin/quick-choices/route.ts";',
    'import { GET as published } from "./app/api/vii/quick-choices/route.ts";',
    'import { ensureAdminGrantSchema, saveAdminGrant } from "./app/lib/admin-grants.ts";',
    'export default { async fetch(request, env) {',
    '  const path = new URL(request.url).pathname;',
    '  if (path === "/fixture-viewer") {',
    '    await ensureAdminGrantSchema(env.DB);',
    '    await saveAdminGrant(env.DB, { email: "viewer@example.test", name:"Viewer", permissions:{content:"view"}, active:true, manageUsers:false, version:0, confirmed:true }, "owner@example.test");',
    '    return Response.json({ seeded: true });',
    '  }',
    '  if (path === "/api/admin/quick-choices") return request.method === "POST" ? save(request) : admin(request);',
    '  return published();',
    '}};',
  ].join("\n");
  const bundle = buildSync({ stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" },
    bundle: true, write: false, format: "esm", target: "es2022", external: ["cloudflare:*", "node:*"] });
  const runtime = new Miniflare({ modules: [{ type: "ESModule", path: "quick-choices-fixture.mjs", contents: bundle.outputFiles[0].text }], compatibilityDate: "2026-05-22",
    compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], bindings: { VII_AUTH_SECRET: secret, VII_ADMIN_EMAILS: owner, VII_ACCESS_MANAGER_EMAILS: owner } });
  const cookie = async email => ADMIN_SESSION_COOKIE + "=" + await createSignedValue({
    sub: "google:" + email, email, name: "Fixture", provider: "google", exp: Math.floor(Date.now() / 1000) + 300,
  }, secret);
  try {
    const headers = { Cookie: await cookie(owner), Origin: origin, "Content-Type": "application/json" };
    const adminGet = () => runtime.dispatchFetch(origin + adminPath, { headers });
    const publicGet = () => runtime.dispatchFetch(origin + publicPath).then(response => response.json());
    const post = (body, requestHeaders = headers) => runtime.dispatchFetch(origin + adminPath, { method: "POST", headers: requestHeaders, body: JSON.stringify(body) });
    assert.equal((await runtime.dispatchFetch(origin + adminPath)).status, 403);
    assert.equal((await post({ world: "spa" }, { ...headers, Origin: "https://other.example.test" })).status, 403);
    assert.equal((await runtime.dispatchFetch(origin + "/fixture-viewer")).status, 200);
    const readOnly = { ...headers, Cookie: await cookie(viewer) };
    assert.equal((await runtime.dispatchFetch(origin + adminPath, { headers: readOnly })).status, 200);
    assert.equal((await post({ world: "spa", revision: 0, choices: [] }, readOnly)).status, 403);

    const { worlds } = await (await adminGet()).json();
    for (const world of quickChoiceWorlds) assert.deepEqual(worlds[world], { revision: 0, choices: defaultQuickChoices() });
    assert.deepEqual((await publicGet()).worlds.spa, defaultQuickChoices());

    const spa = worlds.spa.choices;
    spa[1] = { ...spa[1], state: "paused" };
    spa[2] = { ...spa[2], state: "archived" };
    spa[3] = { ...spa[3], label: "קיצור ספא", icon: "star", href: "/spas/spa-day" };
    const [firstSave, staleSave] = await Promise.all([
      post({ world: "spa", revision: 0, choices: spa }),
      post({ world: "spa", revision: 0, choices: defaultQuickChoices() }),
    ]);
    assert.deepEqual([firstSave.status, staleSave.status].sort(), [200, 409]);
    const savedBody = await (firstSave.status === 200 ? firstSave : staleSave).json();
    assert.equal(savedBody.revision, 1);
    if (firstSave.status !== 200) assert.equal((await post({ world: "spa", revision: 1, choices: spa })).status, 200);
    const reloaded = (await (await adminGet()).json()).worlds;
    assert.deepEqual(reloaded.spa.choices, spa);
    assert.deepEqual((await publicGet()).worlds.spa, spa.filter(row => row.state === "active"));
    for (const world of ["vacation", "events", "hourly"]) assert.deepEqual(reloaded[world], { revision: 0, choices: defaultQuickChoices() });
    assert.equal((await post({ world: "spa", revision: reloaded.spa.revision, choices: [] })).status, 200);
    assert.deepEqual((await publicGet()).worlds.spa, []);

    const database = await runtime.getD1Database("DB");
    const seedCount = await database.prepare("SELECT count(*) AS count FROM vii_search_quick_choices").first();
    assert.equal(seedCount.count, 4);
  } finally {
    await runtime.dispose();
  }
});
