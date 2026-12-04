import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from "./spa-discovery-cache-key.ts";
import { spaSearchDateMode } from "./spa-deal-window.ts";
import type { SpaAvailabilityRow } from "./spa-availability.ts";
import type { D1Database } from "../../types/cloudflare-runtime";

export type SpaSearchAvailabilitySeed = { date: string; availableSiteIds: number[] };

export async function readSpaSearchAvailability(date: string, database?: D1Database) {
  const snapshot = await readCachedDiscovery<SpaAvailabilityRow[]>({
    db: database ?? await runtimeCatalogDatabase(),
    key: spaDiscoveryAvailabilityCacheKey,
    policy: SPA_DISCOVERY_POLICY,
    validate: Array.isArray,
  });
  const rows = snapshot.value.filter((row) => row.date === date);
  if (!rows.length) throw new Error("spa_date_not_in_snapshot");

  const seed: SpaSearchAvailabilitySeed = {
    date,
    availableSiteIds: [...new Set(rows.filter((row) => row.available > 0).map((row) => row.siteID))],
  };
  return { seed, cacheStatus: snapshot.cache.status };
}

export async function spaSearchAvailabilityResponse(date: string, database?: D1Database) {
  const mode = spaSearchDateMode(date);
  const noStore = { "Cache-Control": "no-store" };
  if (mode === "browse") return Response.json({ mode }, { headers: noStore });
  if (mode === "invalid") return Response.json({ error: "invalid_date" }, { status: 400, headers: noStore });

  try {
    const { seed, cacheStatus } = await readSpaSearchAvailability(date, database);
    return Response.json({ mode, availableSiteIds: seed.availableSiteIds }, {
      headers: { "Cache-Control": "private, max-age=30", "X-VII-Discovery-Cache": cacheStatus },
    });
  } catch {
    return Response.json({ error: "availability_unavailable" }, { status: 503, headers: noStore });
  }
}
