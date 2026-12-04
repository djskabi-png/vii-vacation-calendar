import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../drizzle/0009_discovery_offer_cache.sql", import.meta.url), "utf8"));
  sqlite.exec(readFileSync(new URL("../drizzle/0015_home_discovery_retention.sql", import.meta.url), "utf8"));
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ success: true, results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  });
  const db = { prepare: statement, batch: entries => Promise.all(entries.map(entry => entry.run())) };
  const worlds = { spa: true, vacation: false, events: false };
  const now = new Date("2026-12-03T10:00:00Z");
  const date = "2026-12-03";
  let imports = 0;
  let fail = false;
  let available = 3;
  let visible = true;
  const load = createSourceLoader({
    "./world-availability.ts": { readWorldAvailability: async () => worlds },
    "./home-display-settings.ts": { readHomeDisplaySettings: async () => ({ periods: [] }), applyHolidayDisplaySettings: () => [] },
    "./discovery-holidays.ts": { readDiscoveryHolidays: async () => [], getDiscoveryHolidays: async () => [] },
    "./spa-availability.ts": { readSpaAvailability: async () => {
      imports++;
      if (fail) throw new Error("supplier_offline");
      return [{ siteID: 7, date, available }];
    } },
    "./home-spa-snapshot.ts": { readHomeSpaOffers: async () => imports && available && visible ? { days: [date] } : null },
    "./vii-supplier-token.ts": { supplierToken: () => assert.fail("Disabled worlds must not access supplier tokens") },
    "vinext/shims/request-context": { getRequestExecutionContext: () => null },
  });
  return {
    ...load("app/lib/home-slider-sync.ts"), sqlite, db, now, worlds,
    setUnavailable: () => { fail = true; },
    hidePublicCards: () => { visible = false; },
    setVerifiedEmpty: () => { fail = false; available = 0; },
    get imports() { return imports; },
  };
}

test("background, manual and recovery share a durable source and preserve empty, failed and missing separately", async () => {
  const caseData = fixture();
  const { setHomeSliderSync, readHomeSliderSync, runHomeSliderSync, db, now } = caseData;
  const dateNow = Date.now;
  let stamp = now.getTime();
  Date.now = () => stamp;
  try {
    const row = async id => (await readHomeSliderSync(db, new Date(stamp))).rows.find(item => item.id === id);
    assert.equal((await row("spa:0")).state, "missing");
    const receipts = await Promise.all([runHomeSliderSync(db, now), runHomeSliderSync(db, now)]);
    assert.equal(receipts.reduce((total, receipt) => total + receipt.refreshed, 0), 1);
    assert.equal(caseData.imports, 1);
    assert.equal((await row("spa:0")).count, 1);
    caseData.hidePublicCards();
    assert.equal((await row("spa:0")).state, "filtered");
    assert.equal((await row("spa:0")).visible, false);
    assert.equal((await row("spa:1")).state, "missing");
    assert.equal((await row("event:lastminute")).state, "disabled");
    assert.equal(await setHomeSliderSync(db, "spa:0", 60, false, now), false);
    assert.equal(await setHomeSliderSync(db, "spa:0", 15, false, now), true);
    assert.equal((await row("spa:0")).interval, 15);
    assert.equal((await row("spa:0")).effectiveInterval, 5);
    assert.equal((await runHomeSliderSync(db, now)).refreshed, 0);
    assert.equal(caseData.imports, 1);

    stamp += 100;
    caseData.setUnavailable();
    assert.equal(await setHomeSliderSync(db, "spa:0", null, true, new Date(stamp)), true);
    await Promise.all([runHomeSliderSync(db, new Date(stamp), { only: "spa:0" }), runHomeSliderSync(db, new Date(stamp))]);
    assert.equal(caseData.imports, 2);
    assert.equal((await row("spa:0")).state, "failed");
    assert.equal((await row("spa:0")).failedAt, stamp);
    assert.equal((await row("spa:0")).pending, true);
    assert.equal((await row("spa:0")).checkedAt, now.getTime());
    assert.equal((await runHomeSliderSync(db, new Date(stamp))).refreshed, 0);
    assert.equal(caseData.imports, 2);

    stamp += 120_100;
    caseData.setVerifiedEmpty();
    assert.equal((await runHomeSliderSync(db, new Date(stamp))).refreshed, 1);
    const recovered = await row("spa:0");
    assert.equal(recovered.state, "empty");
    assert.equal(recovered.count, 0);
    assert.equal(recovered.failedAt, null);
    assert.equal(recovered.pending, false);
    assert.equal(recovered.checkedAt, stamp);
    assert.equal(caseData.imports, 3);
  } finally {
    Date.now = dateNow;
    caseData.sqlite.close();
  }
});

test("the management API requires same-origin edit authorization for a manual pull", async () => {
  let allow = false;
  const calls = [];
  const load = createSourceLoader({
    "../../../lib/admin-session.ts": { authorizedAdminSession: async () => allow ? { email: "admin@example.test" } : null },
    "../../../lib/runtime-database.ts": { requiredRuntimeDatabase: async () => ({}) },
    "../../../lib/home-slider-sync.ts": {
      readHomeSliderSync: async () => ({ rows: [] }),
      setHomeSliderSync: async (_db, ...args) => { calls.push(args); return true; },
      runHomeSliderSync: async (_db, _now, target) => { calls.push(target); },
    },
    "vinext/shims/request-context": { getRequestExecutionContext: () => null },
  });
  const url = "https://qa.example/api/admin/home-slider-sync";
  const { GET, POST } = load("app/api/admin/home-slider-sync/route.ts");
  const request = (origin = "https://qa.example") => new Request(url, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "refresh", id: "spa:0" }),
  });
  assert.equal((await GET(new Request(url))).status, 403);
  assert.equal((await POST(request())).status, 403);
  allow = true;
  assert.equal((await POST(request("https://elsewhere.example"))).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await POST(request())).status, 202);
  assert.deepEqual(calls, [["spa:0", null, true], { only: "spa:0" }]);
  assert.equal((await GET(new Request(url))).headers.get("Cache-Control"), "private, no-store");
});
