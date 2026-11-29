import catalog from "../data/sergey-public-catalog.json" with { type: "json" };
import type { D1Database } from "../../types/cloudflare-runtime";
import type { SupplierCatalogWorld } from "./supplier-catalog-store.ts";
import { runtimeDatabase } from "./runtime-database.ts";

const bundled = {
  vacations: new Set(catalog.places.filter((place) => place.world === "vacations").map((place) => place.supplierId)),
  events: new Set(catalog.places.filter((place) => place.world === "events").map((place) => place.supplierId)),
};

export async function runtimeCatalogDatabase(): Promise<D1Database | null> {
  try {
    return await runtimeDatabase() || null;
  } catch { return null; }
}

export async function publishedSupplierIds(world: Extract<SupplierCatalogWorld, "vacations" | "events">,
  database?: D1Database | null): Promise<ReadonlySet<number>> {
  const db = database === undefined ? await runtimeCatalogDatabase() : database;
  if (!db) return bundled[world];
  // The bundled catalog is the immutable, release-tested last-known public
  // generation. A temporary database read failure must not take every dated
  // search and calendar request offline. An accepted generation that can be
  // read but is incomplete still fails closed below.
  type PublishedRow = { activeRunId: string | null; activeCount: number; supplierId: number | null };
  let rows: PublishedRow[];
  try {
    rows = (await db.prepare(`SELECT s.active_run_id AS activeRunId, s.active_count AS activeCount,
        e.supplier_id AS supplierId
      FROM supplier_catalog_state s
      LEFT JOIN supplier_catalog_entries e ON e.run_id = s.active_run_id AND e.world = s.world
      WHERE s.world = ? ORDER BY e.supplier_id`).bind(world).all<PublishedRow>()).results;
  } catch { return bundled[world]; }
  if (!rows[0]?.activeRunId) return bundled[world];
  const ids = rows.flatMap(row => row.supplierId === null ? [] : [row.supplierId]);
  if (ids.length !== rows[0].activeCount) throw new Error("catalog_active_generation_incomplete");
  return new Set(ids);
}
