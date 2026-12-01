import type { D1Database } from "../../types/cloudflare-runtime";
import { readSupplierCatalogState } from "./supplier-catalog-store.ts";
import { verifiedSleepingRoomsFromProperty } from "./verified-sleeping-rooms.ts";

type UnitCandidate = {
  supplierId: number; placeName: string; unitId: number; unitName: string;
  photos: number; bedrooms: number; features: string | null; featureGroups: string | null;
};

export type VacationUnitGap = {
  supplierId: number; placeName: string; unitId: number; unitName: string;
  missingPhotos: boolean; missingSleeping: boolean; missingAmenities: boolean;
};

export type UnitGapWorld = "vacations" | "rooms" | "events";

export function vacationUnitGap(row: UnitCandidate, checkSleeping = true): VacationUnitGap | null {
  const missingPhotos = row.photos === 0;
  const features = JSON.parse(row.features || "[]") as string[];
  const featureGroups = JSON.parse(row.featureGroups || "[]") as { title: string; items: string[] }[];
  const missingAmenities = !features.some(item => item.trim())
    && !featureGroups.some(group => group.items.some(item => item.trim()));
  const missingSleeping = checkSleeping && row.bedrooms <= 0 && !verifiedSleepingRoomsFromProperty({
    scenario: "multi",
    rooms: [{ name: row.unitName, quantity: 1, bedrooms: 0,
      features, featureGroups }],
  }).length;
  if (!missingPhotos && !missingSleeping && !missingAmenities) return null;
  return { supplierId: row.supplierId, placeName: row.placeName, unitId: row.unitId,
    unitName: row.unitName, missingPhotos, missingSleeping, missingAmenities };
}

export async function readVacationUnitGaps(db: D1Database, supplierId: number | null, offset: number, world: UnitGapWorld = "vacations") {
  const state = await readSupplierCatalogState(db, world);
  if (!state?.activeRunId) throw new Error("vacation_catalog_unavailable");
  const hourly = world === "rooms";
  const checkSleeping = world === "vacations";
  const pageSize = 20;
  const rows = await db.prepare(`SELECT e.supplier_id AS supplierId,
      json_extract(e.summary_json, '$.name') AS placeName,
      json_extract(u.value, '$.id') AS unitId, json_extract(u.value, '$.name') AS unitName,
      COALESCE(json_array_length(u.value, '$.images'), 0) AS photos,
      COALESCE(json_extract(u.value, '$.bedrooms'), 0) AS bedrooms,
      json_extract(u.value, '$.features') AS features, json_extract(u.value, '$.featureGroups') AS featureGroups
    FROM supplier_catalog_entries e, json_each(${hourly ? "e.summary_json" : "e.detail_json"}, '$.rooms') u
    WHERE e.world = ? AND e.run_id = ? ${supplierId === null ? "" : "AND e.supplier_id = ?"}
      AND json_type(u.value, '$.id') = 'integer' AND json_extract(u.value, '$.id') > 0
      AND (COALESCE(json_array_length(u.value, '$.images'), 0) = 0
        ${checkSleeping ? "OR COALESCE(json_extract(u.value, '$.bedrooms'), 0) <= 0" : ""}
        OR (NOT EXISTS (SELECT 1 FROM json_each(u.value, '$.features') f WHERE f.type = 'text' AND trim(f.value) <> '')
          AND NOT EXISTS (SELECT 1 FROM json_each(u.value, '$.featureGroups') g, json_each(g.value, '$.items') i
            WHERE i.type = 'text' AND trim(i.value) <> '')))
    ORDER BY e.supplier_id, unitId LIMIT ? OFFSET ?`)
    .bind(world, state.activeRunId, ...(supplierId === null ? [] : [supplierId]), pageSize + 1, offset).all<UnitCandidate>();
  return {
    rows: rows.results.slice(0, pageSize).map(row => vacationUnitGap(row, checkSleeping)).filter((gap) => gap !== null),
    nextOffset: rows.results.length > pageSize ? offset + pageSize : null,
  };
}
