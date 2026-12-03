import type { D1Database, R2Bucket } from "../../types/cloudflare-runtime";
import { supplierBusinessAmenityGroups } from "./live-business-amenities.ts";
import { readCachedBusinessAmenities } from "./business-amenities-cache.ts";
import { fetchGalleryAuditSource } from "./gallery-api-audit-job.ts";
import { placeAmenityWorlds, projectPlaceAmenityLabels, readPlaceAmenityInventory, type PlaceAmenityWorld } from "./place-amenity-gaps.ts";
import { putPacedR2Json } from "./r2-json-cas.ts";
import { buildSergeyAmenityIndex, sergeyAmenityGroups, sergeyAmenityLabels } from "./sergey-amenities.ts";
import { sourceFacilities } from "./spaplus-catalog-client.ts";

type ProviderEnv = { SERGEY_VII_API_TOKEN?: string; SPAPLUS_VII_API_KEY?: string };
type Service = { db: D1Database; bucket: R2Bucket; env: ProviderEnv; fetchImpl?: typeof fetch };
type Target = { world: PlaceAmenityWorld; supplierId: number; name: string | null; published: string[] };
type Source = { observedAt: string; endpoint: string; hash: string; labels: string[]; received: number | null; unresolved: number; facilityIds?: number[]; groups?: ReturnType<typeof sergeyAmenityGroups>; providerAttributes?: { id?: number; description?: string; shown: boolean }[] };
type WorldContext = { short: Record<number, Source>; types?: unknown; detailed: boolean };
export type AmenityParityRow = Pick<Target, "world" | "supplierId" | "name"> & {
  short: Source | null; detail: Source | null; officialPage?: Source; published: string[];
  missing: string[]; shortOnly: string[]; status: "gap" | "review" | "matches"; reason?: string;
};
type Job = {
  id: string; startedAt: string; finishedAt?: string; state: "running" | "complete" | "stopped";
  inventory: Target[]; rows: AmenityParityRow[]; generations: Record<string, string>;
  failures: Partial<Record<PlaceAmenityWorld, string>>; leaseUntil?: number; previousCompleteId?: string;
};
const namespace = "vii-place-amenity-parity/v1/";
const jobKey = namespace + "current.json";
const historyKey = (id: string) => namespace + "runs/" + id + ".json";
const officialSpaKey = (id: string) => namespace + "spa-public/" + id + ".json";
const contextKey = (id: string, world: PlaceAmenityWorld) => namespace + "sources/" + id + "/" + world + ".json";
const metadata = { contentType: "application/json", cacheControl: "private, no-store" };
const root = "https://bizonline.co.il/api/ai/vii";
const expiryMs = 4 * 60 * 60_000;
const weekMs = 7 * 24 * 60 * 60_000;
const record = (input: unknown) => input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
const safeReason = (error: unknown) => error instanceof Error && /^[a-z_0-9:-]{1,90}$/.test(error.message) ? error.message : "audit_read_failed";
const normalized = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("he");
const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");

function labelInPublished(label: string, projected: Set<string>) {
  const key = normalized(label);
  if (projected.has(key)) return true;
  // Some accepted Hebrew labels combine a facility with a second item.
  // Match the second item only when written as an explicit conjunction.
  return key.startsWith("ו") && [...projected].some(value => value.endsWith(" - " + key));
}

export function comparePlaceAmenityEvidence(target: Target, short: Source | null, detail: Source | null, independentDetail: boolean): AmenityParityRow {
  const projected = new Set(target.published.map(normalized));
  const detailKeys = new Set((detail?.labels || []).map(normalized));
  const missing = (independentDetail ? detail?.labels : short?.labels)?.filter(label => !labelInPublished(label, projected)) ?? [];
  const shortOnly = independentDetail ? (short?.labels || []).filter(label => !detailKeys.has(normalized(label))) : [];
  const reason = !short || independentDetail && !detail ? "source_unavailable"
    : short.unresolved || detail?.unresolved ? "unmapped_source_attributes"
    : shortOnly.length ? "list_and_detail_differ"
    : !(detail?.labels.length || short.labels.length) ? "supplier_has_no_place_labels" : undefined;
  return { ...target, short, detail, missing, shortOnly, status: missing.length ? "gap" : reason ? "review" : "matches", ...(reason ? { reason } : {}) };
}

async function storedJob(bucket: R2Bucket, key = jobKey) {
  const object = await bucket.get(key);
  return object ? { value: JSON.parse(await object.text()) as Job, etag: object.etag, uploaded: object.uploaded } : null;
}
function summary(job: Job) {
  return { id: job.id, startedAt: job.startedAt, finishedAt: job.finishedAt, state: job.state, total: job.inventory.length,
    checked: job.rows.length, gaps: job.rows.filter(row => row.status === "gap").length,
    review: job.rows.filter(row => row.status === "review").length,
    coverage: placeAmenityWorlds.map(world => {
      const rows = job.rows.filter(row => row.world === world);
      return { world, total: job.inventory.filter(row => row.world === world).length, checked: rows.length,
        ...(job.failures[world] ? { failure: job.failures[world] } : {}),
        short: rows.filter(row => !!row.short).length, detail: world === "spa" ? null : rows.filter(row => !!row.detail).length,
        officialPage: world === "spa" ? rows.filter(row => !!row.officialPage).length : null };
    }),
  };
}
type SpaPageEvidence = Record<string, Source>;

function addSpaPageEvidence(row: AmenityParityRow, officialPage?: Source): AmenityParityRow {
  if (!officialPage) return row;
  const projected = new Set(row.published.map(normalized));
  const missing = [...new Set([...row.missing, ...officialPage.labels.filter(label => !labelInPublished(label, projected))])];
  return { ...row, officialPage, missing, status: missing.length ? "gap" : "matches", reason: undefined };
}

export async function readAmenityParity(bucket: R2Bucket, filter: { id?: string; q?: string; offset?: number; all?: boolean; view?: string; completed?: boolean } = {}) {
  let stored = await storedJob(bucket, filter.id ? historyKey(filter.id) : jobKey);
  if (filter.completed && stored && stored.value.state !== "complete") {
    stored = stored.value.previousCompleteId ? await storedJob(bucket, historyKey(stored.value.previousCompleteId)) : null;
  }
  if (!stored) return null;
  const supplement = stored.value.state === "complete" ? await bucket.get(officialSpaKey(stored.value.id)) : null;
  const spaPageEvidence = supplement ? JSON.parse(await supplement.text()) as SpaPageEvidence : {};
  const job = { ...stored.value, rows: stored.value.rows.map(row => {
    if (row.world === "spa") return addSpaPageEvidence(row, spaPageEvidence[row.supplierId]);
    const projected = new Set(row.published.map(normalized));
    if (!row.missing.some(label => labelInPublished(label, projected))) return row;
    return comparePlaceAmenityEvidence({ world: row.world, supplierId: row.supplierId, name: row.name, published: row.published },
      row.short, row.detail, true);
  }) };
  const q = (filter.q || "").trim().toLocaleLowerCase("he");
  const rows = job.rows.filter(row => (!q || String(row.supplierId) === q || row.name?.toLocaleLowerCase("he").includes(q))
    && (filter.all || filter.view === "all" || row.status === (filter.view === "review" ? "review" : "gap")));
  const offset = filter.offset ?? 0;
  return { ...summary(job), generations: job.generations, matching: rows.length,
    rows: filter.all ? rows : rows.slice(offset, offset + 20), nextOffset: rows.length > offset + 20 ? offset + 20 : null };
}

export async function startAmenityParity(service: Service, minimumAgeMs = 0) {
  const previous = await storedJob(service.bucket);
  if (previous && (previous.value.state === "running" || Date.now() - Date.parse(previous.value.startedAt) < minimumAgeMs)) return summary(previous.value);
  const { places, states, unavailableWorlds } = await readPlaceAmenityInventory(service.db, { world: null, supplierId: null, name: "" });
  if (unavailableWorlds.length || !places.length) throw new Error("audit_catalog_incomplete");
  const inventory: Target[] = [];
  for (const place of places) {
    const { world, supplierId, name } = place;
    inventory.push({ world, supplierId, name, published: await projectPlaceAmenityLabels(place) });
  }
  const previousCompleteId = previous?.value.state === "complete" ? previous.value.id : previous?.value.previousCompleteId;
  const current: Job = { previousCompleteId, id: crypto.randomUUID(), state: "running", startedAt: new Date().toISOString(), inventory, rows: [], failures: {},
    generations: Object.fromEntries(states.map(state => [state.world, state.runId])) };
  const saved = await putPacedR2Json(service.bucket, jobKey, JSON.stringify(current), { httpMetadata: metadata,
    onlyIf: previous ? { etagMatches: previous.etag } : { etagDoesNotMatch: "*" } }, previous);
  if (!saved) throw new Error("audit_run_changed");
  return summary(current);
}

function supplierRead(service: Service, world: PlaceAmenityWorld, path = "") {
  const token = world === "spa" ? service.env.SPAPLUS_VII_API_KEY : service.env.SERGEY_VII_API_TOKEN;
  if (!token) throw new Error("provider_credential_unavailable");
  const url = world === "spa" ? new URL("https://www.spaplus.co.il/vii/?action=sites") : new URL(root + "/" + world + path);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (world === "spa") url.searchParams.set("key", token);
  else headers.Authorization = "Bearer " + token;
  return fetchGalleryAuditSource(url.href, headers, service.fetchImpl ?? fetch, world === "spa" ? 30_000 : 15_000);
}

function sergeySource(raw: unknown, types: ReturnType<typeof buildSergeyAmenityIndex>, stamp: Pick<Source, "observedAt" | "hash" | "endpoint">): Source {
  const entries = Array.isArray(raw) ? raw : null;
  return { ...stamp, labels: sergeyAmenityLabels(entries, types), received: entries?.length ?? null,
    groups: sergeyAmenityGroups(entries, types),
    providerAttributes: entries?.map(value => {
      const item = record(value);
      const rawId = typeof value === "number" || typeof value === "string" ? value : item.id ?? item.amenityID ?? item.amenityId;
      const id = Number(rawId);
      return { ...(Number.isSafeInteger(id) && id > 0 ? { id } : {}),
        ...(typeof item.description === "string" ? { description: item.description } : {}), shown: item.shown !== false };
    }),
    unresolved: entries?.filter(value => record(value).shown !== false && !sergeyAmenityLabels([value], types).length).length ?? 0 };
}

async function loadContext(service: Service, job: Job, world: PlaceAmenityWorld): Promise<WorldContext> {
  const key = contextKey(job.id, world);
  const existing = await service.bucket.get(key);
  if (existing) return JSON.parse(await existing.text()) as WorldContext;
  const short: WorldContext["short"] = {};
  const endpoint = world === "spa" ? "https://www.spaplus.co.il/vii/?action=sites" : root + "/" + world;
  let types: unknown;
  if (world === "spa") {
    const wire = await supplierRead(service, world);
    const parsed = record(JSON.parse(wire));
    if (parsed.status !== "ok" || !Object.keys(record(parsed.sites)).length) throw new Error("invalid_spa_inventory");
    const stamp = { observedAt: new Date().toISOString(), hash: await digest(wire), endpoint };
    for (const [id, site] of Object.entries(record(parsed.sites))) {
      if (Number(record(site).siteid) !== Number(id)) throw new Error("invalid_spa_identity");
      const fields = sourceFacilities(record(site));
      short[Number(id)] = { ...stamp, labels: fields.labels, facilityIds: fields.ids, received: fields.present ? fields.labels.length + fields.ids.length : null, unresolved: fields.ids.length };
    }
  } else {
    const taxonomy = await supplierRead(service, world, "/types");
    types = JSON.parse(taxonomy);
    if (!Array.isArray(record(types).amenities)) throw new Error("invalid_amenity_taxonomy");
    const index = buildSergeyAmenityIndex(types);
    const wire = await supplierRead(service, world);
    const inventory = record(JSON.parse(wire)).places;
    if (!Array.isArray(inventory) || !inventory.length) throw new Error("invalid_supplier_inventory");
    const stamp = { observedAt: new Date().toISOString(), hash: await digest(wire), endpoint };
    for (const value of inventory) {
      const item = record(value);
      if (item.active !== true) continue;
      const id = Number(item.siteID);
      if (!Number.isSafeInteger(id) || id < 1 || short[id]) throw new Error("invalid_supplier_identity");
      short[id] = sergeySource(item.shared_amenities, index, stamp);
    }
  }
  const context = { short, types, detailed: world !== "spa" };
  if (!await service.bucket.put(key, JSON.stringify(context), { httpMetadata: metadata, onlyIf: { etagDoesNotMatch: "*" } })) throw new Error("audit_context_conflict");
  return context;
}

async function inspectTarget(service: Service, target: Target, context: WorldContext, index: ReturnType<typeof buildSergeyAmenityIndex>,
    projectVacation?: (id: number, sourceGroups: ReturnType<typeof sergeyAmenityGroups>) => Promise<string[]>) {
  const short = context.short[target.supplierId] ?? null;
  if (!context.detailed || !short) return comparePlaceAmenityEvidence(target, short, null, context.detailed);
  try {
    const wire = await supplierRead(service, target.world, "/" + target.supplierId);
    const raw = record(JSON.parse(wire));
    if (Number(raw.id) !== target.supplierId || raw.active !== true) throw new Error("invalid_supplier_detail_identity");
    const detail = sergeySource(raw.shared_amenities, index,
      { observedAt: new Date().toISOString(), hash: await digest(wire), endpoint: short.endpoint + "/" + target.supplierId });
    const published = projectVacation
      ? await projectVacation(target.supplierId, supplierBusinessAmenityGroups(detail.groups ?? [], short.groups ?? []))
      : target.published;
    return comparePlaceAmenityEvidence({ ...target, published }, short, detail, true);
  } catch (error) {
    const row = comparePlaceAmenityEvidence(target, short, null, true);
    return { ...row, reason: safeReason(error) };
  }
}

export async function stepAmenityParity(service: Service, runId?: string) {
  const previous = await storedJob(service.bucket);
  if (!previous || previous.value.state !== "running") return previous ? summary(previous.value) : null;
  const job = previous.value;
  if (runId && job.id !== runId) throw new Error("audit_run_changed");
  const now = Date.now();
  if ((job.leaseUntil || 0) > now) return summary(job);
  // Do not reissue supplier calls if a previous batch stopped before checkpointing.
  if (job.leaseUntil || now - Date.parse(job.startedAt) >= expiryMs) {
    job.state = "stopped"; job.finishedAt = new Date(now).toISOString();
    await putPacedR2Json(service.bucket, jobKey, JSON.stringify(job), { httpMetadata: metadata, onlyIf: { etagMatches: previous.etag } }, previous);
    return summary(job);
  }
  job.leaseUntil = now + 90_000;
  const lock = await putPacedR2Json(service.bucket, jobKey, JSON.stringify(job), { httpMetadata: metadata, onlyIf: { etagMatches: previous.etag } }, previous);
  if (!lock) return summary(job);
  const from = job.rows.length;
  const world = job.inventory[from].world;
  const batch = job.inventory.slice(from, from + (world === "spa" ? 200 : 12)).filter(target => target.world === world);
  let context: WorldContext | null = null;
  try {
    context = await loadContext(service, job, world);
  } catch (error) {
    job.failures[world] = safeReason(error);
  }
  if (!context) {
    for (const target of job.inventory.slice(from).filter(place => place.world === world)) {
      job.rows.push({ ...comparePlaceAmenityEvidence(target, null, null, world !== "spa"), reason: job.failures[world] });
    }
  } else {
    const types = buildSergeyAmenityIndex(context.types);
    let projectVacation: Parameters<typeof inspectTarget>[4];
    if (world === "vacations") {
      const current = await readPlaceAmenityInventory(service.db, { world, supplierId: null, name: "", ids: batch.map(place => place.supplierId) });
      if (current.states[0]?.runId === job.generations[world]) {
        const placeById = new Map(current.places.map(place => [place.supplierId, place]));
        const cache = await readCachedBusinessAmenities(service.db, batch.map(place => place.supplierId),
          service.env.SERGEY_VII_API_TOKEN || "", job.generations[world]);
        projectVacation = async (id, groups) => {
          const place = placeById.get(id);
          if (!place) throw new Error("catalog_place_no_longer_available");
          return projectPlaceAmenityLabels(place, cache.get(id)?.groups ?? groups);
        };
      } else projectVacation = async () => { throw new Error("catalog_generation_changed"); };
    }
    // The previously published catalog already uses four concurrent supplier reads.
    for (let offset = 0; offset < batch.length; offset += 4) {
      const part = batch.slice(offset, offset + 4);
      const rows = await Promise.all(part.map(target => inspectTarget(service, target, context, types, projectVacation)));
      job.rows.push(...rows);
    }
  }
  delete job.leaseUntil;
  if (job.rows.length === job.inventory.length) {
    job.state = "complete"; job.finishedAt = new Date().toISOString();
    await service.bucket.put(historyKey(job.id), JSON.stringify(job), { httpMetadata: metadata, onlyIf: { etagDoesNotMatch: "*" } });
  }
  if (!await putPacedR2Json(service.bucket, jobKey, JSON.stringify(job), { httpMetadata: metadata, onlyIf: { etagMatches: lock.etag } }, lock)) throw new Error("audit_checkpoint_conflict");
  return summary(job);
}

export async function scheduledAmenityParity(service: Service) {
  const existing = await storedJob(service.bucket);
  if (!existing || existing.value.state === "stopped") return;
  if (existing.value.state === "running") await stepAmenityParity(service, existing.value.id);
  else if (Date.now() - Date.parse(existing.value.startedAt) >= weekMs) await startAmenityParity(service, weekMs);
}
