import type { D1Database } from "../../types/cloudflare-runtime";
import { catalogInventoryDiagnostics, SupplierCatalogRedirectError, SpaCatalogJsonError, SpaEditorialReviewError, type CatalogSyncDiagnostics } from "./supplier-catalog-diagnostics.ts";
import {
  acceptSupplierCatalogRun, beginSupplierCatalogRun, finishSupplierCatalogRun, recordCatalogPreparationCheckpoint,
  planSupplierCatalogActivation, saveCatalogActivationPlan,
  readSupplierCatalog, stageSupplierCatalogEntries,
  spaMediaWithinGuard,
  type SupplierCatalogEntry, type SupplierCatalogWorld,
} from "./supplier-catalog-store.ts";
import { approvedSpaCatalogTransition } from "./spa-catalog-approval.ts";
import { legacyGalleryFilename, isQuarantinedGalleryMedia } from "./legacy-gallery-media.ts";
import { validSupplierDetailProof } from "./supplier-detail-contract.ts";
import { preserveCatalogAmenityScopes } from "./catalog-amenity-continuity.ts";
import { reviewedInactiveTransition, explicitInactiveRemoval, type SourceInventoryProof } from "./reviewed-catalog-inventory.ts";

type CatalogCandidate = { entries: SupplierCatalogEntry[]; fetchedAt: string; sourceInventory?:SourceInventoryProof; deferredDetailIds?:number[];deferredDetailIdsTruncated?:boolean };

type CatalogContentIssue = {
  supplierId: number;
  path: string;
  reason: "collection_missing" | "item_removed";
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
}

function records(value: unknown) {
  return Array.isArray(value) ? value.map(object) : [];
}

function removedStrings(before: unknown, after: unknown) {
  const next = new Set(strings(after));
  return strings(before).filter((item) => !next.has(item));
}

function mediaIdentity(value: unknown) {
  const canonical = legacyGalleryFilename(value);
  return canonical ? `gallery:${canonical}` : typeof value === "string" ? value.trim() : "";
}

function removedMedia(before: unknown, after: unknown) {
  const next = new Set(strings(after).map(mediaIdentity));
  return strings(before).filter((item) => !isQuarantinedGalleryMedia(item) && !next.has(mediaIdentity(item)));
}

function quarantineOnlyGroup(value: unknown) {
  const images = strings(object(value).images);
  return images.length > 0 && images.every(isQuarantinedGalleryMedia);
}

function collectionIssues(supplierId: number, path: string, before: unknown, after: unknown): CatalogContentIssue[] {
  const oldItems = Array.isArray(before) ? before.filter((item) => path.endsWith(".images") ? !isQuarantinedGalleryMedia(item) : path === "detail.galleryGroups" ? !quarantineOnlyGroup(item) : true) : [];
  if (!oldItems.length) return [];
  if (!Array.isArray(after) || !after.length) return [{ supplierId, path, reason: "collection_missing" }];
  return [];
}

function positivePrice(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function hourlyRateIdentity(value: unknown) {
  return String(object(value).duration || "").trim();
}

function roomRateIssues(supplierId: number, beforeRooms: unknown, afterRooms: unknown): CatalogContentIssue[] {
  const afterById = new Map(records(afterRooms).map((room) => [Number(room.id), room]));
  const issues: CatalogContentIssue[] = [];
  for (const room of records(beforeRooms)) {
    const roomId = Number(room.id);
    const updated = afterById.get(roomId);
    if (!Number.isSafeInteger(roomId) || roomId < 1 || !updated) continue;
    const path = `summary.rooms.${roomId}.rates`;
    issues.push(...collectionIssues(supplierId, path, room.rates, updated.rates));
    const nextRates = new Map(records(updated.rates).map((rate) => [hourlyRateIdentity(rate), rate]));
    for (const rate of records(room.rates)) {
      const duration = hourlyRateIdentity(rate);
      if (!duration) continue;
      const nextRate = nextRates.get(duration);
      if (!nextRate
        || (positivePrice(rate.weekday) && !positivePrice(nextRate.weekday))
        || (positivePrice(rate.weekend) && !positivePrice(nextRate.weekend))) {
        issues.push({ supplierId, path, reason: "item_removed" });
      }
    }
  }
  return issues;
}

/**
 * Supplier responses currently have no field-level tombstones. A partial
 * response must therefore never erase already accepted public content.
 */
export function catalogContentIntegrityIssues(world: SupplierCatalogWorld,
  previous: SupplierCatalogEntry[], candidate: SupplierCatalogEntry[]): CatalogContentIssue[] {
  if (world !== "vacations" && world !== "events" && world !== "rooms") return [];
  const next = new Map(candidate.map((entry) => [entry.supplierId, entry]));
  const issues: CatalogContentIssue[] = [];
  for (const oldEntry of previous) {
    const updated = next.get(oldEntry.supplierId);
    if (!updated) continue;
    const before = object(oldEntry.detail);
    const after = object(updated.detail);
    if (world === "rooms") {
      issues.push(...roomRateIssues(oldEntry.supplierId,
        object(oldEntry.summary).rooms, object(updated.summary).rooms));
      continue;
    }
    if (before === after) continue;
    for (const key of ["images", "galleryGroups", "features", "featureGroups", "rooms"] as const) {
      issues.push(...collectionIssues(oldEntry.supplierId, `detail.${key}`, before[key], after[key]));
    }
    if (removedMedia(before.images, after.images).length) {
      issues.push({ supplierId: oldEntry.supplierId, path: "detail.images", reason: "item_removed" });
    }
    const afterGalleryGroups = new Map(records(after.galleryGroups).map((group) => [String(group.title || ""), group]));
    for (const group of records(before.galleryGroups)) {
      if (quarantineOnlyGroup(group)) continue;
      const title = String(group.title || "");
      const nextGroup = afterGalleryGroups.get(title);
      if (!nextGroup) {
        issues.push({ supplierId: oldEntry.supplierId, path: "detail.galleryGroups", reason: "item_removed" });
      } else if (removedMedia(group.images, nextGroup.images).length) {
        issues.push({ supplierId: oldEntry.supplierId, path: "detail.galleryGroups.images", reason: "item_removed" });
      }
    }
    const afterRooms = new Map(records(after.rooms).map((room) => [Number(room.id), room]));
    for (const room of records(before.rooms)) {
      const roomId = Number(room.id);
      const nextRoom = afterRooms.get(roomId);
      if (!Number.isSafeInteger(roomId) || roomId < 1 || !nextRoom) continue;
      for (const key of ["images", "features", "featureGroups"] as const) {
        issues.push(...collectionIssues(oldEntry.supplierId, `detail.rooms.${roomId}.${key}`, room[key], nextRoom[key]));
      }
      if (removedMedia(room.images, nextRoom.images).length || removedStrings(room.features, nextRoom.features).length) {
        issues.push({ supplierId: oldEntry.supplierId, path: `detail.rooms.${roomId}`, reason: "item_removed" });
      }
    }
  }
  return issues;
}

function children(world: SupplierCatalogWorld, entry: SupplierCatalogEntry) {
  const summary = entry.summary as Record<string, unknown>;
  const detail = entry.detail as Record<string, unknown> | undefined;
  const list = world === "spa" ? summary?.packages : world === "rooms" ? summary?.rooms : detail?.rooms;
  if (!Array.isArray(list)) return [];
  return list.map((item) => Number(item?.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
}

export function compareSupplierCatalogEntries(world: SupplierCatalogWorld,
  previous: SupplierCatalogEntry[], candidate: SupplierCatalogEntry[]) {
  if (!candidate.length || candidate.length > 10_000) throw new Error("invalid_catalog_candidate");
  const before = new Map(previous.map((entry) => [entry.supplierId, entry]));
  const next = new Map<number, SupplierCatalogEntry>();
  let added = 0;
  let changed = 0;
  for (const entry of candidate) {
    if (!Number.isSafeInteger(entry.supplierId) || entry.supplierId < 1 || next.has(entry.supplierId)
      || !entry.summary || typeof entry.summary !== "object") throw new Error("invalid_catalog_candidate");
    next.set(entry.supplierId, entry);
    const old = before.get(entry.supplierId);
    if (!old) added += 1;
    else if ((old.summary !== entry.summary && JSON.stringify(old.summary) !== JSON.stringify(entry.summary))
      || (old.detail !== entry.detail && JSON.stringify(old.detail) !== JSON.stringify(entry.detail))) changed += 1;
  }
  const removed = [...before.keys()].filter((id) => !next.has(id));
  const removedChildren = previous.flatMap((old) => {
    const updated = next.get(old.supplierId);
    if (!updated) return [];
    const nextIds = new Set(children(world, updated));
    return children(world, old).filter((id) => !nextIds.has(id)).map((id) => ({ supplierId: old.supplierId, childId: id }));
  });
  return { before: previous.length, after: candidate.length, added, changed, removed, removedChildren };
}

export function catalogRemovalWithinGuard(before: number, removed: number, beforeChildren: number, removedChildren: number) {
  return removed <= Math.floor(before * 0.05)
    && removedChildren <= Math.floor(beforeChildren * 0.05);
}

function errorCode(error: unknown) {
  const message = error instanceof Error ? error.message : "unknown_error";
  return /^[a-z_]{3,100}$/.test(message) || /^(?:archive_source|supplier_media)_http_[1-5]\d{2}$/.test(message) ? message : "supplier_sync_failed";
}

function failureCategory(code: string, stage: NonNullable<CatalogSyncDiagnostics["failure"]>["stage"]): NonNullable<CatalogSyncDiagnostics["failure"]>["category"] {
  if (code === "gallery_archive_storage_unavailable") return "resource_or_runtime";
  if (code === "archive_batch_requires_resume") return "resource_or_runtime";
  if (/^(?:archive_source|supplier_media)_http_/.test(code)) return "provider";
  if (code.includes("not_authorized") || code.includes("missing_sergey_key")) return "authorization";
  if (code.includes("transport") || code.includes("timeout")) return "transport";
  if (code.includes("provider")) return "provider";
  if (code.includes("invalid_sergey") || code.includes("invalid_spa_response")) return "invalid_response";
  if (code.startsWith("invalid_catalog") || code.includes("missing_catalog") || code === "catalog_content_requires_review") return "invalid_data";
  if (stage === "catalog_read" || stage === "candidate_stage" || stage === "publish") return "database";
  if (stage === "source_fetch" && code === "supplier_sync_failed") return "resource_or_runtime";
  return "unknown";
}

export async function runSupplierCatalogSync(db: D1Database, input: {
  id: string;
  world: SupplierCatalogWorld;
  source: string;
  baseline: SupplierCatalogEntry[];
  loadBaseline?:()=>Promise<SupplierCatalogEntry[]>;
  fetchCandidate: (previous: SupplierCatalogEntry[]) => Promise<CatalogCandidate>;
  validateCandidate?: (entries: SupplierCatalogEntry[], previous: SupplierCatalogEntry[]) => Promise<void | string[]>;
  reuseUnchangedDetails?: boolean;
  deferActivation?: boolean;
  now?: () => Date;
}) {
  const now = input.now || (() => new Date());
  const startedAt = now().toISOString();
  const startedMs = Date.parse(startedAt);
  const lockUntil = new Date(Date.parse(startedAt) + 15 * 60_000).toISOString();
  const acquired = await beginSupplierCatalogRun(db, { id: input.id, world: input.world,
    source: input.source, startedAt, lockUntil });
  if (!acquired) return { status: "skipped" as const, world: input.world, id: input.id };
  let diagnostics: CatalogSyncDiagnostics | undefined;
  let stage: NonNullable<CatalogSyncDiagnostics["failure"]>["stage"] = "source_fetch";
  let completed = 0;
  let total: number | undefined;
  const checkpoint = () => input.deferActivation
    ? recordCatalogPreparationCheckpoint(db, input.id, input.world, stage, now().toISOString())
    : undefined;
  async function prepareCandidate() {
    stage = "catalog_read";
    const active = await readSupplierCatalog(db, input.world);
    const previous = active?.entries || (input.loadBaseline ? await input.loadBaseline() : input.baseline);
    if (!previous.length) throw new Error("missing_catalog_baseline");
    stage = "source_fetch";
    await checkpoint();
    const rawCandidate = await input.fetchCandidate(previous);
    const { entries: protectedEntries, retained } = preserveCatalogAmenityScopes(input.world, previous, rawCandidate.entries);
    const candidate = { ...rawCandidate, entries: protectedEntries };
    stage = "candidate_validation";
    total = candidate.entries.length;
    if (!Number.isFinite(Date.parse(candidate.fetchedAt)) || Date.parse(candidate.fetchedAt) > now().getTime()) {
      throw new Error("invalid_catalog_timestamp");
    }
    stage = "candidate_compare";
    await checkpoint();
    const diff = compareSupplierCatalogEntries(input.world, previous, candidate.entries);
    diagnostics = catalogInventoryDiagnostics(input.world, previous, candidate.entries, diff.changed);
    if (retained.length) diagnostics = { ...diagnostics, amenityRetention: { total: retained.length, scopes: retained } };
    if(candidate.deferredDetailIds?.length)diagnostics={...diagnostics,deferredDetails:{supplierIds:candidate.deferredDetailIds,truncated:candidate.deferredDetailIdsTruncated===true}};
    if(candidate.sourceInventory && diff.removed.length && !explicitInactiveRemoval(previous,candidate.entries,candidate.sourceInventory))throw new Error("catalog_removal_requires_review");
    const authoritativeDetails = new Set<number>();
    const previousById = new Map(previous.map(entry => [entry.supplierId, entry]));
    for (const entry of rawCandidate.entries) if (await validSupplierDetailProof(entry.detailProof, entry, now(), previousById.get(entry.supplierId))) authoritativeDetails.add(entry.supplierId);
    const allContentIssues=catalogContentIntegrityIssues(input.world,previous,candidate.entries);
    const replacedIds=new Set(allContentIssues.filter(issue=>authoritativeDetails.has(issue.supplierId)).map(issue=>issue.supplierId));
    if(replacedIds.size)diagnostics={...diagnostics,contentReplacements:rawCandidate.entries.filter(entry=>replacedIds.has(entry.supplierId)).map(entry=>({supplierId:entry.supplierId,created:entry.detailProof!.created,rawFingerprint:entry.detailProof!.rawFingerprint,normalizedFingerprint:entry.detailProof!.normalizedFingerprint,contract:entry.detailProof!.contract}))};
    const contentIssues = allContentIssues.filter(issue => !authoritativeDetails.has(issue.supplierId));
    if (contentIssues.length) {
      diagnostics = { ...diagnostics, contentIntegrity: { total: contentIssues.length,
        issues: contentIssues, truncated: contentIssues.length >= 100 } };
      throw new Error("catalog_content_requires_review");
    }
    const previousChildCount = previous.reduce((count, entry) => count + children(input.world, entry).length, 0);
    if (!catalogRemovalWithinGuard(diff.before, diff.removed.length, previousChildCount, diff.removedChildren.length)
      && !(input.world === "spa" && approvedSpaCatalogTransition(previous, candidate.entries))
      && !reviewedInactiveTransition(input.world, previous, candidate.entries, candidate.sourceInventory)) {
      throw new Error("catalog_removal_requires_review");
    }
    if (input.world === "spa" && !spaMediaWithinGuard(previous, candidate.entries)) {
      throw new Error("catalog_media_requires_review");
    }
    stage = "media_archive";
    await checkpoint();
    const galleryFiles = await input.validateCandidate?.(candidate.entries, previous);
    const reuse = active && input.reuseUnchangedDetails ? {
      runId: active.activeRunId,
      detailIds: new Set(candidate.entries.filter(entry => entry.detail != null
        && entry.detail === previousById.get(entry.supplierId)?.detail).map(entry => entry.supplierId)),
    } : undefined;
    if (!input.deferActivation) return { mode: "immediate" as const, active, previous, candidate, diff, reuse };
    const plan = planSupplierCatalogActivation({
      world: input.world, baseRunId: active?.activeRunId ?? null, baseAcceptedAt: active?.acceptedAt ?? null,
      previous, candidate: candidate.entries, added: diff.added, changed: diff.changed, removed: diff.removed.length,
      sourceInventory: candidate.sourceInventory, diagnostics,
    });
    if (galleryFiles?.length) plan.galleryFiles = galleryFiles;
    // The staging loop only needs summaries plus changed detail bytes. Drop
    // the parsed previous generation before sending D1 write batches.
    const entries = candidate.entries.map(({ supplierId, summary, detail }) => ({
      supplierId, summary, ...(reuse?.detailIds.has(supplierId) ? {} : { detail }),
    }));
    return { mode: "deferred" as const, entries, plan, diff, reuse, fetchedAt: candidate.fetchedAt };
  }

  try {
    const prepared = await prepareCandidate();
    const entries = prepared.mode === "deferred" ? prepared.entries : prepared.candidate.entries;
    stage = "candidate_stage";
    await checkpoint();
    const batchSize = input.world === "vacations" ? (prepared.reuse && prepared.mode === "deferred" ? 128 : 8) : 40;
    for (let index = 0; index < entries.length; index += batchSize) {
      await stageSupplierCatalogEntries(db, input.id, input.world, entries.slice(index, index + batchSize), prepared.reuse);
      completed = Math.min(entries.length, index + batchSize);
    }
    stage = "publish";
    await checkpoint();
    if (prepared.mode === "deferred") {
      await saveCatalogActivationPlan(db, input.id, input.world, now().toISOString(), prepared.plan);
      return { status: "ready" as const, world: input.world, id: input.id, diff: prepared.diff, fetchedAt: prepared.fetchedAt,
        ...(prepared.plan.galleryFiles?.length ? { pendingGallery: true } : {}) };
    }
    const { candidate, previous, diff } = prepared;
    await acceptSupplierCatalogRun(db, { id: input.id, world: input.world,
      expectedCount: candidate.entries.length, added: diff.added, changed: diff.changed,
      removed: diff.removed.length, finishedAt: now().toISOString(), baseline: input.baseline,
      previous, candidate: candidate.entries, sourceInventory: candidate.sourceInventory, diagnostics,
      approvedRemoval: input.world === "spa" && approvedSpaCatalogTransition(previous, candidate.entries) });
    return { status: "accepted" as const, world: input.world, id: input.id, diff, fetchedAt: candidate.fetchedAt };
  } catch (error) {
    if (error instanceof SpaEditorialReviewError) diagnostics = { ...diagnostics, ...error.diagnostics };
    if (error instanceof SupplierCatalogRedirectError || error instanceof SpaCatalogJsonError) diagnostics = error.diagnostics;
    const code = errorCode(error);
    diagnostics = { ...diagnostics, failure: {
      stage, category: failureCategory(code, stage),
      elapsedMs: Math.max(0, now().getTime() - startedMs),
      ...(stage === "candidate_stage" ? { completed, ...(total !== undefined ? { total } : {}) } : {}),
      retryable: code !== "gallery_archive_storage_unavailable"
        && ["transport", "provider", "resource_or_runtime", "database", "unknown"].includes(failureCategory(code, stage)),
    } };
    const status = code.includes("removal") || code === "catalog_media_requires_review" || code === "catalog_editorial_requires_review"
      || code === "catalog_content_requires_review"
      || code.startsWith("invalid_catalog") ? "rejected" : "failed";
    await finishSupplierCatalogRun(db, { id: input.id, world: input.world,
      status,
      errorCode: code, finishedAt: now().toISOString(), diagnostics });
    return { status, world: input.world, id: input.id, errorCode: code, ...(diagnostics ? { diagnostics } : {}) };
  }
}
