import type { D1Database } from "../../types/cloudflare-runtime";
import type { SupplierCatalogWorld } from "./supplier-catalog-store.ts";
import { runtimeDatabase } from "./runtime-database.ts";

type PublishedWorld = Extract<SupplierCatalogWorld, "vacations" | "events">;
const bundledIds = new Map<PublishedWorld, ReadonlySet<number>>();

async function bundledSupplierIds(world: PublishedWorld) {
  const cached = bundledIds.get(world);
  if (cached) return cached;

  const { default: catalog } = await import("../data/sergey-public-catalog.json", { with: { type: "json" } });
  const ids = new Set(catalog.places.filter((place) => place.world === world).map((place) => place.supplierId));
  bundledIds.set(world, ids);
  return ids;
}

export async function runtimeCatalogDatabase(): Promise<D1Database | null> {
  try {
    return await runtimeDatabase() || null;
  } catch { return null; }
}

export async function publishedSupplierIds(world: PublishedWorld,
  database?: D1Database | null): Promise<ReadonlySet<number>> {
  const db = database === undefined ? await runtimeCatalogDatabase() : database;
  if (!db) return bundledSupplierIds(world);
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
  } catch { return bundledSupplierIds(world); }
  if (!rows[0]?.activeRunId) return bundledSupplierIds(world);
  const ids = rows.flatMap(row => row.supplierId === null ? [] : [row.supplierId]);
  if (ids.length !== rows[0].activeCount) throw new Error("catalog_active_generation_incomplete");
  return new Set(ids);
}
