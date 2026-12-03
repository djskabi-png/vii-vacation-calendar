import type { D1Database, R2Bucket } from "../../types/cloudflare-runtime";
import { cachedDiscovery, DiscoverySnapshotMissingError, readCachedDiscovery } from "../lib/discovery-offer-cache.ts";
import { buildSergeyAmenityIndex, type SergeyAmenityIndex } from "../lib/sergey-amenities.ts";
import { getRequestExecutionContext } from "vinext/shims/request-context";
import type { SupplierCatalogEntry } from "../lib/supplier-catalog-store.ts";
import type { ApprovedFacilitiesSite, SupplierRoomDescriptions, SupplierSharedDescriptions } from "./verified-property-facilities.ts";

// The private, hash-checked BizOnline captures cover the approved rollout.
// New, validated reads take precedence over these captures.
const acceptedAudits = {
  11: "f3711d68-d67f-46a0-84d2-fddfac8dcd53",
  2236: "81ca63ac-79d5-4834-98f2-b01737d13d2d",
  1085: "d1baf8db-0369-40ea-b9b7-5c7fe5f33703",
  1011: "bbe4462c-5d6d-49f1-80cb-fb1e30d5062b",
} as const;

type VerifiedSupplierFacilities = { entry: SupplierCatalogEntry; descriptions: SupplierRoomDescriptions; sharedDescriptions: SupplierSharedDescriptions };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function identifier(value: unknown) {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function descriptionText(value: unknown) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").trim().replace(/\s+/g, " ") : "";
}

function dimensionParts(value: string) {
  return /^(\d+)\s*[x×]\s*(\d+)$/iu.exec(value)?.slice(1);
}

function projectScope(amenities: unknown, spaces: unknown, index: SergeyAmenityIndex, strict = false) {
  const groups = new Map<string, Set<string>>();
  const byTitle = new Map<string, { title: string; category: string; descriptions: Map<string, string> }>();
  function add(title: string, description: string, category: string) {
    if (!title || dimensionParts(title)) return;
    const group = groups.get(category) ?? new Set<string>();
    group.add(title);
    groups.set(category, group);
    if (!description || description.length > 160 || description === title) return;
    const dimensions = dimensionParts(description);
    const match = dimensions ? [...dimensions].sort().join("×") : description.toLocaleLowerCase("he");
    const key = title.toLocaleLowerCase("he");
    const entry = byTitle.get(key) ?? { title, category, descriptions: new Map<string, string>() };
    // A detail on a named space can repeat the same dimensions in reverse order.
    entry.descriptions.set(match, dimensions ? dimensions.join(" × ") : description);
    byTitle.set(key, entry);
  }
  for (const value of array(amenities)) {
    const item = record(value);
    if (item.shown === false) continue;
    const id = identifier(item.id ?? item.amenityID ?? item.amenityId ?? value);
    const definition = id && index.amenities.get(id);
    if (!definition && strict) throw new Error("unresolved_bizonline_facility");
    if (definition) add(definition.title, descriptionText(item.description), definition.category);
  }
  for (const value of array(spaces)) {
    const space = record(value);
    const category = descriptionText(space.title) || "מתקנים";
    for (const row of array(space.features)) {
      const feature = record(row);
      if (feature.shown !== false) add(descriptionText(feature.description), descriptionText(feature.details), category);
    }
  }
  return {
    groups: [...groups].map(([title, items]) => ({ title, items: [...items] })),
    descriptions: [...byTitle.values()].map(({ title, category, descriptions }) => ({ title, category, description: [...descriptions.values()].join(" / ") })),
  };
}

export function projectRoomDescriptions(detail: { rooms?: unknown }, taxonomy: unknown): SupplierRoomDescriptions {
  const index = buildSergeyAmenityIndex(taxonomy);
  return Object.fromEntries(array(detail.rooms).flatMap(value => {
    const room = record(value);
    const id = identifier(room.roomID);
    return id ? [[id, projectScope(room.amenities, room.spaces, index).descriptions]] : [];
  }));
}

export function projectBizOnlineFacilities(site: ApprovedFacilitiesSite, source: unknown, taxonomy: unknown): VerifiedSupplierFacilities {
  const detail = record(source);
  const index = buildSergeyAmenityIndex(taxonomy);
  if (identifier(detail.id) !== site.supplierId || detail.active !== true || !Array.isArray(detail.rooms)
    || !Array.isArray(detail.shared_amenities) || !Array.isArray(record(taxonomy).amenities)) throw new Error("invalid_bizonline_facilities");
  const shared = projectScope(detail.shared_amenities, undefined, index, true);
  const descriptions: SupplierRoomDescriptions = {};
  const rooms = detail.rooms.map(value => {
    const room = record(value);
    const id = identifier(room.roomID);
    const name = descriptionText(room.roomName);
    const quantity = identifier(room.roomCount);
    if (!id || !name || !quantity || Object.hasOwn(descriptions, id)
      || (room.amenities != null && !Array.isArray(room.amenities)) || (room.spaces != null && !Array.isArray(room.spaces))) {
      throw new Error("invalid_bizonline_unit_facilities");
    }
    const scope = projectScope(room.amenities, room.spaces, index, true);
    descriptions[id] = scope.descriptions;
    return { id, name, quantity, guests: room.maxGuests, bedrooms: room.bedrooms, bathrooms: room.bathrooms,
      showers: room.showers, builtArea: room.roomSize, featureGroups: scope.groups };
  });
  // At Hilat Hanof, BizOnline repeats the area of the entire property on every unit.
  const reportedUnitTotals = detail.rooms.map(value => record(value).totalSize);
  const firstTotal = reportedUnitTotals[0];
  const confirmedCompoundArea = "areaSource" in site && site.areaSource === "repeated-unit-total"
    && typeof firstTotal === "number" && Number.isFinite(firstTotal) && firstTotal > 0
    && reportedUnitTotals.every(total => total === firstTotal) ? firstTotal : undefined;
  const units = rooms.reduce((sum, room) => sum + room.quantity, 0);
  return {
    entry: { supplierId: site.supplierId, summary: { units, scenario: units === 1 ? "single" : "multi" },
      detail: { rooms, featureGroups: shared.groups, bathrooms: detail.bathrooms, showers: detail.showers, totalArea: detail.totalSize ?? confirmedCompoundArea } },
    descriptions,
    sharedDescriptions: Object.fromEntries(shared.descriptions.map(item => [item.title, item.description])),
  };
}

async function readAcceptedSupplierFacilities(site: ApprovedFacilitiesSite) {
  const audit = acceptedAudits[site.supplierId];
  try {
    const [{ env }, { readGalleryAuditSource, GALLERY_AUDIT_PREFIX }] = await Promise.all([
      import("cloudflare:workers"), import("../lib/gallery-api-audit-job.ts"),
    ]);
    const bucket = (env as unknown as { UPLOADS?: R2Bucket }).UPLOADS;
    if (!bucket) return undefined;
    const [source, types] = await Promise.all([
      readGalleryAuditSource(bucket, audit, site.world, site.supplierId),
      bucket.get(`${GALLERY_AUDIT_PREFIX}${audit}/context/${site.world}-types.json`),
    ]);
    if (!source || !types?.customMetadata?.sha256) return undefined;
    const taxonomy = await types.text();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(taxonomy));
    const checksum = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
    if (checksum !== types.customMetadata.sha256) return undefined;
    return projectBizOnlineFacilities(site, JSON.parse(source), JSON.parse(taxonomy));
  } catch { return undefined; }
}

export async function readVerifiedSupplierFacilities(db: D1Database, site: ApprovedFacilitiesSite, token: string) {
  const options = {
    db, key: ["verified-bizonline-facilities", 1, site.world, site.supplierId],
    policy: { freshMs: 6 * 3_600_000, staleMs: 7 * 86_400_000 },
  };
  let cached;
  try { cached = await readCachedDiscovery<VerifiedSupplierFacilities>(options); }
  catch (error) { if (!(error instanceof DiscoverySnapshotMissingError)) throw error; }
  if (cached?.cache.status === "fresh") return cached.value;
  const context = getRequestExecutionContext();
  if (!context || !token) return cached?.value ?? readAcceptedSupplierFacilities(site);
  // An official source refresh can take longer than the place page should wait.
  context.waitUntil(cachedDiscovery<VerifiedSupplierFacilities>({
    ...options,
    async load() {
      const { fetchGalleryAuditSource } = await import("../lib/gallery-api-audit-job.ts");
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const read = async (path: number | "types") => {
        const wire = await fetchGalleryAuditSource(`https://bizonline.co.il/api/ai/vii/${site.world}/${path}`, headers);
        return JSON.parse(wire);
      };
      const [detail, taxonomy] = await Promise.all([read(site.supplierId), read("types")]);
      return projectBizOnlineFacilities(site, detail, taxonomy);
    },
  }).catch(() => {}));
  return cached?.value ?? readAcceptedSupplierFacilities(site);
}
