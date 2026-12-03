import { scopeRetention } from "./catalog-amenity-continuity.ts";
import { buildSergeyAmenityIndex, sergeyAmenityGroups } from "./sergey-amenities.ts";
import { correctLegacyPlaceFeatureText, legacyPlaceFeatureGroups } from "../data/legacy-place-feature-groups.ts";
import verifiedVacationFacilities from "../data/verified-vacation-facility-reconciliation.json" with { type: "json" };
import { cachedAmenityTaxonomy, cachedBusinessAmenities, cachedSharedAmenityList } from "./business-amenities-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { readSupplierCatalogEntry, readSupplierCatalogState } from "./supplier-catalog-store.ts";
import type { D1Database } from "../../types/cloudflare-runtime";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail";
import type { SiteLanguage } from "../i18n/locale-routing";
import { isVerifiedBedroomGroup, namedSleepingSpaceFromRoom, verifiedBedroomGroupsFromRoom } from "./verified-sleeping-rooms.ts";

export type LiveBusinessAmenityGroup = { title: string; items: string[] };
export type LiveBusinessAmenities = {
  groups: LiveBusinessAmenityGroup[];
  source: "biz-shared-amenities" | "migrated-vii-place-amenities" | "accepted-vii-place-amenities";
};

const legacyFacilityTopics = new Set(["מתחם חיצוני", "מתחם פנימי", "מטבח מאובזר", "חדרי הרחצה", "חדרי רחצה", "לציבור הדתי", "במיוחד לילדים", "מתחם ספא", "משחקי שולחן", "משחקי ילדים"]);
const administrativeTopics = new Set(["מידע", "כללי", "קהל יעד"]);
const contextualTopics = new Set(["בסביבת המקום", "נוף", "כלול באירוח", "ניתן להזמין"]);
// Both BizOnline feeds were inspected on 2026-12-02. They carry only these
// shared labels for Rafael, while the original VII property's separate
// "מאפייני המתחם" block still verifies the migrated facilities.
const verifiedPartialSharedFacilities = new Map([
  ["vacation-2004", new Set(["פינת אוכל", "פינת ישיבה", "נוף גלילי משגע"])],
]);
const amenityKey = (label: string) => label.trim().replace(/\s+/g, " ").toLocaleLowerCase("he-IL");
type VerifiedSourceFacilities = {
  missingGroups: LiveBusinessAmenityGroup[];
  qualifiers: { title: string; fragment: string; label: string }[];
};
const verifiedSourcePlaces: Record<string, VerifiedSourceFacilities> = verifiedVacationFacilities.places;

function restoreVerifiedSourceFacilities(groups: LiveBusinessAmenityGroup[], verified: VerifiedSourceFacilities) {
  const restored = groups.map(group => {
    const corrections = verified.qualifiers.filter(item => item.title === group.title);
    if (!corrections.length) return group;
    const items = group.items.map(item => corrections.find(correction => amenityKey(correction.fragment) === amenityKey(item))?.label || item);
    return { ...group, items: [...new Set(items)] };
  });
  const groupKey = (title: string) => title === "חדרי הרחצה" ? "חדרי רחצה" : amenityKey(title);
  const presentGroups = new Set(restored.filter(group => group.items.length).map(group => groupKey(group.title)));
  const presentLabels = new Set(restored.flatMap(group => group.items.map(amenityKey)));
  for (const group of verified.missingGroups) {
    const key = groupKey(group.title);
    if (presentGroups.has(key)) continue;
    const items = group.items.filter(item => !presentLabels.has(amenityKey(item)));
    if (!items.length) continue;
    restored.push({ title: group.title, items });
    presentGroups.add(key);
    for (const item of items) presentLabels.add(amenityKey(item));
  }
  return restored;
}

export function withWholePropertyFacilities(
  shared: LiveBusinessAmenityGroup[],
  property: { units?: unknown; scenario?: unknown },
  rooms: SupplierPlaceDetail["rooms"] | undefined,
): LiveBusinessAmenityGroup[] {
  const room = rooms?.[0];
  if (property.scenario !== "single" || property.units !== 1 || rooms?.length !== 1
      || !room || !Number.isSafeInteger(room.id) || Number(room.id) <= 0 || room.quantity !== 1) return shared;

  const roomGroups = room.featureGroups || [];
  const bedrooms = new Set(verifiedBedroomGroupsFromRoom(room));
  const namedSleepingSpace = namedSleepingSpaceFromRoom(room);
  const assigned = new Set(roomGroups.flatMap(group => group.items.map(amenityKey)));
  const flatFacilities = (room.features || []).filter(item => !assigned.has(amenityKey(item)));
  const facilities = roomGroups.filter(group => group !== namedSleepingSpace && !bedrooms.has(group) && !isVerifiedBedroomGroup(group.title))
    .concat(flatFacilities.length ? [{ title: "מתקנים", items: flatFacilities }] : []);
  const result = shared.map(group => ({ ...group, items: [...group.items] }));
  const byTitle = new Map(result.map(group => [amenityKey(group.title), group]));
  const shown = new Set(shared.flatMap(group => group.items.map(amenityKey)));
  for (const group of facilities) {
    const items = group.items.filter(item => {
      const key = amenityKey(item);
      if (!key || shown.has(key)) return false;
      shown.add(key);
      return true;
    });
    if (!items.length) continue;
    const titleKey = amenityKey(group.title);
    const current = byTitle.get(titleKey);
    if (current) current.items.push(...items);
    else {
      const added = { title: group.title, items };
      result.push(added);
      byTitle.set(titleKey, added);
    }
  }
  return result;
}

function hasFacilityGroups(groups: LiveBusinessAmenityGroup[]) {
  return groups.some(group => group.items.length && !administrativeTopics.has(group.title.trim()));
}

function hasOnSiteFacilityGroups(groups: LiveBusinessAmenityGroup[]) {
  return groups.some(group => group.items.length &&
    !administrativeTopics.has(group.title.trim()) && !contextualTopics.has(group.title.trim()));
}

function withoutBedroomGroups(groups: LiveBusinessAmenityGroup[]) {
  return groups.some(group => isVerifiedBedroomGroup(group.title))
    ? groups.filter(group => !isVerifiedBedroomGroup(group.title))
    : groups;
}

/** Partial provider metadata can coexist with previously verified facilities.
 * Capacity, audience and offers are never taken from the historical fallback. */
export function preserveVerifiedPlaceFacilities(
  sourceGroups: LiveBusinessAmenityGroup[],
  migrated: LiveBusinessAmenityGroup[] = [],
  slug?: string,
): LiveBusinessAmenityGroup[] {
  const groups = withoutBedroomGroups(sourceGroups);
  // A public place source verified against the incomplete supplier projection.
  // Complete supplier groups take precedence as soon as they are available.
  const verified = slug ? verifiedSourcePlaces[slug] : undefined;
  if (verified) return restoreVerifiedSourceFacilities(groups, verified);

  const fallback = migrated.filter(group => legacyFacilityTopics.has(group.title.trim()) && group.items.length);
  if (!hasFacilityGroups(groups)) return [...groups, ...fallback];

  const partialLabels = slug ? verifiedPartialSharedFacilities.get(slug) : undefined;
  if (!partialLabels || groups.some(group => !administrativeTopics.has(group.title.trim())
    && group.items.some(item => !partialLabels.has(amenityKey(item))))) return groups;

  const result = groups.map(group => ({ ...group, items: [...group.items] }));
  const byTitle = new Map(result.map(group => [amenityKey(group.title), group]));
  for (const group of fallback) {
    const current = byTitle.get(amenityKey(group.title));
    if (!current) {
      result.push({ ...group, items: [...group.items] });
      continue;
    }
    const seen = new Set(current.items.map(amenityKey));
    current.items.push(...group.items.filter(item => !seen.has(amenityKey(item))));
  }
  return result;
}

export async function acceptedBusinessAmenities(
  supplierId: number,
  database?: D1Database | null,
): Promise<LiveBusinessAmenities | null> {
  const db = database === undefined ? await runtimeCatalogDatabase() : database;
  if (!db) return null;
  const entry = await readSupplierCatalogEntry(db, "vacations", supplierId);
  if (!entry) return null;
  const value: unknown = record(entry.detail).featureGroups;
  const groups = Array.isArray(value) ? value.flatMap((group) => {
    const { title, items } = record(group);
    return typeof title === "string" && title.trim() && Array.isArray(items)
      ? [{ title, items: items.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) }]
      : [];
  }).filter((group) => group.items.length) : [];
  const migrated = legacyPlaceFeatureGroups(`vacation-${supplierId}`);
  const detail = record(entry.detail);
  const summary = record(entry.summary);
  const rooms = Array.isArray(detail.rooms) ? detail.rooms as SupplierPlaceDetail["rooms"] : undefined;
  const accepted = withWholePropertyFacilities(correctLegacyPlaceFeatureText(`vacation-${supplierId}`, groups), summary, rooms);
  if (accepted.length) return { groups: preserveVerifiedPlaceFacilities(accepted, migrated, `vacation-${supplierId}`), source: "accepted-vii-place-amenities" };
  const migratedShared = withoutBedroomGroups(migrated || []);
  return migratedShared.length ? { groups: migratedShared, source: "migrated-vii-place-amenities" } : null;
}

export function resolvedBusinessFeatureGroups(
  liveGroups: LiveBusinessAmenityGroup[] | null,
  acceptedGroups: LiveBusinessAmenityGroup[] | undefined,
): LiveBusinessAmenityGroup[] {
  const usableLiveGroups = liveGroups?.filter((group) => group.items.length) || [];
  const publishedByTitle = new Map(acceptedGroups?.map(group => [amenityKey(group.title), group]));
  const reconciled = usableLiveGroups.map(group => {
    const published = publishedByTitle.get(amenityKey(group.title));
    return published && scopeRetention({ features: published.items }, { features: group.items }) ? published : group;
  });
  const liveTitles = new Set(reconciled.map(group => amenityKey(group.title)));
  const merged = [...reconciled, ...(acceptedGroups || []).filter(group => group.items.length && !liveTitles.has(amenityKey(group.title)))];
  return acceptedGroups && scopeRetention({ featureGroups: acceptedGroups }, { featureGroups: merged }) ? acceptedGroups : merged;
}

export function propertyAmenityGroupsForDisplay(
  groups: LiveBusinessAmenityGroup[],
  flatFeatures: string[],
  separatelyDisplayed: string[],
  language: SiteLanguage = "he",
): LiveBusinessAmenityGroup[] {
  const key = (label: string) => label.trim().replace(/\s+/g, " ").toLocaleLowerCase("he-IL");
  const capacityTitle = {
    he: "כמות אורחים מקסימלית במתחם",
    en: "Maximum guests at the property",
    ru: "Максимальное количество гостей",
    fr: "Capacité maximale de l’établissement",
  }[language];
  const placeAmenity = (item: string) => {
    const total = /^כמות אורחים מקסימלית במתחם\s*:?\s*(\d+)(?=\s|[,()]|$)/.exec(key(item))?.[1];
    return total ? `${capacityTitle}: ${total}` : item;
  };
  const withTopics = withoutBedroomGroups(groups).filter((group) => key(group.title) && group.items.some((item) => key(item)));
  if (withTopics.length) return withTopics.map(group => ({ ...group, items: group.items.map(placeAmenity) }));
  const bedroomItems = groups.filter(group => isVerifiedBedroomGroup(group.title)).flatMap(group => group.items);
  const seen = new Set([...separatelyDisplayed, ...bedroomItems].map(key));
  const items = flatFeatures.map(placeAmenity).filter((feature) => {
    const identity = key(feature);
    if (!identity || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  return items.length ? [{ title: "מתקנים", items }] : [];
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function positiveId(value: unknown) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

export function supplierBusinessAmenityGroups(detail: LiveBusinessAmenityGroup[], list: LiveBusinessAmenityGroup[]) {
  if (hasOnSiteFacilityGroups(detail)) return detail;
  if (hasOnSiteFacilityGroups(list)) {
    const detailTitles = new Set(detail.map(group => amenityKey(group.title)));
    return [...detail, ...list.filter(group => !administrativeTopics.has(group.title) && !detailTitles.has(amenityKey(group.title)))];
  }
  return detail.length ? detail : list;
}

export async function fetchLiveBusinessAmenities({ supplierId, token, fetchImpl = fetch, sourceRevision, now = Date.now, database }: {
  supplierId: number;
  token: string;
  fetchImpl?: typeof fetch;
  sourceRevision?: string;
  now?: () => number;
  database?: D1Database | null;
}): Promise<LiveBusinessAmenities> {
  if (!Number.isSafeInteger(supplierId) || supplierId <= 0 || !token) throw new Error("invalid_amenity_request");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const db = database === undefined ? (fetchImpl === fetch ? await runtimeCatalogDatabase() : null) : database;
  const state = db ? await readSupplierCatalogState(db, "vacations") : null;
  const revision = state?.activeRunId || sourceRevision || "unknown";
  let acceptedDetailAuthoritative = false;
  let publishedGroups: LiveBusinessAmenityGroup[] = [];
  if (db) {
    if (!state?.activeRunId) throw new Error("catalog_membership_unavailable");
    // Pin a single indexed membership read to the same generation used in the
    // cache key. A read error must never resurrect a withdrawn place's facts.
    const published = await db.prepare(`SELECT supplier_id,
      json_extract(detail_json, '$._viiCatalog.checkedAt') AS checkedAt,
      json_extract(detail_json, '$._viiCatalog.attemptedAt') AS attemptedAt,
      json_extract(detail_json, '$.featureGroups') AS featureGroups FROM supplier_catalog_entries
      WHERE run_id = ? AND world = ? AND supplier_id = ? LIMIT 1`)
      .bind(state.activeRunId, "vacations", supplierId).first<{ supplier_id: number; checkedAt?: string; attemptedAt?: string; featureGroups?: string }>();
    if (!published) return { groups: [], source: "biz-shared-amenities" };
    try {
      const groups: unknown = published.featureGroups ? JSON.parse(published.featureGroups) : [];
      if (Array.isArray(groups)) publishedGroups = withoutBedroomGroups(groups.filter(group => group && typeof group.title === "string"
        && Array.isArray(group.items) && group.items.every((item: unknown) => typeof item === "string")));
    } catch { /* Malformed stored groups cannot become a fallback. */ }
    const checked=typeof published.checkedAt==='string'?Date.parse(published.checkedAt):NaN;
    const attempted=typeof published.attemptedAt==='string'?Date.parse(published.attemptedAt):NaN;
    // A searchable ID index is not proof of complete shared-place groups.
    // Only the full-detail contract may retire the verified migrated groups.
    acceptedDetailAuthoritative=Number.isFinite(checked)&&checked>0&&checked<=now()&&Number.isFinite(attempted)&&attempted>=checked&&attempted<=now();
  }
  const cached = await cachedBusinessAmenities({ supplierId, token, sourceRevision: revision, db, fetchImpl, now, load: async () => {
    const detailResponse = await fetchImpl(`https://bizonline.co.il/api/ai/vii/vacations/${supplierId}`, { headers, cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!detailResponse.ok) throw new Error("supplier_amenities_unavailable");
    const detail = record(await detailResponse.json());
    if (detail.id !== supplierId) throw new Error("invalid_supplier_place");
    if (detail.active === false) return { groups: [], source: "biz-shared-amenities" };
    if (detail.active !== true) throw new Error("invalid_supplier_place");
    const taxonomy = await cachedAmenityTaxonomy({ token, db, fetchImpl, now, sourceRevision: revision });
    const index = buildSergeyAmenityIndex(taxonomy.value);
    const detailGroups = sergeyAmenityGroups(detail.shared_amenities, index);
    if (hasOnSiteFacilityGroups(detailGroups)) return { groups: detailGroups, source: "biz-shared-amenities" };

  // Biz may publish the shared place taxonomy in the list contract before the
  // detail contract catches up. The list still carries official amenity IDs;
  // use it only when the detail contract has no usable shared groups. Room
  // amenities are deliberately never used here.
    const list = await cachedSharedAmenityList({ token, db, fetchImpl, now, sourceRevision: revision })
      .catch(error => { if (!detailGroups.length) throw error; return null; });
    const listGroups = sergeyAmenityGroups(list?.value[String(supplierId)], index);
    const supplied = supplierBusinessAmenityGroups(detailGroups, listGroups);
    if (supplied.length) return { groups: supplied, source: "biz-shared-amenities" };
    const migratedGroups = acceptedDetailAuthoritative ? [] : legacyPlaceFeatureGroups(`vacation-${supplierId}`) || [];
    if (migratedGroups.length) return { groups: migratedGroups, source: "migrated-vii-place-amenities" };
    return { groups: [], source: "biz-shared-amenities" };
  }});
  const result = cached.value;
  if (result.source === "migrated-vii-place-amenities") return { ...result, groups: withoutBedroomGroups(correctLegacyPlaceFeatureText(`vacation-${supplierId}`, result.groups)) };
  if (!result.groups.length) return result;
  const groups = preserveVerifiedPlaceFacilities(result.groups, legacyPlaceFeatureGroups(`vacation-${supplierId}`), `vacation-${supplierId}`);
  if (scopeRetention({ featureGroups: publishedGroups }, { featureGroups: groups })) {
    return { groups: publishedGroups, source: "accepted-vii-place-amenities" };
  }
  return { ...result, groups };
}
