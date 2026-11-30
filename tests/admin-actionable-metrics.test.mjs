import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("content queue filters by inclusive Israel date, demand and status", async () => {
  const { filterContentQueue, contentQueueRangeError } = await import("../app/lib/admin-content-queue-filters.ts");
  const items = [
    { title: "נופש בצפון", location: "צפון", world: "vacation", status: "pending", searches: 4, firstSeenAt: "2026-11-01T08:00:00Z", lastSeenAt: "2026-11-14T08:00:00Z" },
    { title: "ספא במרכז", location: "מרכז", world: "spa", status: "review", searches: 12, firstSeenAt: "2026-11-02T08:00:00Z", lastSeenAt: "2026-11-13T22:30:00Z" },
  ];
  const result = filterContentQueue(items, { query: "ספא", status: "review", world: "spa", from: "2026-11-14", to: "2026-11-14", minSearches: "12", maxSearches: "12" }, { vacation: "נופש", spa: "ספא" });
  assert.equal(result.length, 1);
  assert.equal(result[0].title, "ספא במרכז");
  assert.match(contentQueueRangeError({ minSearches: "20", maxSearches: "5", from: "", to: "" }), /המינימלית/);
});

test("admin numbers link to their natural work queues", async () => {
  const highlights = await readFile(new URL("app/admin/admin-highlight-board.tsx", root), "utf8");
  const searchPages = await readFile(new URL("app/admin/search-pages/page.tsx", root), "utf8");
  const queueModel = await readFile(new URL("app/lib/admin-content-queue.ts", root), "utf8");
  assert.match(highlights, /pending_pages[\s\S]*href: "\/admin\/content-queue"/);
  assert.match(searchPages, /status=active/);
  assert.match(searchPages, /status=existing/);
  assert.match(queueModel, /firstSeenAt: item\.firstSeenAt, lastSeenAt: item\.lastSeenAt/);
});

test("approval queue identifies approved north intent and names actionable missing fields", async () => {
  const { contentQueueItem } = await import("../app/lib/admin-content-queue.ts");
  const north = {
    id: "north", title: "מקומות נופש בצפון", world: "vacation", locale: "he", location: "צפון",
    status: "pending", slug: "north-08a7a71d", canonicalPath: "/search/vacations/north-08a7a71d",
    sourcePath: "/vacations/north", existingApprovedPath: "/vacations/north",
    metaTitle: "מקומות נופש בצפון", metaDescription: "", h1: "מקומות נופש בצפון",
    summary: "בחרו מקום נופש בצפון לפי מיקום והרכב האורחים.", body: "",
  };
  const existing = contentQueueItem(north);
  assert.equal(existing.pageKind, "existing_enrichment");
  assert.equal(existing.publicPath, "/vacations/north");
  assert.equal(existing.proposedPath, null);
  assert.equal(existing.sourcePath, null);
  assert.deepEqual(existing.missing.map(({ field }) => field), ["metaDescription"]);
  assert.equal(existing.editHref, "/admin/search-pages?id=north&tab=seo");

  const proposal = contentQueueItem({ ...north, existingApprovedPath: null, origin: "managed" });
  assert.equal(proposal.pageKind, "new_proposal");
  assert.equal(proposal.publicPath, null);
  assert.equal(proposal.proposedPath, "/search/vacations/north-08a7a71d");
  assert.deepEqual(proposal.missing.map(({ field }) => field), ["body", "metaDescription"]);
  assert.equal(proposal.editHref, "/admin/search-pages?id=north&tab=content");
  assert.equal(contentQueueItem({ ...north, existingApprovedPath: null, slug: "invalid URL" }).proposedPath, null);
  assert.equal(contentQueueItem({ ...north, existingApprovedPath: null, publishedPath: null, world: "unknown" }).proposedPath, null);
  assert.equal(contentQueueItem({ ...north, existingApprovedPath: null, publishedPath: null, locale: "unknown" }).proposedPath, null);
});
