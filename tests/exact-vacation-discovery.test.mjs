import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { exactVacationDiscoveryBody, exactVacationDiscoveryKey } from "../app/lib/exact-vacation-discovery.ts";
import { exactVacationDiscoveryResponse } from "../worker/exact-vacation-discovery.ts";

const from = "2026-12-09";
const till = "2026-12-11";
const rooms = [{ adults: 2 }, { adults: 1, children: 1, infants: 1 }];
const body = exactVacationDiscoveryBody(from, till, 4, rooms);
const url = "https://vii.spaplus.co/api/vii/live-search";
const request = (value = body, headers = {}) => new Request(url, { method: "POST", body: value, headers });
const hex = key => createHash("sha256").update(JSON.stringify(["discovery", 2, key])).digest("hex");

function database(age, expected, payload = { results: [], checkedAt: null }) {
  let reads = 0;
  return { get reads() { return reads; }, prepare(sql) {
    assert.match(sql, /^SELECT payload,/);
    return { bind(key) { return { async first() {
      reads++;
      if (key !== expected) return null;
      const checked_at = Date.now() - age;
      return { payload: JSON.stringify(payload), checked_at, stale_until: checked_at + 30 * 60_000, retry_after: 0, lease_until: 0 };
    } }; } };
  } };
}

test("direct exact discovery reuses the existing persisted cache key and leaves the request readable", async () => {
  const key = ["dated-search", "vacations", from, till, 4, rooms, null];
  assert.deepEqual(exactVacationDiscoveryKey(JSON.parse(body)), key);
  const db = database(1000, hex(key));
  const input = request();
  const response = await exactVacationDiscoveryResponse(input, db);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vii-discovery-cache"), "fresh");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("server-timing"), /vii-exact-snapshot;dur=/);
  assert.deepEqual((await response.json()).results, []);
  assert.equal(await input.text(), body);
  assert.equal(db.reads, 1);
});

test("stale, missing, malformed and different party snapshots fall back to the existing handler", async () => {
  const key = hex(exactVacationDiscoveryKey(JSON.parse(body)));
  for (const db of [database(70_000, key), database(1000, "other"), database(1000, key, { error: "invalid" })]) {
    assert.equal(await exactVacationDiscoveryResponse(request(), db), null);
  }
  const db = database(1000, key);
  const anotherParty = exactVacationDiscoveryBody(from, till, 4, [{ adults: 3, children: 1, infants: 1 }]);
  assert.equal(await exactVacationDiscoveryResponse(request(anotherParty), db), null);
});

test("booking, event, flexible, invalid and cross-origin bodies cannot reach the fast snapshot read", async () => {
  const db = database(1000, hex(exactVacationDiscoveryKey(JSON.parse(body))));
  for (const change of [
    { discoverySearch: false }, { world: "events" }, { candidates: [{ from, till }] }, { to: from, till: from },
    { guests: 5 }, { rooms: [{ adults: 4.5 }] }, { includePlaces: true }, { region: "north" },
  ]) {
    assert.equal(await exactVacationDiscoveryResponse(request(JSON.stringify({ ...JSON.parse(body), ...change })), db), null);
  }
  assert.equal(await exactVacationDiscoveryResponse(request(body, { origin: "https://example.com" }), db), null);
  assert.equal(await exactVacationDiscoveryResponse(request(" ".repeat(9000) + body), db), null);
  assert.equal(db.reads, 0);
});

test("the built Worker returns a D1 hit before application dispatch", async () => {
  const { default: worker } = await import("../dist/server/index.js");
  const db = database(1000, hex(exactVacationDiscoveryKey(JSON.parse(body))));
  const response = await worker.fetch(request(body, { "x-vii-exact-discovery": "1" }), {
    DB: db,
    VII_COLOCATED_EDGE: "1",
  }, { waitUntil(promise) { void promise.catch(() => {}); }, passThroughOnException() {} });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vii-data-origin"), "cloudflare-d1");
  assert.match(response.headers.get("server-timing"), /vii-exact-snapshot/);
  assert.doesNotMatch(response.headers.get("server-timing"), /vii-app-load/);
  assert.equal(db.reads, 1);
});
