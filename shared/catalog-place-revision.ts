import type { D1Database } from "../types/cloudflare-runtime";
import type { EditableCatalogWorld } from "./catalog-place-fresh-read.ts";

export const catalogPlaceRevisionSql = `(SELECT r.id FROM supplier_catalog_runs r
  WHERE r.world = s.world AND r.source = 'manual-place' AND r.status = 'accepted'
    AND r.started_at >= COALESCE(s.accepted_at, '')
  ORDER BY r.started_at DESC, r.rowid DESC LIMIT 1)`;

export async function readCatalogPlaceRevision(db: Pick<D1Database, "prepare">, world: EditableCatalogWorld) {
  const result = await db.prepare(`SELECT s.active_run_id AS activeRunId, ${catalogPlaceRevisionSql} AS placeRevision
    FROM supplier_catalog_state s WHERE s.world = ?`).bind(world).first<{ activeRunId: string | null; placeRevision: string | null }>();
  return result?.activeRunId ? `${result.activeRunId}:${result.placeRevision ?? ""}` : null;
}
