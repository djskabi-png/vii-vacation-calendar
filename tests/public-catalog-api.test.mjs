import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { catalogResponse } from "../app/api/catalog/route.ts";

function request(query) {
  return new Request(`https://vii.spaplus.co/api/catalog?${query}`);
}

test("serves a clearly identified bundled catalog before runtime publication", async () => {
  const response = await catalogResponse(request("world=vacations"), null);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.source, "bundled-fallback");
  assert.ok(body.entries.length > 500);
  assert.equal(body.entries.some((entry) => entry.summary?.name === "המתחם הקטלני של רועי"), false);
  assert.equal(body.entries[0].summary.world, "vacations");
});

test("serves the accepted bundled event snapshot when an active run has no materialized rows", async () => {
  const db = { prepare() { return {
    bind() { return this; },
    async first() { return { activeRunId: "incomplete-event-run", activeCount: 1, acceptedAt: "2026-10-27T00:00:00Z" }; },
    async all() { return { results: [] }; },
  }; } };
  const response = await catalogResponse(request("world=events&view=search"), db);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.source, "bundled-fallback");
  assert.ok(body.entries.length > 0);
});

test("serves the accepted bundled spa snapshot when its runtime generation is unreadable", async () => {
  const db = { prepare() { return {
    bind() { return this; },
    async first() { throw new Error("runtime temporarily unavailable"); },
  }; } };
  const response = await catalogResponse(request("world=spa"), db);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.source, "bundled-fallback");
  assert.ok(body.entries.length > 100);
  assert.ok(body.entries.every((entry) => entry.summary?.id && entry.summary?.title));
});

test("does not resurrect a removed place from the bundled fallback", async () => {
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          return sql.includes("FROM supplier_catalog_state WHERE world")
            ? { activeRunId: "published-run", activeCount: 1, acceptedAt: "2026-10-12T12:00:00Z" }
            : null;
        },
      };
    },
  };
  const response = await catalogResponse(request("world=vacations&id=1"), db);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "not_found");
});

test("rejects invalid identifiers without querying a supplier or database", async () => {
  assert.equal((await catalogResponse(request("world=unknown"), null)).status, 400);
  assert.equal((await catalogResponse(request("world=spa&id=not-a-number"), null)).status, 400);
  assert.equal((await catalogResponse(request("world=spa&view=lookup&id=6"), null)).status, 400);
});

test("serves compact named-place lookup for all four published worlds", async () => {
  for (const [world, prefix] of [["vacations", "/business?id=vacation-"], ["events", "/events/place/event-"],
    ["rooms", "/discover/place/hourly-"], ["spa", "/discover/place/spa-"]]) {
    const response = await catalogResponse(request(`world=${world}&view=lookup`), null);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.ok(body.places.length > 0);
    assert.ok(body.places.some((place) => place.href.startsWith(prefix)));
    assert.ok(body.places.every((place) => place.id && place.name && !Object.hasOwn(place, "images")));
    const full = await (await catalogResponse(request(`world=${world}`), null)).text();
    assert.ok(JSON.stringify(body).length < full.length * 0.5);
  }
});

test("rooms catalog quarantines only the known mismatched summary in list and id responses", async () => {
  const list = await (await catalogResponse(request("world=rooms"), null)).json();
  const sunset = list.entries.find((entry) => entry.supplierId === 1181);
  const hidden = list.entries.find((entry) => entry.summary?.name === "שדה נסתר");
  assert.equal(sunset.summary.description, "");
  assert.match(hidden.summary.description, /שדה נסתר בתל מונד/);
  const detail = await (await catalogResponse(request("world=rooms&id=1181"), null)).json();
  assert.equal(detail.entry.summary.description, "");
});

test("accepted runtime rooms are projected without mutating stored source or losing future corrected text", async () => {
  const bundled = JSON.parse(await readFile(new URL("../app/data/sergey-hourly-catalog.json", import.meta.url), "utf8"));
  const summary = structuredClone(bundled.places.find((place) => place.id === "hourly-1181"));
  const sourceDescription = summary.description;
  const db = { prepare(sql) { return {
    bind() { return this; },
    async first() { return !sql.includes("JOIN")
      ? { activeRunId: "accepted-rooms", activeCount: 1, acceptedAt: "2026-10-17T12:00:00Z" }
      : { supplierId: 1181, summaryJson: JSON.stringify(summary), detailJson: null, acceptedAt: "2026-10-17T12:00:00Z" }; },
    async all() { return { results: [{ supplierId: 1181, summaryJson: JSON.stringify(summary) }] }; },
  }; } };
  const list = await (await catalogResponse(request("world=rooms"), db)).json();
  assert.equal(list.source, "runtime");
  assert.equal(list.entries[0].summary.description, "");
  const detail = await (await catalogResponse(request("world=rooms&id=1181"), db)).json();
  assert.equal(detail.source, "runtime");
  assert.equal(detail.entry.summary.description, "");
  assert.equal(summary.description, sourceDescription);
  summary.description = "תיאור מתוקן של שקיעה בזכרון";
  const corrected = await (await catalogResponse(request("world=rooms&id=1181"), db)).json();
  assert.equal(corrected.entry.summary.description, summary.description);
});

test("named-place lookup uses only the accepted D1 generation", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT, active_count INTEGER, accepted_at TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT, detail_json TEXT);`);
    const acceptedAt = "2026-10-12T12:00:00Z";
    const state = sqlite.prepare("INSERT INTO supplier_catalog_state VALUES (?,?,?,?)");
    const entry = sqlite.prepare("INSERT INTO supplier_catalog_entries VALUES (?,?,?,?,?)");
    const queries = [];
    const db = {
      prepare(sql) {
        queries.push(sql);
        return { bind(...args) {
          return { async all() { return { results: sqlite.prepare(sql).all(...args) }; } };
        } };
      },
    };
    const examples = [
      ["vacations", { slug: "vacation-9999" }, "/business?id=vacation-9999"],
      ["events", { slug: "event-9999", sourcePropertySlug: "vacation-123" }, "/business?id=vacation-123&mode=events"],
      ["rooms", { id: "hourly-9999" }, "/discover/place/hourly-9999"],
    ];
    for (const [world, identity, href] of examples) {
      state.run(world, "accepted", 2, acceptedAt);
      const summary = { ...identity, name: "מקום חדש", location: "חיפה", area: "חיפה", images: ["gallery.jpg"] };
      entry.run(world, "accepted", 9999, JSON.stringify(summary), "{}");
      entry.run(world, "old", 9998, JSON.stringify({ ...summary, name: "מקום ישן" }), "{}");
      entry.run(world, "accepted", 9997, JSON.stringify({ ...summary, name: "test9997" }), "{}");
      const before = queries.length;
      const response = await catalogResponse(request(`world=${world}&view=lookup`), db);
      const body = await response.json();
      assert.equal(body.source, "runtime");
      assert.equal(body.fetchedAt, acceptedAt);
      assert.deepEqual(body.places.map(place => [place.name, place.href]), [["מקום חדש", href]]);
      assert.equal(queries.length - before, 1);
      assert.doesNotMatch(queries.at(-1), /detail_json|summary_json AS/);
    }
    sqlite.prepare("UPDATE supplier_catalog_state SET active_count=3 WHERE world='vacations'").run();
    const fallback = await (await catalogResponse(request("world=vacations&view=lookup"), db)).json();
    assert.equal(fallback.source, "bundled-fallback");
    assert.ok(!fallback.places.some(place => place.id === "vacation-9999"));
  } finally { sqlite.close(); }
});

test("runtime fixture rows stay out of list, lookup, search, and direct detail responses", async () => {
  const fixture = { slug: "vacation-389", supplierId: 389, world: "vacations", name: "המתחם הקטלני של רועי", location: "ראשון לציון", area: "מרכז", contact: { phone: "050-1234567" } };
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("JOIN")) return { supplierId: 389, summaryJson: JSON.stringify(fixture), detailJson: JSON.stringify({}), acceptedAt: "2026-10-12T12:00:00Z" };
          if (sql.includes("supplier_catalog_state")) return { activeRunId: "accepted", activeCount: 1, acceptedAt: "2026-10-12T12:00:00Z" };
          return null;
        },
        async all() {
          return { results: [sql.includes("AS sourcePropertySlug")
            ? { supplierId: 389, activeRunId: "accepted", activeCount: 1, ...fixture }
            : { supplierId: 389, summaryJson: JSON.stringify(fixture) }] };
        },
      };
    },
  };
  for (const query of ["world=vacations", "world=vacations&view=lookup", "world=vacations&view=search"]) {
    const response = await catalogResponse(request(query), db);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal((body.entries || body.places).length, 0);
  }
  assert.equal((await catalogResponse(request("world=vacations&id=389"), db)).status, 404);
});

test("search paints bounded snapshots and replaces them with the accepted catalog", async () => {
  const root = new URL("../", import.meta.url);
  const [hook, vacation, events, recommendations, vacationLayout, eventLayout] = await Promise.all([
    readFile(new URL("app/lib/use-published-catalog.ts", root), "utf8"),
    readFile(new URL("app/search/page.tsx", root), "utf8"),
    readFile(new URL("app/events/search/page.tsx", root), "utf8"),
    readFile(new URL("app/components/search-after-results.tsx", root), "utf8"),
    readFile(new URL("app/search/layout.tsx", root), "utf8"),
    readFile(new URL("app/events/search/layout.tsx", root), "utf8"),
  ]);
  // Exact initialization and hydration behavior are executed by the published
  // catalog hook tests. Keep this family wiring guard independent of syntax.
  assert.match(hook, /usePublishedCatalogSeed\(world\)/);
  assert.match(hook, /peekFreshPublishedSearchCatalog\(world\)/);
  assert.match(hook, /if \(\(seed === null \|\| !seedComplete\) && !browserCatalog && !visibleSpaCards\) void load\(\)/);
  assert.match(hook, /visibilitychange/);
  assert.match(vacationLayout, /bundledPublicCatalogSummaries<Property>\("vacations"\)/);
  assert.match(eventLayout, /serverPublicSearchCatalog<EventPlace>\("events"\)/);
  assert.match(vacationLayout, /complete=\{false\}/);
  assert.match(eventLayout, /entries=\{entries\} complete/);
  assert.match(hook, /if \(!hasAcceptedContent\.current\) setItems\(\[\]\);\s*setError\(!hasAcceptedContent\.current\)/);
  assert.match(hook, /hasAcceptedContent\.current = true/);
  assert.match(hook, /requestIdleCallback/);
  assert.match(vacation, /!resultsPending && !onlineOnly && undatedSearch && !catalogError && \(mapOpen && mapVisibleIds \? displayedResults\.length === 0 : resultSet\.length === 0\)/);
  assert.match(events, /!catalogLoading && !catalogError && displayed\.length === 0/);
  assert.match(vacation, /inventory=\{properties\}/);
  assert.match(events, /inventory=\{eventPlaces\}/);
  assert.doesNotMatch(recommendations, /import \{ eventPlaces, properties \}/);
});
