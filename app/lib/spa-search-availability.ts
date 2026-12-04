import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from "./spa-discovery-cache-key.ts";
import type { SpaAvailabilityRow } from "./spa-availability.ts";

export type SpaSearchAvailabilitySeed = { date: string; availableSiteIds: number[] };

export async function readSpaSearchAvailability(date: string) {
  const snapshot = await readCachedDiscovery<SpaAvailabilityRow[]>({
    db: await runtimeCatalogDatabase(),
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
