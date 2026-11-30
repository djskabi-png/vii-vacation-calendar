import type { D1Database } from "../../types/cloudflare-runtime";

function vacationCatalogName(supplierId: string) {
  return `COALESCE(
    (SELECT NULLIF(TRIM(json_extract(e.summary_json, '$.name')), '')
      FROM supplier_catalog_state s JOIN supplier_catalog_entries e
        ON e.run_id = s.active_run_id AND e.world = s.world
      WHERE s.world = 'vacations' AND e.supplier_id = ${supplierId}),
    (SELECT NULLIF(TRIM(json_extract(a.summary_json, '$.name')), '')
      FROM supplier_catalog_archive a WHERE a.world = 'vacations' AND a.supplier_id = ${supplierId})
  )`;
}

// Management reports use the saved name first. Older BizOnline rows stored
// the internal ID as the name and are resolved from the matching catalog ID.
const numericId = "CAST(SUBSTR(b.place_id, 10) AS INTEGER)";
export const bookingBusinessNameSql = `COALESCE(
  NULLIF(NULLIF(TRIM(b.place_name), ''), b.place_id),
  CASE WHEN b.world = 'vacation' AND b.place_id = 'vacation-' || ${numericId}
    AND ${numericId} > 0 THEN ${vacationCatalogName(numericId)} END,
  b.place_id
)`;

export async function readVacationBookingBusinessName(db: D1Database, supplierId: number) {
  if (!Number.isSafeInteger(supplierId) || supplierId < 1) return null;
  const result = await db.prepare(`SELECT ${vacationCatalogName("?1")} AS name`).bind(supplierId).first<{ name: string | null }>();
  return result?.name || null;
}
