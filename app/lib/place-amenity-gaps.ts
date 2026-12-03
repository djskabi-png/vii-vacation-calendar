import type { D1Database } from "../../types/cloudflare-runtime";

export const placeAmenityWorlds = ["vacations", "events", "rooms", "spa"] as const;
export type PlaceAmenityWorld = typeof placeAmenityWorlds[number];

export type PlaceAmenityGap = {
  world: PlaceAmenityWorld;
  supplierId: number;
  name: string | null;
};

export function isPlaceAmenityWorld(value: string | null): value is PlaceAmenityWorld {
  return placeAmenityWorlds.some(world => world === value);
}

export async function readPlaceAmenityGaps(
  db: D1Database,
  filter: { world: PlaceAmenityWorld | null; supplierId: number | null; name: string; offset: number },
) {
  const worlds = filter.world ? [filter.world] : placeAmenityWorlds;
  const states = await db.prepare(`SELECT world, active_run_id AS runId
    FROM supplier_catalog_state WHERE world IN (${worlds.map(() => "?").join(", ")})
      AND active_run_id IS NOT NULL`).bind(...worlds).all<{ world: PlaceAmenityWorld; runId: string }>();
  if (!states.success) throw new Error("place_amenity_catalog_unavailable");
  const unavailableWorlds = worlds.filter(world => !states.results.some(state => state.world === world));
  if (!states.results.length) return { rows: [], nextOffset: null, unavailableWorlds };

  const pageSize = 20;
  // Card highlights and individual room amenities do not prove shared facilities.
  // Spa and hourly publish their property-wide fields on the summary itself.
  const result = await db.prepare(`WITH generations(world, run_id) AS (
      VALUES ${states.results.map(() => "(?, ?)").join(", ")}
    ), places AS (
      SELECT e.world, e.supplier_id AS supplierId,
        COALESCE(json_extract(e.summary_json, '$.name'), json_extract(e.summary_json, '$.title')) AS name,
        CASE WHEN e.world IN ('vacations', 'events') THEN e.detail_json ELSE e.summary_json END AS place_json
      FROM generations g JOIN supplier_catalog_entries e ON e.world = g.world AND e.run_id = g.run_id
      WHERE COALESCE(json_extract(e.summary_json, '$.active'), 1) <> 0
        ${filter.supplierId === null ? "" : "AND e.supplier_id = ?"}
    )
    SELECT world, supplierId, name FROM places
    WHERE (${filter.name ? "instr(lower(name), lower(?)) > 0" : "1"})
      AND NOT EXISTS (SELECT 1 FROM json_each(place_json, '$.features') f
      WHERE f.type = 'text' AND trim(f.value) <> '')
      AND NOT EXISTS (SELECT 1 FROM json_each(place_json, '$.featureGroups') g,
        json_each(CASE WHEN g.type = 'object' THEN g.value ELSE '{}' END, '$.items') i
        WHERE i.type = 'text' AND trim(i.value) <> '')
      AND (world <> 'spa' OR NOT EXISTS (SELECT 1 FROM json_each(place_json, '$.facilityIds') f
        WHERE f.type = 'integer' AND f.value > 0))
    ORDER BY world, supplierId LIMIT ? OFFSET ?`)
    .bind(...states.results.flatMap(state => [state.world, state.runId]),
      ...(filter.supplierId === null ? [] : [filter.supplierId]),
      ...(filter.name ? [filter.name] : []), pageSize + 1, filter.offset)
    .all<PlaceAmenityGap>();
  if (!result.success) throw new Error("place_amenity_gaps_unavailable");

  return {
    rows: result.results.slice(0, pageSize),
    nextOffset: result.results.length > pageSize ? filter.offset + pageSize : null,
    unavailableWorlds,
  };
}
