import { dealClockKey } from "./deal-clock.ts";
import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { publicCatalogSummaries } from "./public-catalog-read.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { spaDealDays } from "./spa-deal-window.ts";
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from "./spa-discovery-cache-key.ts";
import { selectSpaPackageDeals, spaSliderRepresentatives, type SpaDealAudience, type SpaPackageDeal } from "./spa-package-deals.ts";
import type { SpaAvailabilityRow } from "./spa-availability.ts";
import type { SpaPlusSite } from "../data/spaplus.ts";

export type PreparedSpaOffers = {
  checkedAt: string;
  renderedAt: string;
  clockKey: string;
  days: string[];
  offers: Record<string, Record<SpaDealAudience, SpaPackageDeal[]>>;
};

export async function readHomeSpaOffers(now: Date): Promise<PreparedSpaOffers | null> {
  const db = await runtimeCatalogDatabase();
  if (!db) return null;
  const [catalog, accepted] = await Promise.all([
    publicCatalogSummaries<SpaPlusSite>("spa"),
    readCachedDiscovery<SpaAvailabilityRow[]>({ db, key: spaDiscoveryAvailabilityCacheKey, policy: SPA_DISCOVERY_POLICY, validate: Array.isArray }).catch(() => null),
  ]);
  if (!accepted) return null;
  const checkedAt = Date.parse(accepted.cache.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > now.getTime()
    || now.getTime() - checkedAt >= SPA_DISCOVERY_POLICY.staleMs - 6 * 60_000) return null;
  const offers: PreparedSpaOffers["offers"] = {};
  for (const day of spaDealDays(now)) {
    const rows = accepted.value.filter(row => row.date === day);
    if (!rows.length) continue;
    const prepare = (audience: SpaDealAudience) => spaSliderRepresentatives(selectSpaPackageDeals(catalog, rows, day, audience)).slice(0, 6);
    const choices = { single: prepare("single"), couple: prepare("couple"), group: prepare("group") };
    if (Object.values(choices).some(items => items.length > 0)) offers[day] = choices;
  }
  const days = Object.keys(offers);
  return days.length ? { checkedAt: accepted.cache.checkedAt, renderedAt: now.toISOString(), clockKey: dealClockKey(now), days, offers } : null;
}
