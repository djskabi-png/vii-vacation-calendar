import { publicCatalogDetails } from "./public-catalog-read.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import type { HomeDealCatalogPlace } from "./vii-home-deals.ts";
import type { D1Database } from "../../types/cloudflare-runtime";

export type DiscoveryVacationPlace = { supplierId: number; name: string; image?: string; images?: string[]; location?: string; area?: string; lat?: number; lng?: number; contact?: { phone?: string; whatsapp?: string } };
type PublicDetail = { score?: number | null; reviews?: number; rooms?: { id: number; name?: string; bedrooms?: number; guests?: number; basisGuests?: number }[] };

async function readDiscoveryVacationDetails(db: D1Database, ids: readonly number[]) {
  const placeholders = ids.map(() => "?").join(", ");
  // Read only card facts from the accepted generation. Edition text, galleries
  // and review bodies must not be copied to the Worker for every date probe.
  const rows = await db.prepare(`SELECT s.active_run_id AS activeRunId, e.supplier_id AS supplierId,
    CASE json_type(e.detail_json, '$.reviews')
      WHEN 'array' THEN json_array_length(e.detail_json, '$.reviews')
      WHEN 'integer' THEN json_extract(e.detail_json, '$.reviews')
    END AS reviews,
    COALESCE(
      CASE WHEN json_type(e.detail_json, '$.score') IN ('integer', 'real')
        THEN json_extract(e.detail_json, '$.score') END,
      (SELECT round(avg(json_extract(review.value, '$.score')), 1)
        FROM json_each(e.detail_json, '$.reviews') AS review
        WHERE review.type = 'object'
          AND json_type(review.value, '$.score') IN ('integer', 'real')
          AND json_extract(review.value, '$.score') > 0
          AND json_extract(review.value, '$.score') <= 10)
    ) AS score,
    (SELECT json_group_array(json_object(
      'id', json_extract(room.value, '$.id'), 'name', json_extract(room.value, '$.name'),
      'bedrooms', json_extract(room.value, '$.bedrooms'), 'guests', json_extract(room.value, '$.guests'),
      'basisGuests', json_extract(room.value, '$.basisGuests')))
      FROM json_each(e.detail_json, '$.rooms') AS room WHERE room.type = 'object') AS rooms
    FROM supplier_catalog_state AS s
    LEFT JOIN supplier_catalog_entries AS e ON e.run_id = s.active_run_id AND e.world = s.world
      AND e.supplier_id IN (${placeholders})
    WHERE s.world = 'vacations'`).bind(...ids)
    .all<{ activeRunId: string | null; supplierId: number | null; score: number | null; reviews: number | null; rooms: string }>();
  if (!rows.results[0]?.activeRunId) return null;
  const details = new Map<number, PublicDetail>();
  for (const row of rows.results) {
    if (row.supplierId === null) continue;
    details.set(row.supplierId, { score: row.score, reviews: row.reviews ?? 0, rooms: JSON.parse(row.rooms) });
  }
  return details;
}

export function discoveryVacationCatalog(places: DiscoveryVacationPlace[], database?: D1Database) {
  const byId = new Map(places.map(({ supplierId, name, image, images, location, area, contact }) => [supplierId, {
    name, images: [...new Set([image, ...(images || [])].filter((url): url is string => Boolean(url)))].slice(0, 10),
    location, area, contact,
  }]));
  return async (requestedIds: number[]): Promise<ReadonlyMap<number, HomeDealCatalogPlace>> => {
    const ids = [...new Set(requestedIds)].filter(id => byId.has(id));
    const result = new Map<number, HomeDealCatalogPlace>();
    if (!ids.length) return result;
    const db = database ?? await runtimeCatalogDatabase();
    for (let offset = 0; offset < ids.length; offset += 32) {
      const chunk = ids.slice(offset, offset + 32);
      const accepted = db ? await readDiscoveryVacationDetails(db, chunk).catch(() => null) : null;
      const details = accepted ?? await publicCatalogDetails<PublicDetail>("vacations", chunk);
      for (const id of chunk) {
        const place = byId.get(id)!;
        const detail = details.get(id);
        result.set(id, { name: place.name, images: place.images,
          city: place.location || "", area: place.area || "", phone: place.contact?.phone, whatsapp: place.contact?.whatsapp,
          score: typeof detail?.score === "number" ? detail.score : null,
          reviews: typeof detail?.reviews === "number" ? detail.reviews : accepted ? 0 : undefined,
          rooms: (detail?.rooms || []).map(room => ({ roomID: room.id, roomName: room.name ?? undefined, bedrooms: room.bedrooms ?? undefined, maxGuests: room.guests ?? undefined, basisGuests: room.basisGuests ?? undefined })),
        });
      }
    }
    return result;
  };
}
