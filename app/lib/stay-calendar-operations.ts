import type { D1Database } from "../../types/cloudflare-runtime";

const allowedProviderFault = /^(?:supplier_(?:http_(?:404|409|429|5\d\d)(?:_[a-z0-9_]{1,64})?|timeout|transport|invalid_json|payload_too_large)|schema_[a-z_]{1,40})$/;

export function stayCalendarPhoneOnly(diagnostic: string, catalogHasCalendar: boolean | null) {
  return diagnostic === "supplier_http_409_booking_not_supported"
    || (catalogHasCalendar === false && /^supplier_http_404(?:_not_found)?$/.test(diagnostic));
}

async function ensureCalendarOperations(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS vii_stay_calendar_operations (
    supplier_id INTEGER PRIMARY KEY, diagnostic TEXT NOT NULL, state TEXT NOT NULL,
    observed_at TEXT NOT NULL
  )`).run();
}

export async function recordCalendarObservation(db: D1Database, siteID: number, diagnostic: string, phoneOnly: boolean) {
  if (!allowedProviderFault.test(diagnostic)) return;
  await ensureCalendarOperations(db);
  await db.prepare(`INSERT INTO vii_stay_calendar_operations (supplier_id, diagnostic, state, observed_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(supplier_id) DO UPDATE SET diagnostic = excluded.diagnostic,
    state = excluded.state, observed_at = excluded.observed_at
    WHERE diagnostic <> excluded.diagnostic OR state <> excluded.state OR observed_at < ?`)
    .bind(siteID, diagnostic, phoneOnly ? "phone_only" : "needs_verification", new Date().toISOString(), new Date(Date.now() - 3_600_000).toISOString()).run();
}

export async function clearCalendarObservation(db: D1Database, siteID: number, checkedAfter: string) {
  await db.prepare(`DELETE FROM vii_stay_calendar_operations WHERE supplier_id = ? AND observed_at <= ?`).bind(siteID, checkedAfter).run().catch(() => undefined);
}

export type CalendarObservation = { supplierId: number; name: string; diagnostic: string; state: "phone_only" | "needs_verification"; observedAt: string };

export async function readCalendarObservations(db: D1Database) {
  await ensureCalendarOperations(db);
  return (await db.prepare(`SELECT o.supplier_id AS supplierId, json_extract(e.summary_json,'$.name') AS name,
    o.diagnostic, o.state, o.observed_at AS observedAt
    FROM supplier_catalog_state s JOIN supplier_catalog_entries e ON e.world=s.world AND e.run_id=s.active_run_id
    JOIN vii_stay_calendar_operations o ON o.supplier_id=e.supplier_id WHERE s.world='vacations'
    ORDER BY CASE o.state WHEN 'needs_verification' THEN 0 ELSE 1 END, o.observed_at DESC LIMIT 30`).all<CalendarObservation>()).results;
}
