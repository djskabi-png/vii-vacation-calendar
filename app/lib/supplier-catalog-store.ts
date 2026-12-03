import type { D1Database } from "../../types/cloudflare-runtime";
import { sanitizeCatalogDiagnostics, type CatalogSyncDiagnostics } from "./supplier-catalog-diagnostics.ts";
import { approvedSpaCatalogTransition } from "./spa-catalog-approval.ts";
import type { SupplierDetailProof } from "./supplier-detail-contract.ts";
import { reviewedInactiveTransition, explicitInactiveRemoval, type SourceInventoryProof } from "./reviewed-catalog-inventory.ts";
import { validGalleryFilename } from "./gallery-media-identity.ts";

export type SupplierCatalogWorld = "vacations" | "events" | "rooms" | "spa";

export type SupplierCatalogEntry = {
  supplierId: number;
  summary: unknown;
  detail?: unknown;
  detailProof?: SupplierDetailProof;
};

type RunRow = { status: string };
type CountRow = { count: number };
type StateRow = { activeRunId: string | null; activeCount: number; acceptedAt: string | null; placeRevision?: string | null };
type EntryRow = { supplierId: number; summaryJson: string; detailJson: string | null };
type ArchiveRow = { supplierId: number; world: SupplierCatalogWorld; status: string; summaryJson: string;
  detailJson: string | null; legacyPath: string | null; canonicalPath: string; sourceUrl: string | null;
  statusSource: string; firstSeenAt: string; lastActiveAt: string | null; deactivatedAt: string;
  reactivatedAt: string | null; updatedAt: string };

export type SupplierCatalogArchiveEntry = {
  supplierId: number;
  world: SupplierCatalogWorld;
  status: "inactive" | "active";
  summary: unknown;
  detail: unknown | null;
  legacyPath: string | null;
  canonicalPath: string;
  sourceUrl: string | null;
  statusSource: string;
  firstSeenAt: string;
  lastActiveAt: string | null;
  deactivatedAt: string;
  reactivatedAt: string | null;
  updatedAt: string;
};

const rowLimitBytes = 1_800_000;
import { catalogPlaceRevisionSql } from "../../shared/catalog-place-revision.ts";
export { catalogPlaceRevisionSql, readCatalogPlaceRevision } from "../../shared/catalog-place-revision.ts";
// A single accepted vacation generation can contain hundreds of large detail
// documents. D1 caps the bytes returned by one statement, so the guarded sync
// reader must never request the full generation in one result set.
export const CATALOG_SYNC_READ_PAGE_SIZE = 8;

function validWorld(world: string): world is SupplierCatalogWorld {
  return ["vacations", "events", "rooms", "spa"].includes(world);
}

export function supplierCanonicalPath(world: SupplierCatalogWorld, supplierId: number) {
  if (world === "vacations") return `/business?id=vacation-${supplierId}`;
  if (world === "events") return `/events/place/event-${supplierId}`;
  if (world === "rooms") return `/discover/place/hourly-${supplierId}`;
  return `/discover/place/spa-${supplierId}`;
}

function supplierSourceUrl(entry: SupplierCatalogEntry) {
  const summary = entry.summary as Record<string, unknown>;
  const detail = entry.detail as Record<string, unknown> | null | undefined;
  const value = typeof summary.sourceUrl === "string" ? summary.sourceUrl
    : typeof detail?.sourceUrl === "string" ? detail.sourceUrl : null;
  return value?.trim() || null;
}

function sourcePath(value: string | null) {
  if (!value) return null;
  try { return new URL(value, "https://www.vii.co.il").pathname || null; } catch { return null; }
}

function decodeArchive(row: ArchiveRow): SupplierCatalogArchiveEntry {
  return {
    supplierId: row.supplierId,
    world: row.world,
    status: row.status === "active" ? "active" : "inactive",
    summary: JSON.parse(row.summaryJson),
    detail: row.detailJson ? JSON.parse(row.detailJson) : null,
    legacyPath: row.legacyPath,
    canonicalPath: row.canonicalPath,
    sourceUrl: row.sourceUrl,
    statusSource: row.statusSource,
    firstSeenAt: row.firstSeenAt,
    lastActiveAt: row.lastActiveAt,
    deactivatedAt: row.deactivatedAt,
    reactivatedAt: row.reactivatedAt,
    updatedAt: row.updatedAt,
  };
}

function childIds(world: SupplierCatalogWorld, row: SupplierCatalogEntry) {
  const summary = row.summary as Record<string, unknown>;
  const detail = row.detail as Record<string, unknown> | null | undefined;
  const children = world === "spa" ? summary.packages
    : world === "rooms" ? summary.rooms : detail?.rooms;
  if (children === undefined || children === null) return [];
  if (!Array.isArray(children)) throw new Error("invalid_catalog_child_inventory");
  const ids = children.map((child) => Number(child?.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
  if (new Set(ids).size !== ids.length) throw new Error("duplicate_catalog_child_inventory");
  return ids;
}

function removalWithinGuard(before: number, removed: number, beforeChildren: number, removedChildren: number) {
  return removed <= Math.floor(before * 0.05)
    && removedChildren <= Math.floor(beforeChildren * 0.05);
}

function hasImage(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

export function spaMediaWithinGuard(previous: SupplierCatalogEntry[], candidate: SupplierCatalogEntry[]) {
  const next = new Map(candidate.map((entry) => [entry.supplierId, entry]));
  let beforeSites = 0;
  let lostSites = 0;
  let beforePackages = 0;
  let lostPackages = 0;
  let beforeGalleries = 0;
  let lostGalleries = 0;
  for (const oldEntry of previous) {
    const updated = next.get(oldEntry.supplierId);
    if (!updated) continue;
    const oldSite = oldEntry.summary as Record<string, unknown>;
    const nextSite = updated.summary as Record<string, unknown>;
    if (hasImage(oldSite.image)) {
      beforeSites += 1;
      if (!hasImage(nextSite.image)) lostSites += 1;
    }
    if (Array.isArray(oldSite.gallery) && oldSite.gallery.length > 0) {
      beforeGalleries += 1;
      if (!Array.isArray(nextSite.gallery) || nextSite.gallery.length === 0) lostGalleries += 1;
    }
    const oldPackages = Array.isArray(oldSite.packages) ? oldSite.packages : [];
    const nextPackages = Array.isArray(nextSite.packages) ? nextSite.packages : [];
    const nextById = new Map(nextPackages.map((pack) => [pack.id, pack]));
    for (const oldPack of oldPackages) {
      const nextPack = nextById.get(oldPack.id);
      if (!nextPack || !hasImage(oldPack.image)) continue;
      beforePackages += 1;
      if (!hasImage(nextPack.image)) lostPackages += 1;
    }
  }
  return lostSites <= Math.floor(beforeSites * 0.05)
    && lostPackages <= Math.floor(beforePackages * 0.05)
    && lostGalleries <= Math.floor(beforeGalleries * 0.05);
}

export async function beginSupplierCatalogRun(db: D1Database, input: {
  id: string;
  world: SupplierCatalogWorld;
  source: string;
  startedAt: string;
  lockUntil: string;
}) {
  if (!validWorld(input.world) || !/^[a-zA-Z0-9_-]{8,100}$/.test(input.id)
    || !Number.isFinite(Date.parse(input.startedAt)) || !Number.isFinite(Date.parse(input.lockUntil))
    || Date.parse(input.lockUntil) <= Date.parse(input.startedAt)) {
    throw new Error("invalid_catalog_run");
  }
  const inserted = await db.prepare(`INSERT OR IGNORE INTO supplier_catalog_runs
    (id, world, source, status, started_at) VALUES (?, ?, ?, 'requested', ?)`)
    .bind(input.id, input.world, input.source, input.startedAt).run();
  if (inserted.meta.changes !== 1) return false;
  await db.prepare("INSERT OR IGNORE INTO supplier_catalog_state (world, active_count) VALUES (?, 0)")
    .bind(input.world).run();
  const previousLock = await db.prepare("SELECT lock_run_id AS lockRunId, lock_until AS lockUntil FROM supplier_catalog_state WHERE world = ?")
    .bind(input.world).first<{ lockRunId: string | null; lockUntil: string | null }>();
  const acquired = await db.prepare(`UPDATE supplier_catalog_state SET lock_run_id = ?, lock_until = ?
    WHERE world = ? AND (lock_run_id IS NULL OR lock_until <= ?)`)
    .bind(input.id, input.lockUntil, input.world, input.startedAt).run();
  if (acquired.meta.changes !== 1) {
    await db.prepare("UPDATE supplier_catalog_runs SET status = 'skipped', finished_at = ? WHERE id = ?")
      .bind(input.startedAt, input.id).run();
    return false;
  }
  if (previousLock?.lockRunId && previousLock.lockUntil && Date.parse(previousLock.lockUntil) <= Date.parse(input.startedAt)) {
    await db.prepare(`UPDATE supplier_catalog_runs SET status = 'failed', error_code = 'lease_expired', finished_at = ?
      WHERE id = ? AND world = ? AND status IN ('running', 'ready', 'archiving')
      AND EXISTS (SELECT 1 FROM supplier_catalog_state WHERE world = ? AND lock_run_id = ?)`)
      .bind(input.startedAt, previousLock.lockRunId, input.world, input.world, input.id).run();
  }
  await db.prepare("UPDATE supplier_catalog_runs SET status = 'running' WHERE id = ?")
    .bind(input.id).run();
  return true;
}

type CatalogDetailReuse = { runId: string; detailIds: ReadonlySet<number> };

function prepareCatalogStageStatements(db: D1Database, runId: string, world: SupplierCatalogWorld,
  entries: SupplierCatalogEntry[], reuse?: CatalogDetailReuse) {
  const encoder = new TextEncoder();
  let payloadBytes = 0;
  const ids = new Set<number>();
  const statements = [];
  const pinned: Array<{ supplierId: number; summary: string; bytes: number }> = [];
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.supplierId) || entry.supplierId <= 0 || ids.has(entry.supplierId)) {
      throw new Error("invalid_supplier_id");
    }
    ids.add(entry.supplierId);
    const summaryJson = JSON.stringify(entry.summary);
    if (!summaryJson) throw new Error("catalog_entry_too_large");
    const id = `${runId}:${world}:${entry.supplierId}`;
    if (reuse?.detailIds.has(entry.supplierId)) {
      pinned.push({ supplierId: entry.supplierId, summary: summaryJson,
        bytes: encoder.encode(summaryJson).byteLength });
      continue;
    }
    const detailJson = entry.detail === undefined ? null : JSON.stringify(entry.detail);
    const byteLength = encoder.encode(summaryJson).length
      + encoder.encode(detailJson || "").length;
    if (byteLength > rowLimitBytes) {
      throw new Error("catalog_entry_too_large");
    }
    payloadBytes += byteLength;
    statements.push(db.prepare(`INSERT INTO supplier_catalog_entries
      (id, run_id, world, supplier_id, summary_json, detail_json) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, runId, world, entry.supplierId, summaryJson, detailJson));
  }
  if (reuse && pinned.length) {
    // D1 copies unchanged detail bytes in one statement per batch.
    const data = JSON.stringify(pinned);
    const bytes = encoder.encode(data).byteLength;
    payloadBytes += bytes;
    if (bytes > rowLimitBytes) throw new Error("catalog_entry_too_large");
    statements.push(db.prepare(`INSERT INTO supplier_catalog_entries
      (id, run_id, world, supplier_id, summary_json, detail_json)
      SELECT ? || source.supplier_id, ?, source.world, source.supplier_id,
        json_extract(candidate.value, '$.summary'), source.detail_json
      FROM json_each(?) AS candidate JOIN supplier_catalog_entries AS source
        ON source.supplier_id = json_extract(candidate.value, '$.supplierId')
      WHERE source.run_id = ? AND source.world = ?
        AND COALESCE(length(CAST(source.detail_json AS BLOB)), 0) + json_extract(candidate.value, '$.bytes') <= ?`)
      .bind(`${runId}:${world}:`, runId, data, reuse.runId, world, rowLimitBytes));
  }
  return { statements, payloadBytes };
}

export async function stageSupplierCatalogEntries(db: D1Database, runId: string, world: SupplierCatalogWorld,
  entries: SupplierCatalogEntry[], reuse?: CatalogDetailReuse) {
  const run = await db.prepare("SELECT status FROM supplier_catalog_runs WHERE id = ? AND world = ?")
    .bind(runId, world).first<RunRow>();
  const groupSize = world === "vacations" && reuse ? 32 : 40;
  if (run?.status !== "running" || !entries.length || entries.length > (groupSize === 32 ? 128 : 40)) {
    throw new Error("invalid_catalog_stage");
  }
  // Combine up to four groups into one D1 call. Bound the copied JSON
  // payload and retain the small-group path for unusually large records.
  let pending: ReturnType<typeof prepareCatalogStageStatements>["statements"] = [];
  let pendingBytes = 0;
  let written = 0;
  async function flush() {
    if (!pending.length) return;
    const results = await db.batch(pending);
    written += results.reduce((sum, result) => sum + result.meta.changes, 0);
    pending = [];
    pendingBytes = 0;
  }
  for (let offset = 0; offset < entries.length; offset += groupSize) {
    const group = prepareCatalogStageStatements(db, runId, world, entries.slice(offset, offset + groupSize), reuse);
    if (pendingBytes + group.payloadBytes > rowLimitBytes) await flush();
    pending.push(...group.statements);
    pendingBytes += group.payloadBytes;
  }
  await flush();
  if (written !== entries.length) throw new Error("catalog_reused_detail_not_staged");
}

export async function recordCatalogPreparationCheckpoint(db: D1Database, id: string, world: SupplierCatalogWorld,
  checkpoint: string, observedAt: string) {
  await db.prepare(`UPDATE supplier_catalog_runs SET diagnostics_json = ?
    WHERE id = ? AND world = ? AND status = 'running'`)
    .bind(JSON.stringify({ checkpoint, observedAt }), id, world).run();
}

function validateCatalogActivationInventory(world: SupplierCatalogWorld,
  previousEntries: SupplierCatalogEntry[], candidateEntries: SupplierCatalogEntry[],
  input: { removed: number; approvedRemoval?: boolean; sourceInventory?: SourceInventoryProof }) {
  const next = new Map(candidateEntries.map((row) => [row.supplierId, row]));
  for (const row of candidateEntries) childIds(world, row);
  let removed = 0;
  let beforeChildren = 0;
  let removedChildren = 0;
  for (const old of previousEntries) {
    const candidate = next.get(old.supplierId);
    const oldChildren = childIds(world, old);
    beforeChildren += oldChildren.length;
    if (!candidate) { removed += 1; continue; }
    const candidateChildren = new Set(childIds(world, candidate));
    removedChildren += oldChildren.filter((id) => !candidateChildren.has(id)).length;
  }
  const approvedRemoval = (input.approvedRemoval === true && world === "spa"
    && approvedSpaCatalogTransition(previousEntries, candidateEntries))
    || reviewedInactiveTransition(world, previousEntries, candidateEntries, input.sourceInventory);
  if(input.sourceInventory && removed && !explicitInactiveRemoval(previousEntries,candidateEntries,input.sourceInventory))throw new Error("catalog_removal_requires_review");
  if (removed !== input.removed
    || (!removalWithinGuard(previousEntries.length, removed, beforeChildren, removedChildren) && !approvedRemoval)) {
    throw new Error("catalog_removal_requires_review");
  }
  if (world === "spa" && !spaMediaWithinGuard(
    previousEntries,
    candidateEntries,
  )) throw new Error("catalog_media_requires_review");
  const explicitInactive = explicitInactiveRemoval(previousEntries, candidateEntries, input.sourceInventory);
  const removedEntries = explicitInactive ? previousEntries.filter((entry) => !next.has(entry.supplierId)) : [];
  return { removed, removedEntries };
}

export function planSupplierCatalogActivation(input: {
  world: SupplierCatalogWorld; baseRunId: string | null; baseAcceptedAt: string | null;
  previous: SupplierCatalogEntry[]; candidate: SupplierCatalogEntry[];
  added: number; changed: number; removed: number;
  sourceInventory?: SourceInventoryProof; diagnostics?: CatalogSyncDiagnostics;
}): Omit<CatalogActivationPlan, "preparedAt"> {
  const { removed, removedEntries } = validateCatalogActivationInventory(input.world, input.previous, input.candidate, input);
  return {
    version: 1, baseRunId: input.baseRunId, baseAcceptedAt: input.baseAcceptedAt,
    ids: input.candidate.map(entry => entry.supplierId).sort((a, b) => a - b),
    before: input.previous.length, added: input.added, changed: input.changed, removed,
    archive: removedEntries.map(entry => ({
      id: entry.supplierId, sourceUrl: supplierSourceUrl(entry),
      ...(input.baseRunId ? {} : { summary: JSON.stringify(entry.summary),
        detail: entry.detail === undefined ? null : JSON.stringify(entry.detail) }),
    })),
    diagnostics: sanitizeCatalogDiagnostics(input.diagnostics),
  };
}

export async function acceptSupplierCatalogRun(db: D1Database, input: {
  id: string;
  world: SupplierCatalogWorld;
  expectedCount: number;
  added: number;
  changed: number;
  removed: number;
  finishedAt: string;
  baseline?: SupplierCatalogEntry[];
  previous?: SupplierCatalogEntry[];
  candidate?: SupplierCatalogEntry[];
  approvedRemoval?: boolean;
  sourceInventory?: SourceInventoryProof;
  diagnostics?: CatalogSyncDiagnostics;
}) {
  const state = await db.prepare(`SELECT active_run_id AS activeRunId, active_count AS activeCount,
    accepted_at AS acceptedAt FROM supplier_catalog_state WHERE world = ? AND lock_run_id = ?`)
    .bind(input.world, input.id).first<StateRow>();
  const run = await db.prepare("SELECT status FROM supplier_catalog_runs WHERE id = ? AND world = ?")
    .bind(input.id, input.world).first<RunRow>();
  const staged = await db.prepare("SELECT COUNT(*) AS count FROM supplier_catalog_entries WHERE run_id = ? AND world = ?")
    .bind(input.id, input.world).first<CountRow>();
  if (!state || run?.status !== "running" || !Number.isSafeInteger(input.expectedCount)
    || input.expectedCount < 1 || staged?.count !== input.expectedCount || input.removed < 0) {
    throw new Error("catalog_candidate_not_accepted");
  }
  const suppliedPrevious = input.previous;
  const suppliedCandidate = input.candidate;
  if (suppliedPrevious && state.activeRunId && suppliedPrevious.length !== state.activeCount) {
    throw new Error("catalog_candidate_not_accepted");
  }
  if (suppliedCandidate && suppliedCandidate.length !== input.expectedCount) {
    throw new Error("catalog_candidate_not_accepted");
  }
  const decode = (rows:EntryRow[]):SupplierCatalogEntry[]=>rows.map(row=>({supplierId:row.supplierId,
    summary:JSON.parse(row.summaryJson),detail:row.detailJson?JSON.parse(row.detailJson):undefined}));
  // The runner already pins complete objects. Serializing both generations,
  // parsing their children, then parsing both generations again multiplied
  // peak memory without providing another source-of-truth check.
  const previousEntries = suppliedPrevious || (state.activeRunId
    ? decode((await db.prepare(`SELECT supplier_id AS supplierId, summary_json AS summaryJson, detail_json AS detailJson
      FROM supplier_catalog_entries WHERE run_id = ? AND world = ?`)
      .bind(state.activeRunId, input.world).all<EntryRow>()).results)
    : input.baseline || []);
  const candidateEntries = suppliedCandidate || decode((await db.prepare(`SELECT supplier_id AS supplierId, summary_json AS summaryJson,
      detail_json AS detailJson FROM supplier_catalog_entries WHERE run_id = ? AND world = ?`)
      .bind(input.id, input.world).all<EntryRow>()).results);
  if (suppliedCandidate) {
    // A small ID-only read proves the complete staged generation matches the
    // in-memory candidate without returning hundreds of large JSON documents.
    const stagedIds = await db.prepare(`SELECT supplier_id AS supplierId FROM supplier_catalog_entries
      WHERE run_id = ? AND world = ? ORDER BY supplier_id`)
      .bind(input.id, input.world).all<{ supplierId: number }>();
    const expectedIds = suppliedCandidate.map((row) => row.supplierId).sort((a, b) => a - b);
    if (stagedIds.results.length !== expectedIds.length
      || stagedIds.results.some((row, index) => row.supplierId !== expectedIds[index])) {
      throw new Error("catalog_candidate_not_accepted");
    }
  }
  const { removed, removedEntries } = validateCatalogActivationInventory(input.world, previousEntries, candidateEntries, input);
  const currentWriter = `EXISTS (SELECT 1 FROM supplier_catalog_state
    WHERE world = ? AND lock_run_id = ? AND active_run_id IS ? AND lock_until > ?)`;
  const writeFence = [input.world, input.id, state.activeRunId, input.finishedAt];
  const archiveStatements = removedEntries.map((entry) => {
    const sourceUrl = supplierSourceUrl(entry);
    return db.prepare(`INSERT INTO supplier_catalog_archive
      (id, world, supplier_id, status, summary_json, detail_json, legacy_path, canonical_path,
       source_url, status_source, first_seen_at, last_active_at, deactivated_at, reactivated_at, updated_at)
      SELECT ?, ?, ?, 'inactive', ?, ?, ?, ?, ?, 'supplier_explicit_inactive', ?, ?, ?, NULL, ?
      WHERE ${currentWriter}
      ON CONFLICT(world, supplier_id) DO UPDATE SET status = 'inactive', summary_json = excluded.summary_json,
       detail_json = excluded.detail_json, legacy_path = COALESCE(excluded.legacy_path, supplier_catalog_archive.legacy_path),
       canonical_path = excluded.canonical_path, source_url = COALESCE(excluded.source_url, supplier_catalog_archive.source_url),
       status_source = excluded.status_source, last_active_at = excluded.last_active_at,
       deactivated_at = excluded.deactivated_at, reactivated_at = NULL, updated_at = excluded.updated_at`)
      .bind(`${input.world}:${entry.supplierId}`, input.world, entry.supplierId,
        JSON.stringify(entry.summary), entry.detail === undefined ? null : JSON.stringify(entry.detail),
        sourcePath(sourceUrl), supplierCanonicalPath(input.world, entry.supplierId), sourceUrl,
        input.finishedAt, state.acceptedAt || input.finishedAt, input.finishedAt, input.finishedAt, ...writeFence);
  });
  const reactivationStatements = [];
  const candidateIds = candidateEntries.map((entry) => entry.supplierId);
  for (let index = 0; index < candidateIds.length; index += 80) {
    const ids = candidateIds.slice(index, index + 80);
    reactivationStatements.push(db.prepare(`UPDATE supplier_catalog_archive SET status = 'active',
      status_source = 'supplier_explicit_active', reactivated_at = ?, updated_at = ?
      WHERE world = ? AND status = 'inactive' AND supplier_id IN (${ids.map(() => "?").join(",")}) AND ${currentWriter}`)
      .bind(input.finishedAt, input.finishedAt, input.world, ...ids, ...writeFence));
  }
  const results = await db.batch([
    ...archiveStatements,
    ...reactivationStatements,
    db.prepare(`UPDATE supplier_catalog_state SET active_run_id = ?, accepted_at = ?, active_count = ?,
      lock_run_id = NULL, lock_until = NULL WHERE world = ? AND lock_run_id = ? AND active_run_id IS ? AND lock_until > ?`)
      .bind(input.id, input.finishedAt, input.expectedCount, ...writeFence),
    db.prepare(`UPDATE supplier_catalog_runs SET status = 'accepted', finished_at = ?,
      before_count = ?, candidate_count = ?, added_count = ?, changed_count = ?, removed_count = ?, diagnostics_json = ?
      WHERE id = ? AND world = ? AND status = 'running'
      AND EXISTS (SELECT 1 FROM supplier_catalog_state WHERE world = ? AND active_run_id = ?)`)
      .bind(input.finishedAt, previousEntries.length, input.expectedCount, input.added, input.changed, removed, input.diagnostics ? JSON.stringify(sanitizeCatalogDiagnostics(input.diagnostics)) : null, input.id, input.world, input.world, input.id),
  ]);
  const stateResult = results.at(-2);
  const runResult = results.at(-1);
  if (stateResult?.meta.changes !== 1 || runResult?.meta.changes !== 1) throw new Error("catalog_publish_race");
}

type CatalogActivationPlan = {
  version: 1; preparedAt: string; baseRunId: string | null; baseAcceptedAt: string | null; ids: number[];
  before: number; added: number; changed: number; removed: number;
  archive: Array<{ id: number; sourceUrl: string | null; summary?: string; detail?: string | null }>;
  diagnostics?: CatalogSyncDiagnostics;
  galleryFiles?: string[];
};

export async function saveCatalogActivationPlan(db: D1Database, id: string, world: SupplierCatalogWorld,
  readyAt: string, plan: Omit<CatalogActivationPlan, "preparedAt">) {
  const payload = JSON.stringify({ ...plan, preparedAt: readyAt });
  if (new TextEncoder().encode(payload).byteLength > 1_600_000) throw new Error("catalog_activation_plan_too_large");
  const status = plan.galleryFiles?.length ? "archiving" : "ready";
  const lease = status === "archiving" ? 2 * 60 * 60_000 : 30 * 60_000;
  const result = await db.batch([
    db.prepare(`UPDATE supplier_catalog_runs SET status = ?, candidate_count = ?, diagnostics_json = ?
      WHERE id = ? AND world = ? AND status = 'running' AND EXISTS (SELECT 1 FROM supplier_catalog_state
        WHERE world = ? AND lock_run_id = ? AND active_run_id IS ? AND lock_until > ?)
      AND (SELECT COUNT(*) FROM supplier_catalog_entries WHERE run_id = ? AND world = ?) = ?`)
      .bind(status, plan.ids.length, payload, id, world, world, id, plan.baseRunId, readyAt, id, world, plan.ids.length),
    db.prepare(`UPDATE supplier_catalog_state SET lock_until = ? WHERE world = ? AND lock_run_id = ?
      AND EXISTS (SELECT 1 FROM supplier_catalog_runs WHERE id = ? AND status = ?)`)
      .bind(new Date(Date.parse(readyAt) + lease).toISOString(), world, id, id, status),
  ]);
  if (result.length !== 2 || result.some(row => row.meta.changes !== 1)) throw new Error("catalog_publish_race");
}

/** The second invocation needs only IDs and row metadata. D1 copies archived
 * detail bytes and atomically swaps the pointer without hydrating the catalog. */
async function activateCatalogPlan(db: D1Database, id: string, world: SupplierCatalogWorld,
  now: string, plan: CatalogActivationPlan, status: "ready" | "archiving") {
  const owns = `EXISTS (SELECT 1 FROM supplier_catalog_state
    WHERE world = ? AND lock_run_id = ? AND active_run_id IS ? AND lock_until > ?)`;
  const activating = `EXISTS (SELECT 1 FROM supplier_catalog_runs WHERE id = ? AND status = 'activating')`;
  const guard = [world, id, plan.baseRunId, now];
  const archiveWrites = plan.archive.map((entry) => {
    const from = plan.baseRunId ? "FROM supplier_catalog_entries" : "";
    const projection = plan.baseRunId ? "summary_json, detail_json" : "?, ?";
    const filter = plan.baseRunId ? "AND run_id = ? AND world = ? AND supplier_id = ?" : "";
    return db.prepare(`INSERT INTO supplier_catalog_archive
      (id, world, supplier_id, status, summary_json, detail_json, legacy_path, canonical_path, source_url,
       status_source, first_seen_at, last_active_at, deactivated_at, reactivated_at, updated_at)
      SELECT ?, ?, ?, 'inactive', ${projection}, ?, ?, ?, 'supplier_explicit_inactive', ?, ?, ?, NULL, ?
      ${from} WHERE ${activating} ${filter}
      ON CONFLICT(world, supplier_id) DO UPDATE SET status = 'inactive', summary_json = excluded.summary_json,
       detail_json = excluded.detail_json, legacy_path = COALESCE(excluded.legacy_path, supplier_catalog_archive.legacy_path),
       canonical_path = excluded.canonical_path, source_url = COALESCE(excluded.source_url, supplier_catalog_archive.source_url),
       status_source = excluded.status_source, last_active_at = excluded.last_active_at,
       deactivated_at = excluded.deactivated_at, reactivated_at = NULL, updated_at = excluded.updated_at`)
      .bind(`${world}:${entry.id}`, world, entry.id,
        ...(plan.baseRunId ? [] : [entry.summary, entry.detail ?? null]),
        sourcePath(entry.sourceUrl), supplierCanonicalPath(world, entry.id), entry.sourceUrl,
        now, plan.baseAcceptedAt || now, now, now, id, ...(plan.baseRunId ? [plan.baseRunId, world, entry.id] : []));
  });
  const results = await db.batch([
    db.prepare(`UPDATE supplier_catalog_runs SET status = 'activating'
      WHERE id = ? AND world = ? AND status = ? AND ${owns}
      AND (SELECT COUNT(*) FROM supplier_catalog_entries WHERE run_id = ? AND world = ?) = ?
      AND NOT EXISTS (SELECT 1 FROM json_each(?) expected WHERE NOT EXISTS
        (SELECT 1 FROM supplier_catalog_entries WHERE run_id = ? AND world = ? AND supplier_id = expected.value))
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM json_each(?) archived WHERE NOT EXISTS
        (SELECT 1 FROM supplier_catalog_entries WHERE run_id = ? AND world = ? AND supplier_id = archived.value)))`)
      .bind(id, world, status, ...guard, id, world, plan.ids.length, JSON.stringify(plan.ids), id, world,
        plan.baseRunId, JSON.stringify(plan.archive.map(row => row.id)), plan.baseRunId, world),
    ...archiveWrites,
    db.prepare(`UPDATE supplier_catalog_archive SET status = 'active',
      status_source = 'supplier_explicit_active', reactivated_at = ?, updated_at = ?
      WHERE world = ? AND status = 'inactive' AND ${activating}
      AND supplier_id IN (SELECT supplier_id FROM supplier_catalog_entries WHERE run_id = ? AND world = ?)`)
      .bind(now, now, world, id, id, world),
    db.prepare(`UPDATE supplier_catalog_state SET active_run_id = ?, accepted_at = ?, active_count = ?,
      lock_run_id = NULL, lock_until = NULL WHERE world = ? AND ${activating}`)
      .bind(id, now, plan.ids.length, world, id),
    db.prepare(`UPDATE supplier_catalog_runs SET status = 'accepted', finished_at = ?,
      before_count = ?, candidate_count = ?, added_count = ?, changed_count = ?, removed_count = ?, diagnostics_json = ?
      WHERE id = ? AND world = ? AND status = 'activating'
      AND EXISTS (SELECT 1 FROM supplier_catalog_state WHERE world = ? AND active_run_id = ?)`)
      .bind(now, plan.before, plan.ids.length, plan.added, plan.changed, plan.removed,
        plan.diagnostics ? JSON.stringify(plan.diagnostics) : null, id, world, world, id),
  ]);
  if (results[0]?.meta.changes !== 1 || results.at(-2)?.meta.changes !== 1 || results.at(-1)?.meta.changes !== 1) {
    throw new Error("catalog_publish_race");
  }
}

export async function activateReadySupplierCatalogs(db: D1Database, at: Date, world?: SupplierCatalogWorld,
  archiveGallery?: (id: string, files: string[]) => Promise<boolean>) {
  const now = at.toISOString();
  const rows = await db.prepare(`SELECT s.lock_run_id AS id, s.world, r.status AS phase, s.lock_until AS lockUntil
    FROM supplier_catalog_state s JOIN supplier_catalog_runs r ON r.id = s.lock_run_id
    WHERE r.status IN ('ready', 'archiving') AND (? IS NULL OR s.world = ?) ORDER BY r.started_at`)
    .bind(world ?? null, world ?? null).all<{ id: string; world: SupplierCatalogWorld; phase: "ready" | "archiving"; lockUntil: string }>();
  const results: Array<{ id: string; world: SupplierCatalogWorld; status: "accepted" | "failed" | "skipped" | "archiving"; errorCode?: string }> = [];
  for (const { id, world: itemWorld, phase, lockUntil } of rows.results) {
    const item = { id, world: itemWorld };
    const row = await db.prepare("SELECT diagnostics_json AS planJson FROM supplier_catalog_runs WHERE id = ? AND status = ?")
      .bind(id, phase).first<{ planJson: string }>();
    if (!row) continue;
    try {
      const plan: CatalogActivationPlan = JSON.parse(row.planJson);
      if (plan?.version !== 1 || !Number.isFinite(Date.parse(plan.preparedAt)) || !Array.isArray(plan.ids)
        || !plan.ids.length || plan.ids.length > 10_000
        || plan.ids.some((id, index) => !Number.isSafeInteger(id) || id <= 0 || (index > 0 && id <= plan.ids[index - 1]))
        || !Array.isArray(plan.archive)) throw new Error("catalog_activation_plan_invalid");
      if (phase === "archiving") {
        if (itemWorld !== "vacations" || !Array.isArray(plan.galleryFiles) || !plan.galleryFiles.length
          || !plan.galleryFiles.every(validGalleryFilename)) throw new Error("catalog_activation_plan_invalid");
        if (now >= lockUntil) throw new Error("catalog_gallery_archive_deadline");
        if (!archiveGallery || !await archiveGallery(id, plan.galleryFiles)) {
          results.push({ ...item, status: "archiving" });
          continue;
        }
      }
      await activateCatalogPlan(db, id, itemWorld, now < plan.preparedAt ? plan.preparedAt : now, plan, phase);
      results.push({ ...item, status: "accepted" });
    } catch (error) {
      const current = await db.prepare("SELECT status FROM supplier_catalog_runs WHERE id = ?").bind(item.id).first<RunRow>();
      if (current?.status !== phase) {
        results.push({ ...item, status: "skipped" });
        continue;
      }
      const code = error instanceof Error ? error.message : "";
      const archiveFailure = phase === "archiving" && code !== "catalog_publish_race" && code !== "catalog_activation_plan_invalid";
      if (!archiveFailure && code !== "catalog_publish_race" && code !== "catalog_activation_plan_invalid" && !(error instanceof SyntaxError)) throw error;
      const errorCode = archiveFailure ? (/^(?:catalog_gallery_archive_deadline|archive_[a-z0-9_]{1,65})$/.test(code) ? code : "gallery_archive_failed")
        : code === "catalog_publish_race" ? "catalog_activation_fenced" : "catalog_activation_plan_invalid";
      await finishSupplierCatalogRun(db, { ...item, status: "failed", errorCode, finishedAt: now,
        diagnostics: { failure: { stage: archiveFailure ? "media_archive" : "publish", category: archiveFailure ? "resource_or_runtime" : "database", elapsedMs: 0, retryable: false } } });
      results.push({ ...item, status: "failed", errorCode });
    }
  }
  return results;
}

export async function readSupplierCatalogArchiveEntry(db: D1Database, world: SupplierCatalogWorld, supplierId: number) {
  if (!validWorld(world) || !Number.isSafeInteger(supplierId) || supplierId < 1) return null;
  const row = await db.prepare(`SELECT supplier_id AS supplierId, world, status, summary_json AS summaryJson,
    detail_json AS detailJson, legacy_path AS legacyPath, canonical_path AS canonicalPath,
    source_url AS sourceUrl, status_source AS statusSource, first_seen_at AS firstSeenAt,
    last_active_at AS lastActiveAt, deactivated_at AS deactivatedAt, reactivated_at AS reactivatedAt,
    updated_at AS updatedAt FROM supplier_catalog_archive WHERE world = ? AND supplier_id = ?`)
    .bind(world, supplierId).first<ArchiveRow>();
  return row ? decodeArchive(row) : null;
}

export async function readSupplierCatalogArchive(db: D1Database, input: {
  world?: SupplierCatalogWorld;
  status?: "inactive" | "active";
  limit?: number;
  offset?: number;
} = {}) {
  const limit = Math.max(1, Math.min(200, Number(input.limit) || 100));
  const offset = Math.max(0, Number(input.offset) || 0);
  const clauses: string[] = [];
  const bindings: unknown[] = [];
  if (input.world) { if (!validWorld(input.world)) return []; clauses.push("world = ?"); bindings.push(input.world); }
  if (input.status) { clauses.push("status = ?"); bindings.push(input.status); }
  const rows = await db.prepare(`SELECT supplier_id AS supplierId, world, status, summary_json AS summaryJson,
    detail_json AS detailJson, legacy_path AS legacyPath, canonical_path AS canonicalPath,
    source_url AS sourceUrl, status_source AS statusSource, first_seen_at AS firstSeenAt,
    last_active_at AS lastActiveAt, deactivated_at AS deactivatedAt, reactivated_at AS reactivatedAt,
    updated_at AS updatedAt FROM supplier_catalog_archive ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
    ORDER BY updated_at DESC, world, supplier_id LIMIT ? OFFSET ?`)
    .bind(...bindings, limit, offset).all<ArchiveRow>();
  return rows.results.map(decodeArchive);
}

export async function finishSupplierCatalogRun(db: D1Database, input: {
  id: string;
  world: SupplierCatalogWorld;
  status: "failed" | "rejected";
  errorCode: string;
  finishedAt: string;
  diagnostics?: CatalogSyncDiagnostics;
}) {
  const diagnostics = sanitizeCatalogDiagnostics(input.diagnostics);
  await db.batch([
    db.prepare(`UPDATE supplier_catalog_runs SET status = ?, error_code = ?, finished_at = ?,
      before_count = ?, candidate_count = ?, added_count = ?, changed_count = ?, removed_count = ?, diagnostics_json = ?
      WHERE id = ? AND world = ? AND status IN ('requested', 'running', 'ready', 'archiving')`)
      .bind(input.status, input.errorCode.slice(0, 100), input.finishedAt,
        diagnostics?.before ?? null, diagnostics?.candidate ?? null, diagnostics?.addedCount ?? null,
        diagnostics?.changedCount ?? null, diagnostics?.removedCount ?? null,
        diagnostics ? JSON.stringify(diagnostics) : null, input.id, input.world),
    db.prepare(`UPDATE supplier_catalog_state SET lock_run_id = NULL, lock_until = NULL
      WHERE world = ? AND lock_run_id = ?`).bind(input.world, input.id),
  ]);
}

/** The accepted full generation and its freshness timestamp stay pinned. */
export async function acceptSingleSupplierPlace(db: D1Database, input: {
  id: string; world: "vacations" | "events"; activeRunId: string;
  entry: SupplierCatalogEntry; finishedAt: string;
}) {
  const { id, world, activeRunId, entry, finishedAt } = input;
  const summary = JSON.stringify(entry.summary);
  const detail = JSON.stringify(entry.detail);
  const encoder = new TextEncoder();
  if (!summary || !detail || encoder.encode(summary).length + encoder.encode(detail).length > rowLimitBytes) {
    throw new Error("catalog_entry_too_large");
  }
  const ownsTarget = `EXISTS (SELECT 1 FROM supplier_catalog_state s
    JOIN supplier_catalog_entries e ON e.world = s.world AND e.run_id = s.active_run_id
    JOIN supplier_catalog_runs r ON r.id = s.lock_run_id AND r.world = s.world
    WHERE s.world = ? AND s.active_run_id = ? AND s.lock_run_id = ? AND s.lock_until > ?
      AND e.supplier_id = ? AND r.source = 'manual-place' AND r.status = 'running')`;
  const fence = [world, activeRunId, id, finishedAt, entry.supplierId];
  const result = await db.batch([
    db.prepare(`UPDATE supplier_catalog_entries SET summary_json = ?, detail_json = ?
      WHERE world = ? AND run_id = ? AND supplier_id = ? AND ${ownsTarget}`)
      .bind(summary, detail, world, activeRunId, entry.supplierId, ...fence),
    db.prepare(`UPDATE supplier_catalog_runs SET status = 'accepted', finished_at = ?,
      before_count = 1, candidate_count = 1, added_count = 0, changed_count = 1, removed_count = 0
      WHERE id = ? AND ${ownsTarget}`).bind(finishedAt, id, ...fence),
    db.prepare(`UPDATE supplier_catalog_state SET lock_run_id = NULL, lock_until = NULL
      WHERE world = ? AND lock_run_id = ? AND EXISTS
        (SELECT 1 FROM supplier_catalog_runs WHERE id = ? AND status = 'accepted')`).bind(world, id, id),
  ]);
  if (result.length !== 3 || result.some(statement => statement.meta.changes !== 1)) throw new Error("catalog_publish_race");
}

export async function readSupplierCatalog(db: D1Database, world: SupplierCatalogWorld) {
  const state = await db.prepare(`SELECT active_run_id AS activeRunId, active_count AS activeCount,
    accepted_at AS acceptedAt FROM supplier_catalog_state WHERE world = ?`)
    .bind(world).first<StateRow>();
  if (!state?.activeRunId) return null;
  const entries: SupplierCatalogEntry[] = [];
  let afterSupplierId = 0;
  while (entries.length < state.activeCount) {
    const page = await db.prepare(`SELECT supplier_id AS supplierId, summary_json AS summaryJson,
      detail_json AS detailJson FROM supplier_catalog_entries
      WHERE run_id = ? AND world = ? AND supplier_id > ? ORDER BY supplier_id LIMIT ?`)
      .bind(state.activeRunId, world, afterSupplierId, CATALOG_SYNC_READ_PAGE_SIZE).all<EntryRow>();
    if (!page.results.length) break;
    entries.push(...page.results.map(row=>({supplierId:row.supplierId,summary:JSON.parse(row.summaryJson),detail:row.detailJson?JSON.parse(row.detailJson):null})));
    const lastSupplierId = page.results.at(-1)?.supplierId;
    if (!Number.isSafeInteger(lastSupplierId) || Number(lastSupplierId) <= afterSupplierId) {
      throw new Error("catalog_active_generation_incomplete");
    }
    afterSupplierId = Number(lastSupplierId);
  }
  if (entries.length !== state.activeCount) throw new Error("catalog_active_generation_incomplete");
  return {
    activeRunId: state.activeRunId,
    acceptedAt: state.acceptedAt,
    entries,
  };
}

export async function readSupplierCatalogEntry(db: D1Database, world: SupplierCatalogWorld, supplierId: number) {
  if (!validWorld(world) || !Number.isSafeInteger(supplierId) || supplierId < 1) return null;
  const row = await db.prepare(`SELECT e.summary_json AS summaryJson, e.detail_json AS detailJson,
    s.accepted_at AS acceptedAt FROM supplier_catalog_state s
    JOIN supplier_catalog_entries e ON e.run_id = s.active_run_id AND e.world = s.world
    WHERE s.world = ? AND e.supplier_id = ?`)
    .bind(world, supplierId).first<{ summaryJson: string; detailJson: string | null; acceptedAt: string | null }>();
  if (!row) return null;
  return { supplierId, acceptedAt: row.acceptedAt, summary: JSON.parse(row.summaryJson),
    detail: row.detailJson ? JSON.parse(row.detailJson) : null };
}

/** Distinguish no accepted generation from an absent entry in one snapshot. */
export async function readSupplierCatalogDetailSnapshot(db: D1Database,
  world: Extract<SupplierCatalogWorld, "vacations" | "events">, supplierId: number) {
  if (!validWorld(world) || !Number.isSafeInteger(supplierId) || supplierId < 1) return null;
  const row = await db.prepare(`SELECT s.active_run_id AS activeRunId, e.detail_json AS detailJson
    FROM supplier_catalog_state s LEFT JOIN supplier_catalog_entries e
      ON e.run_id = s.active_run_id AND e.world = s.world AND e.supplier_id = ?
    WHERE s.world = ?`).bind(supplierId, world)
    .first<{ activeRunId: string | null; detailJson: string | null }>();
  if (!row) return null;
  return { activeRunId: row.activeRunId, detail: row.detailJson ? JSON.parse(row.detailJson) : null };
}

export async function readSupplierCatalogDetails(db: D1Database, world: Extract<SupplierCatalogWorld, "vacations" | "events">, supplierIds: readonly number[]) {
  const ids = [...new Set(supplierIds)].filter((supplierId) => Number.isSafeInteger(supplierId) && supplierId > 0);
  if (!ids.length) return new Map<number, unknown>();
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db.prepare(`SELECT e.supplier_id AS supplierId, e.detail_json AS detailJson
    FROM supplier_catalog_state s
    JOIN supplier_catalog_entries e ON e.run_id = s.active_run_id AND e.world = s.world
    WHERE s.world = ? AND e.supplier_id IN (${placeholders})`)
    .bind(world, ...ids).all<{ supplierId: number; detailJson: string | null }>();
  return new Map(rows.results.map((row) => [row.supplierId, row.detailJson ? JSON.parse(row.detailJson) : null]));
}

export async function readSupplierCatalogState(db: D1Database, world: SupplierCatalogWorld) {
  if (!validWorld(world)) return null;
  return db.prepare(`SELECT active_run_id AS activeRunId, active_count AS activeCount,
    accepted_at AS acceptedAt FROM supplier_catalog_state WHERE world = ?`)
    .bind(world).first<StateRow>();
}

/** Bounded library-card projection; never reads detail_json or another generation. */
export async function readSupplierCatalogSelectedSummaries(db: D1Database, world: SupplierCatalogWorld, supplierIds: readonly number[]) {
  const ids = [...new Set(supplierIds)].filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 20);
  if (!validWorld(world) || !ids.length) return [];
  const rows = await db.prepare(`SELECT s.active_run_id AS activeRunId, e.summary_json AS summaryJson
    FROM supplier_catalog_state s LEFT JOIN supplier_catalog_entries e
      ON e.run_id = s.active_run_id AND e.world = s.world AND e.supplier_id IN (${ids.map(() => "?").join(",")})
    WHERE s.world = ?`).bind(...ids, world).all<{ activeRunId: string | null; summaryJson: string | null }>();
  if (!rows.results[0]?.activeRunId) return null;
  const summaries = rows.results.flatMap(row => row.summaryJson ? [JSON.parse(row.summaryJson)] : []);
  if (summaries.length || !ids.length) return summaries;

  // D1 can occasionally expose the small state row before the matching entry
  // to a read replica during a burst. A second, generation-pinned lookup uses
  // a different query plan and keeps a real missing supplier distinct from a
  // missing active generation. This is deliberately bounded to one retry.
  const activeRunId = rows.results[0].activeRunId;
  const retry = await db.prepare(`SELECT summary_json AS summaryJson FROM supplier_catalog_entries
    WHERE run_id = ? AND world = ? AND supplier_id IN (${ids.map(() => "?").join(",")})`)
    .bind(activeRunId, world, ...ids).all<{ summaryJson: string }>();
  return retry.results.map(row => JSON.parse(row.summaryJson));
}

export async function readSupplierCatalogSelectedSummariesPinned(db: D1Database, world: SupplierCatalogWorld, activeRunId: string, supplierIds: readonly number[]) {
  const ids = [...new Set(supplierIds)].filter(id => Number.isSafeInteger(id) && id > 0);
  if (!validWorld(world) || !ids.length) return [];
  if (ids.length > 100 || typeof activeRunId !== "string" || !activeRunId.length || activeRunId.length > 180) throw new Error("catalog_selected_projection_invalid");
  const rows: Array<{ summaryJson: string | null }> = [];
  for (let offset = 0; offset < ids.length; offset += 98) {
    const chunk = ids.slice(offset, offset + 98);
    const result = await db.prepare(`SELECT summary_json AS summaryJson FROM supplier_catalog_entries WHERE run_id = ? AND world = ? AND supplier_id IN (${chunk.map(() => "?").join(",")})`).bind(activeRunId, world, ...chunk).all<{ summaryJson: string | null }>();
    rows.push(...result.results);
  }
  return rows.flatMap(row => row.summaryJson ? [JSON.parse(row.summaryJson)] : []);
}

export async function readSupplierCatalogDashboard(db: D1Database) {
  // The production database bridge serializes statements on one request. Keep
  // these operator-safety reads sequential so a healthy catalog state is not
  // hidden by concurrent bridge calls.
  const states = await db.prepare(`SELECT world, active_run_id AS activeRunId, active_count AS activeCount,
      accepted_at AS acceptedAt, lock_run_id AS lockRunId, lock_until AS lockUntil
      FROM supplier_catalog_state ORDER BY world`).all<{ world: SupplierCatalogWorld; activeRunId: string | null;
        activeCount: number; acceptedAt: string | null; lockRunId: string | null; lockUntil: string | null }>();
  // Keep the dashboard payload bounded. Large historical diagnostics remain in
  // storage but must not prevent the current locks and generations from loading.
  const runs = await db.prepare(`SELECT id, world, source, status, started_at AS startedAt,
      finished_at AS finishedAt, before_count AS beforeCount, candidate_count AS candidateCount,
      added_count AS addedCount, changed_count AS changedCount, removed_count AS removedCount,
      error_code AS errorCode
      FROM supplier_catalog_runs ORDER BY started_at DESC LIMIT 40`).all<Record<string, unknown>>();
  return { states: states.results, runs: runs.results };
}

/** Read one historical diagnostic only after an authenticated operator asks for it. */
export async function readSupplierCatalogRunDiagnostics(db: D1Database, world: SupplierCatalogWorld, runId: string) {
  if (!validWorld(world) || !/^[A-Za-z0-9_-]{1,180}$/.test(runId)) return null;
  const row = await db.prepare(`SELECT id, world, status, error_code AS errorCode,
    CASE WHEN status NOT IN ('ready', 'archiving') THEN diagnostics_json END AS diagnosticsJson
    FROM supplier_catalog_runs WHERE id = ? AND world = ? LIMIT 1`)
    .bind(runId, world).first<{ id: string; world: SupplierCatalogWorld; status: string; errorCode: string | null; diagnosticsJson: string | null }>();
  if (!row) return null;
  let diagnostics: CatalogSyncDiagnostics | undefined;
  if (typeof row.diagnosticsJson === "string" && row.diagnosticsJson.length <= 1_000_000) {
    try { diagnostics = sanitizeCatalogDiagnostics(JSON.parse(row.diagnosticsJson)); } catch { diagnostics = undefined; }
  }
  return { runId: row.id, world: row.world, status: row.status, ...(row.errorCode ? { errorCode: row.errorCode } : {}), diagnostics,
    diagnosticsAvailable: diagnostics !== undefined };
}

// Older accepted generations store the property total in summary_json. Get
// one scalar from their unit records without transferring the full details.
export const vacationUnitBedroomsColumn = `CASE
  WHEN json_type(e.summary_json, '$.maxUnitBedrooms') = 'integer' THEN json_extract(e.summary_json, '$.maxUnitBedrooms')
  WHEN json_extract(e.summary_json, '$.units') = 1 THEN NULL
  WHEN json_valid(e.detail_json) THEN (SELECT MAX(CASE WHEN r.type = 'object' THEN
    CASE WHEN json_type(r.value, '$.bedrooms') = 'integer' THEN json_extract(r.value, '$.bedrooms') END END)
    FROM json_each(e.detail_json, '$.rooms') r)
  END AS maxUnitBedrooms`;

export function decodeCatalogSummary(summaryJson: string, maxUnitBedrooms?: number | null): unknown {
  const summary = JSON.parse(summaryJson);
  return typeof maxUnitBedrooms === "number" ? { ...summary, maxUnitBedrooms } : summary;
}

export async function readSupplierCatalogSummaries(db: D1Database, world: SupplierCatalogWorld,
  selectedState?: Awaited<ReturnType<typeof readSupplierCatalogState>>) {
  if (!validWorld(world)) return null;
  const state = selectedState === undefined ? await db.prepare(`SELECT active_run_id AS activeRunId, active_count AS activeCount,
    accepted_at AS acceptedAt FROM supplier_catalog_state WHERE world = ?`)
    .bind(world).first<StateRow>() : selectedState;
  if (!state?.activeRunId) return null;
  const rows = await db.prepare(`SELECT supplier_id AS supplierId, summary_json AS summaryJson
    ${world === "vacations" ? `, ${vacationUnitBedroomsColumn}` : ""}
    FROM supplier_catalog_entries e WHERE run_id = ? AND world = ? ORDER BY supplier_id`)
    .bind(state.activeRunId, world).all<{ supplierId: number; summaryJson: string; maxUnitBedrooms?: number | null }>();
  if (rows.results.length !== state.activeCount) throw new Error("catalog_active_generation_incomplete");
  return { acceptedAt: state.acceptedAt,
    entries: rows.results.map((row) => ({ supplierId: row.supplierId, summary: decodeCatalogSummary(row.summaryJson, row.maxUnitBedrooms) })) };
}

export async function readSupplierCatalogPlaceSummaries(db: D1Database, world: Exclude<SupplierCatalogWorld, "spa">) {
  type PlaceRow = {
    activeRunId: string | null; activeCount: number; acceptedAt: string | null; supplierId: number | null;
    id: string | number | null; slug: string | null; name: string | null; title: string | null;
    location: string | null; area: string | null; sourcePropertySlug: string | null;
  };
  const read = await db.prepare(`SELECT s.active_run_id AS activeRunId, s.active_count AS activeCount, s.accepted_at AS acceptedAt,
      e.supplier_id AS supplierId, json_extract(e.summary_json, '$.id') AS id,
      json_extract(e.summary_json, '$.slug') AS slug, json_extract(e.summary_json, '$.name') AS name,
      json_extract(e.summary_json, '$.title') AS title, json_extract(e.summary_json, '$.location') AS location,
      json_extract(e.summary_json, '$.area') AS area, json_extract(e.summary_json, '$.sourcePropertySlug') AS sourcePropertySlug
    FROM supplier_catalog_state s
    LEFT JOIN supplier_catalog_entries e ON e.run_id=s.active_run_id AND e.world=s.world
    WHERE s.world=? ORDER BY e.supplier_id`).bind(world).all<PlaceRow>();
  const state = read.results[0];
  if (!state?.activeRunId) return null;
  const places = read.results.filter(row => row.supplierId !== null);
  if (places.length !== state.activeCount) throw new Error("catalog_active_generation_incomplete");
  return { acceptedAt: state.acceptedAt, places };
}

/**
 * Lightweight accepted-generation inventory projection for admin reports.
 * Do not parse the full summary JSON when only identity fields are needed.
 */
export async function readSupplierCatalogInventory(db: D1Database, world: SupplierCatalogWorld) {
  if (!validWorld(world)) return null;
  const state = await db.prepare(`SELECT active_run_id AS activeRunId, active_count AS activeCount, accepted_at AS acceptedAt
    FROM supplier_catalog_state WHERE world = ?`).bind(world).first<StateRow & { activeCount?: number }>();
  if (!state?.activeRunId) return null;
  const rows = await db.prepare(`SELECT supplier_id AS supplierId,
      json_extract(summary_json, '$.name') AS name,
      json_extract(summary_json, '$.title') AS title,
      json_extract(summary_json, '$.id') AS id
    FROM supplier_catalog_entries WHERE run_id = ? AND world = ? ORDER BY supplier_id`)
    .bind(state.activeRunId, world).all<{ supplierId: number; name?: string | null; title?: string | null; id?: string | null }>();
  if (typeof state.activeCount === "number" && rows.results.length !== state.activeCount) throw new Error("catalog_active_generation_incomplete");
  return { acceptedAt: state.acceptedAt,
    entries: rows.results.map((row) => ({ supplierId: row.supplierId, name: row.name || undefined,
      title: row.title || undefined, id: row.id || undefined })) };
}

export async function readSupplierCatalogReviewDetails(db: D1Database,
  world: Extract<SupplierCatalogWorld, "vacations" | "events">, supplierIds: readonly number[]) {
  const ids = [...new Set(supplierIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return new Map<number, unknown>();
  const rows = await db.prepare(`SELECT e.supplier_id AS supplierId,
    json_extract(e.detail_json, '$.reviews') AS reviewsJson
    FROM supplier_catalog_state s
    JOIN supplier_catalog_entries e ON e.run_id = s.active_run_id AND e.world = s.world
    WHERE s.world = ? AND e.supplier_id IN (${ids.map(() => "?").join(", ")})`)
    .bind(world, ...ids).all<{ supplierId: number; reviewsJson: string | null }>();
  return new Map(rows.results.map((row) => [row.supplierId,
    { reviews: row.reviewsJson ? JSON.parse(row.reviewsJson) : undefined }]));
}

type PublicReview = { text: string; author?: string; date?: string };

function usableReview(value: unknown): value is PublicReview {
  return Boolean(value && typeof value === "object" &&
    typeof (value as PublicReview).text === "string" && (value as PublicReview).text.trim().length >= 30);
}

/** Only the first usable review is needed by the homepage, not every review. */
export async function readSupplierCatalogReviewPreviews(db: D1Database,
  world: Extract<SupplierCatalogWorld, "vacations" | "events">, supplierIds: readonly number[]) {
  const ids = [...new Set(supplierIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return null;
  const rows = await db.prepare(`SELECT s.active_run_id AS activeRunId, e.supplier_id AS supplierId,
    (SELECT r.value FROM json_each(CASE WHEN json_type(e.detail_json, '$.reviews') = 'array'
      THEN json_extract(e.detail_json, '$.reviews') ELSE '[]' END) r
      WHERE r.type = 'object' AND
        CASE WHEN r.type = 'object' THEN json_type(r.value, '$.text') = 'text' AND
          length(CAST(json_extract(r.value, '$.text') AS BLOB)) >= 30 ELSE 0 END
      ORDER BY CAST(r.key AS INTEGER) LIMIT 1) AS reviewJson
    FROM supplier_catalog_state s LEFT JOIN supplier_catalog_entries e
      ON e.run_id = s.active_run_id AND e.world = s.world
      AND e.supplier_id IN (${ids.map(() => "?").join(", ")})
    WHERE s.world = ?`).bind(...ids, world)
    .all<{ activeRunId: string | null; supplierId: number | null; reviewJson: string | null }>();
  const activeRunId = rows.results[0]?.activeRunId;
  if (!activeRunId) return null;
  const previews = new Map<number, { reviews: PublicReview[] }>();
  const fallbackIds: number[] = [];
  for (const row of rows.results) {
    if (row.supplierId === null) continue;
    const review: unknown = row.reviewJson ? JSON.parse(row.reviewJson) : null;
    if (review !== null && !usableReview(review)) fallbackIds.push(row.supplierId);
    previews.set(row.supplierId, { reviews: usableReview(review) ? [review] : [] });
  }
  // UTF-8 byte length is a conservative superset of JS UTF-16/trim length.
  // A byte-eligible but unusable candidate (spaces, emoji, etc.) must not hide
  // a later valid review. Rare fallbacks read the same pinned generation.
  if (fallbackIds.length) {
    const fallback = await db.prepare(`SELECT supplier_id AS supplierId,
      json_extract(detail_json, '$.reviews') AS reviewsJson FROM supplier_catalog_entries
      WHERE run_id = ? AND world = ? AND supplier_id IN (${fallbackIds.map(() => "?").join(", ")})`)
      .bind(activeRunId, world, ...fallbackIds).all<{ supplierId: number; reviewsJson: string | null }>();
    for (const row of fallback.results) {
      const reviews: unknown = row.reviewsJson ? JSON.parse(row.reviewsJson) : [];
      const review = Array.isArray(reviews) ? reviews.find(usableReview) : undefined;
      previews.set(row.supplierId, { reviews: review ? [review] : [] });
    }
  }
  return { activeRunId, previews };
}
