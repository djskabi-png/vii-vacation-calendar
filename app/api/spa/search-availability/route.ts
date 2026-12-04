import { readCachedDiscovery } from "../../../lib/discovery-offer-cache.ts";
import { runtimeCatalogDatabase } from "../../../lib/published-supplier-ids.ts";
import { spaSearchDateMode } from "../../../lib/spa-deal-window.ts";
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from "../../../lib/spa-discovery-cache-key.ts";
import type { SpaAvailabilityRow } from "../../../lib/spa-availability.ts";

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") || "";
  const mode = spaSearchDateMode(date);
  const noStore = { "Cache-Control": "no-store" };
  if (mode === "browse") return Response.json({ mode }, { headers: noStore });
  if (mode === "invalid") return Response.json({ error: "invalid_date" }, { status: 400, headers: noStore });

  try {
    const snapshot = await readCachedDiscovery<SpaAvailabilityRow[]>({
      db: await runtimeCatalogDatabase(),
      key: spaDiscoveryAvailabilityCacheKey,
      policy: SPA_DISCOVERY_POLICY,
      validate: Array.isArray,
    });
    const rows = snapshot.value.filter((row) => row.date === date);
    if (!rows.length) throw new Error("spa_date_not_in_snapshot");
    const availableSiteIds = [...new Set(rows.filter((row) => row.available > 0).map((row) => row.siteID))];
    return Response.json({ mode, availableSiteIds }, {
      headers: { "Cache-Control": "private, max-age=30", "X-VII-Discovery-Cache": snapshot.cache.status },
    });
  } catch {
    return Response.json({ error: "availability_unavailable" }, { status: 503, headers: noStore });
  }
}
