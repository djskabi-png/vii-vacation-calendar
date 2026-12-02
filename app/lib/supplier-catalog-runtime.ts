import type { D1Database, R2Bucket } from "../../types/cloudflare-runtime";
import { createSergeyPublicCatalogClient } from "./sergey-public-catalog-client.ts";
import { createSergeyRoomsCatalogClient } from "./sergey-rooms-catalog-client.ts";
import { createSpaPlusCatalogClient } from "./spaplus-catalog-client.ts";
import { runSupplierCatalogSync } from "./supplier-catalog-sync.ts";
import { validateSpaEditorialCandidate } from "./spa-editorial-policy.ts";
import { acceptSingleSupplierPlace, beginSupplierCatalogRun, finishSupplierCatalogRun, readSupplierCatalog, readSupplierCatalogEntry, readSupplierCatalogState, supplierCanonicalPath, type SupplierCatalogEntry, type SupplierCatalogWorld } from "./supplier-catalog-store.ts";
import { catalogInventoryDiagnostics, sanitizeCatalogDiagnostics, type CatalogSyncDiagnostics } from "./supplier-catalog-diagnostics.ts";
import { preserveCatalogAmenityScopes } from "./catalog-amenity-continuity.ts";
import { legacyGalleryFilename } from "./legacy-gallery-media.ts";
import {validSupplierDetailProof} from './supplier-detail-contract.ts';
import { compareSupplierCatalogEntries, catalogContentIntegrityIssues, catalogRemovalWithinGuard } from "./supplier-catalog-sync.ts";
import { archiveGalleryCandidate, galleryArchiveDelta } from "./gallery-candidate-archive.ts";
import { archiveNewSupplierMediaCandidate } from "./supplier-media-candidate-archive.ts";
import { publicCatalogEntryAllowed } from "./public-catalog-policy.ts";

export const catalogWorlds: SupplierCatalogWorld[] = ["vacations", "events", "rooms", "spa"];

export function isCatalogWorld(value: unknown): value is SupplierCatalogWorld {
  return typeof value === "string" && catalogWorlds.includes(value as SupplierCatalogWorld);
}

export function supplierDetailRefreshLimit(world: SupplierCatalogWorld, source: "manual" | "scheduled" | "retry") {
  // Vacation details are the largest supplier payload. Both manual and
  // scheduled pulls use a small rotating subset after the observed manual
  // memory failure; every unrefreshed detail remains in the accepted snapshot.
  return world === "vacations" ? 4 : undefined;
}

export async function bundledCatalogBaseline(world: SupplierCatalogWorld): Promise<SupplierCatalogEntry[]> {
  if (world === "spa") return (await import('./catalog-baseline-spa.ts')).entries();
  if (world === "rooms") return (await import('./catalog-baseline-rooms.ts')).entries();
  return (await import('./catalog-baseline-sergey.ts')).entries(world);
}

async function secret(name: "SERGEY_VII_API_TOKEN" | "SPAPLUS_VII_API_KEY") {
  try {
    const runtime = await import("cloudflare:workers");
    const value = (runtime.env as unknown as Record<string, string | undefined>)[name];
    if (value) return value;
  } catch { /* Local tests have no Cloudflare bindings. */ }
  return process.env[name] || "";
}

type CatalogMediaOptions = { mediaArchive?: { bucket: R2Bucket; fetchImpl?: typeof fetch }; fetchImpl?: typeof fetch };

async function validateCatalogMedia(world: SupplierCatalogWorld, previous: SupplierCatalogEntry[],
  entries: SupplierCatalogEntry[], options: CatalogMediaOptions | undefined, fullCatalog: boolean) {
  let archive = options?.mediaArchive;
  if (!archive) try {
    const runtime = await import("cloudflare:workers");
    const bucket = (runtime.env as unknown as { UPLOADS?: R2Bucket }).UPLOADS;
    if (bucket) archive = { bucket };
  } catch { /* Explicit fetch fixtures have no production bindings. */ }
  if (!archive) {
    if (!options?.fetchImpl) throw new Error("gallery_archive_storage_unavailable");
    return;
  }
  let capturePlan = false;
  try {
    const { env } = await import("cloudflare:workers");
    capturePlan = fullCatalog && (env as unknown as { VII_OWNER_STAGING_CATALOG_QA?: string }).VII_OWNER_STAGING_CATALOG_QA === "1";
  } catch { /* Local fixtures do not have Worker runtime bindings. */ }
  const previousMedia = { detail: { rooms: previous } };
  const candidateMedia = { detail: { rooms: entries } };
  const stageGallery = world === "vacations" && fullCatalog;
  if (!stageGallery) await archiveGalleryCandidate({ previous: previousMedia, candidate: candidateMedia, bucket: archive.bucket, fetchImpl: archive.fetchImpl,
    resumeScope: world === "vacations" || world === "events" ? world : undefined, capturePlan });
  await archiveNewSupplierMediaCandidate({ previous: previousMedia, candidate: candidateMedia, bucket: archive.bucket, fetchImpl: archive.fetchImpl });
  if (stageGallery) return galleryArchiveDelta(previousMedia, candidateMedia).files;
}

async function refreshSupplierPlace(db: D1Database, world: "vacations" | "events", supplierId: number,
  options?: CatalogMediaOptions & { now?: () => Date; runId?: string }) {
  const now = options?.now ?? (() => new Date());
  const id = options?.runId ?? crypto.randomUUID();
  const started = now();
  const acquired = await beginSupplierCatalogRun(db, {
    id, world, source: "manual-place", startedAt: started.toISOString(),
    lockUntil: new Date(started.getTime() + 2 * 60_000).toISOString(),
  });
  if (!acquired) return { status: "skipped" as const, world, id };
  let diagnostics: CatalogSyncDiagnostics | undefined;
  try {
    const state = await readSupplierCatalogState(db, world);
    const accepted = await readSupplierCatalogEntry(db, world, supplierId);
    if (!state?.activeRunId || !accepted) throw new Error("invalid_supplier_refresh");
    const previous = { supplierId, summary: accepted.summary, detail: accepted.detail };
    const client = createSergeyPublicCatalogClient({
      apiKey: await secret("SERGEY_VII_API_TOKEN"), fetchImpl: options?.fetchImpl, now,
      inspectionSupplierId: supplierId, onlyInspectedDetail: true, retainUnprovedDetails: false,
    });
    const candidate = await client.fetchCandidate(world, [previous]);
    const replacement = candidate.entries[0];
    if (!replacement || replacement.supplierId !== supplierId || !publicCatalogEntryAllowed(replacement.summary)) {
      throw new Error("invalid_supplier_refresh");
    }
    if (!await validSupplierDetailProof(replacement.detailProof, replacement, now(), previous)) {
      throw new Error("catalog_content_requires_review");
    }
    const { retained } = preserveCatalogAmenityScopes(world, [previous], [replacement]);
    if (retained.length) {
      diagnostics = { amenityRetention: { total: retained.length, scopes: retained } };
      throw new Error("catalog_content_requires_review");
    }
    await validateCatalogMedia(world, [previous], [replacement], options, false);
    await acceptSingleSupplierPlace(db, { id, world, activeRunId: state.activeRunId, entry: replacement, finishedAt: now().toISOString() });
    return { status: "accepted" as const, id, world, supplierId, placePath: supplierCanonicalPath(world, supplierId) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const errorCode = /^[a-z_]{1,100}$/.test(message) ? message : "supplier_sync_failed";
    const status = errorCode === "catalog_content_requires_review" ? "rejected" : "failed";
    await finishSupplierCatalogRun(db, { id, world, status, errorCode, finishedAt: now().toISOString(), diagnostics });
    return { status, id, world, errorCode, ...(diagnostics ? { diagnostics } : {}) } as const;
  }
}

export async function syncSupplierCatalogWorld(db: D1Database, world: SupplierCatalogWorld,
  source: "manual" | "scheduled" | "retry", options?: { fetchImpl?: typeof fetch; now?: () => Date; runId?: string; detailSupplierId?:number; mediaArchive?: { bucket: R2Bucket; fetchImpl?: typeof fetch } }) {
  const target=options?.detailSupplierId;
  if(target!==undefined&&(source!=='manual'||(world!=='vacations'&&world!=='events')||!Number.isSafeInteger(target)||target<1))throw new Error('invalid_supplier_refresh');
  if (target !== undefined && (world === "vacations" || world === "events")) {
    return refreshSupplierPlace(db, world, target, options);
  }
  const apiKey = await secret(world === "spa" ? "SPAPLUS_VII_API_KEY" : "SERGEY_VII_API_TOKEN");
  const client = world === "spa"
    ? createSpaPlusCatalogClient({ apiKey, fetchImpl: options?.fetchImpl })
    : world === "rooms"
      ? createSergeyRoomsCatalogClient({ apiKey, fetchImpl: options?.fetchImpl })
      : createSergeyPublicCatalogClient({ apiKey, fetchImpl: options?.fetchImpl,
        detailRefreshLimit: supplierDetailRefreshLimit(world, source),forceDetailRefresh:source==='manual', now:options?.now });
  return runSupplierCatalogSync(db, {
    id: options?.runId || crypto.randomUUID(), world, source,
    baseline: [], loadBaseline: () => bundledCatalogBaseline(world),
    deferActivation: world === "vacations" || world === "events",
    // The vacation reader shares unchanged detail objects with the pinned
    // active generation and the media validators only inspect those objects.
    reuseUnchangedDetails: world === "vacations",
    validateCandidate: async (entries, previous) => {
      if (world === "spa") await validateSpaEditorialCandidate(entries);
      return validateCatalogMedia(world, previous, entries, options, true);
    },
    fetchCandidate: async (previous) => {
      if(world!=="vacations"&&world!=="events")return (client as ReturnType<typeof createSpaPlusCatalogClient> | ReturnType<typeof createSergeyRoomsCatalogClient>).fetchCandidate();
      const candidate=await (client as ReturnType<typeof createSergeyPublicCatalogClient>).fetchCandidate(world,previous);
      return candidate;
    },
    now: options?.now,
  });
}

/** Read-only provider comparison. It deliberately never stages or accepts a candidate. */
export async function inspectSupplierCatalogSummary(db: D1Database, world: "rooms" | "spa", supplierId: number) {
  const accepted = await readSupplierCatalogEntry(db, world, supplierId);
  if (!accepted) throw new Error("invalid_supplier_inspection");
  const candidate = world === "spa"
    ? await createSpaPlusCatalogClient({ apiKey: await secret("SPAPLUS_VII_API_KEY") }).fetchCandidate()
    : await createSergeyRoomsCatalogClient({ apiKey: await secret("SERGEY_VII_API_TOKEN") }).fetchCandidate(supplierId);
  const source = candidate.entries.find(entry => entry.supplierId === supplierId);
  if (!source) return { world, supplierId, fetchedAt: candidate.fetchedAt, presentAtSource: false };
  function fields(summary: unknown) {
    const row = summary as Record<string, unknown>;
    const media = world === "spa" ? row.gallery : row.images;
    const rooms = Array.isArray(row.rooms) ? row.rooms : [];
    return {
      galleryCount: Array.isArray(media) ? media.length : 0,
      sharedFeatures: Array.isArray(row.features) ? row.features.length : 0,
      facilityIds: Array.isArray(row.facilityIds) ? row.facilityIds.length : 0,
      units: rooms.map(room => ({ id: room.id, features: room.features?.length ?? 0, photos: room.images?.length ?? 0, rates: room.rates?.length ?? 0 })),
      packages: Array.isArray(row.packages) ? row.packages.map(pack => ({ id: pack.id, price: pack.price })) : [],
      opening: Array.isArray(row.opening) ? row.opening : [],
    };
  }
  return { world, supplierId, fetchedAt: candidate.fetchedAt, presentAtSource: true,
    source: fields(source.summary), accepted: fields(accepted.summary),
    ...("inspectedAmenityShape" in candidate ? { sourceAmenityShape: candidate.inspectedAmenityShape } : {}) };
}

export async function inspectSupplierCatalogWorld(db: D1Database, world: Extract<SupplierCatalogWorld, "vacations" | "events">,
  options?: { fetchImpl?: typeof fetch; now?: () => Date; apiKey?: string; supplierId?:number }) {
  const supplierId = options?.supplierId;
  const acceptedPlace = supplierId === undefined ? null : await readSupplierCatalogEntry(db, world, supplierId);
  if (supplierId !== undefined && !acceptedPlace) throw new Error("invalid_supplier_inspection");
  const previous = acceptedPlace
    ? [{ supplierId: acceptedPlace.supplierId, summary: acceptedPlace.summary, detail: acceptedPlace.detail }]
    : (await readSupplierCatalog(db, world))?.entries;
  if (!previous?.length) throw new Error("missing_catalog_baseline");
  const apiKey = options?.apiKey || await secret("SERGEY_VII_API_TOKEN");
  const client = createSergeyPublicCatalogClient({ apiKey, fetchImpl: options?.fetchImpl,
    now: options?.now, detailRefreshLimit: supplierDetailRefreshLimit(world, "scheduled"), retainUnprovedDetails: false,
    inspectionSupplierId: supplierId, onlyInspectedDetail: supplierId !== undefined });
  const candidate = await client.fetchCandidate(world, previous);
  const diff = compareSupplierCatalogEntries(world, previous, candidate.entries);
  const childCount = (entries: SupplierCatalogEntry[]) => entries.reduce((total, entry) => {
    const detail = entry.detail && typeof entry.detail === "object" ? entry.detail as Record<string, unknown> : {};
    const rows = Array.isArray(detail.rooms) ? detail.rooms : [];
    return total + rows.length;
  }, 0);
  const authoritativeDetails = new Set<number>();
  const previousById = new Map(previous.map(entry => [entry.supplierId, entry]));
  for(const entry of candidate.entries)if(await validSupplierDetailProof(entry.detailProof,entry,options?.now?.()||new Date(),previousById.get(entry.supplierId)))authoritativeDetails.add(entry.supplierId);
  const contentIssues = catalogContentIntegrityIssues(world, previous, candidate.entries).filter(issue=>!authoritativeDetails.has(issue.supplierId));
  const { retained } = preserveCatalogAmenityScopes(world, previous, candidate.entries);
  const imageIssueIds = new Set(contentIssues.filter((issue) => issue.path === "detail.images").map((issue) => issue.supplierId));
  const nextById = new Map(candidate.entries.map((entry) => [entry.supplierId, entry]));
  const selectedDetail = supplierId !== undefined ? nextById.get(supplierId) : undefined;
  const amenityInspection = selectedDetail && authoritativeDetails.has(selectedDetail.supplierId) ? (() => {
    const summary = selectedDetail.summary as { name?: string };
    const detail = selectedDetail.detail as { features?: unknown[]; featureGroups?: Array<{ title: string; items: unknown[] }>; rooms?: unknown[] };
    return { name: summary.name, sharedFeatures: detail.features?.length ?? 0,
      groups: (detail.featureGroups || []).map(group => ({ title: group.title, count: group.items.length })),
      rooms: detail.rooms?.length ?? 0 };
  })() : undefined;
  const missingMediaEvidence = previous.flatMap((old) => {
    const next = nextById.get(old.supplierId);
    if (!next || !imageIssueIds.has(old.supplierId)) return [];
    const oldDetail = old.detail && typeof old.detail === "object" ? old.detail as Record<string, unknown> : {};
    const nextDetail = next.detail && typeof next.detail === "object" ? next.detail as Record<string, unknown> : {};
    const oldImages = Array.isArray(oldDetail.images) ? oldDetail.images : [];
    const nextImages = Array.isArray(nextDetail.images) ? nextDetail.images : [];
    const nextNames = new Set(nextImages.map(legacyGalleryFilename).filter(Boolean));
    const removed = oldImages.map(legacyGalleryFilename).filter((name): name is string => Boolean(name) && !nextNames.has(name));
    const unique = [...new Set(removed)];
    return unique.length ? [{ supplierId: old.supplierId, oldImageCount: oldImages.length, newImageCount: nextImages.length,
      removedTrustedFilenames: unique.slice(0, 10), removedTrustedFilenamesTruncated: unique.length > 10 }] : [];
  });
  return { world, fetchedAt: candidate.fetchedAt, ...(amenityInspection ? { amenityInspection } : {}),
    ...(candidate.sharedAmenityEvidence ? { sharedAmenityEvidence: candidate.sharedAmenityEvidence } : {}),
    ...(candidate.unitAmenityEvidence ? { unitAmenityEvidence: candidate.unitAmenityEvidence } : {}),
    ...(candidate.eventAmenityShape ? { eventAmenityShape: candidate.eventAmenityShape } : {}), sourceInventory: candidate.sourceInventory, authoritativeDetailIds:[...authoritativeDetails],deferredDetailIds:candidate.deferredDetailIds,deferredDetailIdsTruncated:candidate.deferredDetailIdsTruncated,detailProofIssues:candidate.detailProofIssues, diff: {
    before: diff.before, candidate: diff.after, added: diff.added, changed: diff.changed,
    removed: diff.removed.slice(0, 100), removedTruncated: diff.removed.length > 100,
    removedChildren: diff.removedChildren.slice(0, 100), removedChildrenTruncated: diff.removedChildren.length > 100,
    removalWithinGuard: catalogRemovalWithinGuard(diff.before, diff.removed.length,
      childCount(previous), diff.removedChildren.length),
  }, contentIssues: contentIssues.slice(0, 100), contentIssuesTruncated: contentIssues.length >= 100,
    missingMediaEvidence: missingMediaEvidence.slice(0, 10), missingMediaEvidenceTotal: missingMediaEvidence.length,
    missingMediaEvidenceTruncated: missingMediaEvidence.length > 10,
    diagnostics: sanitizeCatalogDiagnostics({ ...catalogInventoryDiagnostics(world, previous, candidate.entries, diff.changed),
      ...(retained.length ? { amenityRetention: { total: retained.length, scopes: retained } } : {}) }) };
}
