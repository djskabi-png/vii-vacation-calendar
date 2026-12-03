import type { D1Database } from "../../types/cloudflare-runtime";
import { hourlyPlaceAmenities } from "../data/hourly-details.ts";
import { legacyPlaceFeatureGroups } from "../data/legacy-place-feature-groups.ts";
import type { SpaPlusSite } from "../data/spaplus.ts";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail.ts";
import { readBundledAcceptedDetail } from "./accepted-bundled-catalog.ts";
import { readCachedBusinessAmenities } from "./business-amenities-cache.ts";
import { eventVenueAmenities } from "./event-place-detail.ts";
import { preserveVerifiedPlaceFacilities, propertyAmenityGroupsForDisplay,
  resolvedBusinessFeatureGroups, withWholePropertyFacilities } from "./live-business-amenities.ts";
import { hasCompleteAcceptedDetail } from "./public-catalog-read.ts";
import { publicCatalogEntryAllowed } from "./public-catalog-policy.ts";
import { projectSpaFacilities } from "./spa-editorial-policy.ts";

export const placeAmenityWorlds = ["vacations", "events", "rooms", "spa"] as const;
export type PlaceAmenityWorld = typeof placeAmenityWorlds[number];

export type PlaceAmenityGap = {
  world: PlaceAmenityWorld;
  supplierId: number;
  name: string | null;
  evidence?: { facility: string; href: string };
};

export function isPlaceAmenityWorld(value: string | null): value is PlaceAmenityWorld {
  return placeAmenityWorlds.some(world => world === value);
}

export type PlaceAmenityGapView = "confirmed" | "unverified";

// Use separately verified shared facilities only. Unit attributes, package
// attributes and search tags do not establish a venue-level omission.
const verifiedVacationFacilities = new Map([
  [2746, { name: "ג'רוזלם גרנד בוטיק - Jerusalem Grand Boutique", facility: "חניה פרטית", href: "https://www.vii.co.il/Jerusalem_Grand_Boutique" }],
  [2747, { name: "מיקונוס על הים", facility: "חניה פרטית לארבעה רכבים", href: "https://www.vii.co.il/Mykonos_by_the_Sea" }],
  [2755, { name: "משק נוי", facility: "בריכה מחוממת ומקורה", href: "https://www.vii.co.il/mishek_noy" }],
  [2759, { name: "פרמידות מעל הענן", facility: "מטבח מרכזי משותף", href: "https://www.zimercard.co.il/Pyramids_Above_the_Clouds" }],
]);

type Facts = Pick<SupplierPlaceDetail, "features" | "featureGroups" | "rooms"> & {
  _viiCatalog?: unknown;
};
type Candidate = PlaceAmenityGap & {
  scope: string | null; units: number | null; scenario: string | null; highlights: string | null;
};
const pageSize = 20;

function hasLabels(features?: string[], groups?: { items: string[] }[]) {
  return Boolean(features?.some(value => typeof value === "string" && value.trim()) ||
    groups?.some(group => Array.isArray(group?.items) && group.items.some(value => typeof value === "string" && value.trim())));
}

function visibleFacts(facts: Facts): Facts {
  return {
    ...facts,
    features: Array.isArray(facts.features) ? facts.features.filter(item => typeof item === "string" && item.trim()) : [],
    featureGroups: Array.isArray(facts.featureGroups) ? facts.featureGroups.filter(group =>
      typeof group?.title === "string" && group.title.trim() && hasLabels(undefined, [group])) : [],
  };
}

function vacationAmenityLabels(place: Candidate, facts: Facts, liveGroups?: Facts["featureGroups"]) {
  const slug = `vacation-${place.supplierId}`;
  const legacy = legacyPlaceFeatureGroups(slug);
  const groups = preserveVerifiedPlaceFacilities(withWholePropertyFacilities(
    resolvedBusinessFeatureGroups(liveGroups ?? null, facts.featureGroups?.length ? facts.featureGroups : legacy),
    place, facts.rooms,
  ), legacy, slug);
  const highlights: { label?: string }[] = JSON.parse(place.highlights || "[]");
  const shownElsewhere = [
    ...highlights.flatMap(value => value?.label ? [value.label] : []),
    ...(facts.rooms || []).flatMap(room => room.features || []),
  ];
  const sharedHighlights = (facts.features || []).filter(feature =>
    highlights.some(highlight => typeof highlight?.label === "string" && highlight.label.trim() === feature.trim()));
  return [...new Set([...propertyAmenityGroupsForDisplay(groups, facts.features || [], shownElsewhere).flatMap(group => group.items),
    ...sharedHighlights])];
}

async function publishedFacts(world: "vacations" | "events", id: number, facts: Facts) {
  if (hasCompleteAcceptedDetail(facts)) return facts;
  const fallback = await readBundledAcceptedDetail<Facts>(world, id);
  if (!fallback) return facts;
  return {
    ...facts,
    features: facts.features?.length ? facts.features : fallback.features,
    featureGroups: facts.featureGroups?.length ? facts.featureGroups : fallback.featureGroups,
  };
}

export async function readPlaceAmenityInventory(
  db: D1Database,
  filter: { world: PlaceAmenityWorld | null; supplierId: number | null; name: string; ids?: number[] },
) {
  const worlds = filter.world ? [filter.world] : placeAmenityWorlds;
  const states = await db.prepare(`SELECT world, active_run_id AS runId
    FROM supplier_catalog_state WHERE world IN (${worlds.map(() => "?").join(", ")})
      AND active_run_id IS NOT NULL`).bind(...worlds).all<{ world: PlaceAmenityWorld; runId: string }>();
  if (!states.success) throw new Error("place_amenity_catalog_unavailable");
  const unavailableWorlds = worlds.filter(world => !states.results.some(state => state.world === world));
  if (!states.results.length) return { places: [], states: [], unavailableWorlds };

  // Read the small presentation fields only. Never request each place from BizOnline.
  const result = await db.prepare(`WITH generations(world, run_id) AS (
      VALUES ${states.results.map(() => "(?, ?)").join(", ")}
    ), places AS (
      SELECT e.world, e.supplier_id AS supplierId,
        COALESCE(json_extract(e.summary_json, '$.name'), json_extract(e.summary_json, '$.title')) AS name,
        json_extract(e.summary_json, '$.units') AS units,
        json_extract(e.summary_json, '$.scenario') AS scenario,
        json_extract(e.summary_json, '$.highlights') AS highlights,
        CASE WHEN e.world IN ('vacations', 'events') THEN e.detail_json ELSE e.summary_json END AS place_json
      FROM generations g JOIN supplier_catalog_entries e ON e.world = g.world AND e.run_id = g.run_id
      WHERE COALESCE(json_extract(e.summary_json, '$.active'), 1) <> 0
        ${filter.supplierId === null ? "" : "AND e.supplier_id = ?"}
        ${filter.ids?.length ? `AND e.supplier_id IN (${filter.ids.map(() => "?").join(", ")})` : ""}
    )
    SELECT world, supplierId, name, units, scenario, highlights,
      json_object('features', json_extract(place_json, '$.features'),
        'featureGroups', json_extract(place_json, '$.featureGroups'),
        '_viiCatalog', json_extract(place_json, '$._viiCatalog'),
        'facilityIds', json_extract(place_json, '$.facilityIds'),
        'optionalFeatures', json_extract(place_json, '$.optionalFeatures'),
        'rooms', json(CASE WHEN world IN ('vacations', 'rooms') THEN (
          SELECT json_group_array(json_object('id', json_extract(r.value, '$.id'),
            'name', json_extract(r.value, '$.name'), 'quantity', json_extract(r.value, '$.quantity'),
            'bedrooms', json_extract(r.value, '$.bedrooms'), 'features', json_extract(r.value, '$.features'),
            'featureGroups', json(CASE WHEN world = 'vacations' AND scenario = 'single'
              THEN json_extract(r.value, '$.featureGroups') END)))
          FROM json_each(place_json, '$.rooms') r WHERE r.type = 'object'
        ) ELSE '[]' END)) AS scope
    FROM places WHERE (${filter.name ? "instr(lower(name), lower(?)) > 0" : "1"})
    ORDER BY world, supplierId`)
    .bind(...states.results.flatMap(state => [state.world, state.runId]),
      ...(filter.supplierId === null ? [] : [filter.supplierId]),
      ...(filter.ids || []),
      ...(filter.name ? [filter.name] : []))
    .all<Candidate>();
  if (!result.success) throw new Error("place_amenity_gaps_unavailable");

  const places = result.results.filter(place => place.world === "spa" || publicCatalogEntryAllowed(place));
  return { places, states: states.results, unavailableWorlds };
}

export async function projectPlaceAmenityLabels(place: Candidate, liveGroups?: Facts["featureGroups"]) {
  const facts = JSON.parse(place.scope || "{}") as Facts & Pick<SpaPlusSite, "facilityIds" | "optionalFeatures">;
  if (place.world === "spa") {
    const projected = projectSpaFacilities({ ...facts, id: place.supplierId });
    return [...new Set([...(projected.features || []),
      ...(projected.optionalFeatures || []).filter(value => !value.packageId).map(value => value.label)])];
  }
  if (place.world === "rooms") {
    const hourly = hourlyPlaceAmenities(`hourly-${place.supplierId}`, facts);
    return [...new Set([...hourly.amenities, ...hourly.amenityGroups.flatMap(group => group.items)])];
  }
  const detail = visibleFacts(await publishedFacts(place.world, place.supplierId, visibleFacts(facts)));
  return place.world === "vacations" ? vacationAmenityLabels(place, detail, liveGroups) : eventVenueAmenities(detail).features;
}

export async function readPlaceAmenityGaps(
  db: D1Database,
  filter: { world: PlaceAmenityWorld | null; supplierId: number | null; name: string; offset: number; view?: PlaceAmenityGapView },
  supplierToken = "",
) {
  const { places: published, states, unavailableWorlds } = await readPlaceAmenityInventory(db, filter);
  const confirmed: PlaceAmenityGap[] = [];
  const unverified: PlaceAmenityGap[] = [];
  const missingVacations: Candidate[] = [];
  for (const place of published) {
    if (hasLabels(await projectPlaceAmenityLabels(place))) continue;
    if (place.world === "vacations") missingVacations.push(place);
    else unverified.push({ world: place.world, supplierId: place.supplierId, name: place.name });
  }
  const revision = states.find(state => state.world === "vacations")?.runId;
  const live = revision && missingVacations.length && supplierToken
    ? await readCachedBusinessAmenities(db, missingVacations.map(place => place.supplierId), supplierToken, revision)
      .catch(() => null)
    : null;
  for (const place of missingVacations) {
    if (hasLabels(await projectPlaceAmenityLabels(place, live?.get(place.supplierId)?.groups))) continue;
    const row = { world: place.world, supplierId: place.supplierId, name: place.name };
    const proof = verifiedVacationFacilities.get(place.supplierId);
    if (proof && place.name === proof.name) {
      confirmed.push({ ...row, evidence: { facility: proof.facility, href: proof.href } });
    } else {
      unverified.push(row);
    }
  }
  const gaps = filter.view === "unverified" ? unverified : confirmed;
  return {
    rows: gaps.slice(filter.offset, filter.offset + pageSize),
    confirmed: confirmed.length,
    unverified: unverified.length,
    checked: published.length,
    nextOffset: gaps.length > filter.offset + pageSize ? filter.offset + pageSize : null,
    unavailableWorlds,
  };
}
