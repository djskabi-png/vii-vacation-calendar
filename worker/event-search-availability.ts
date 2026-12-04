import { readCachedDiscovery } from "../app/lib/discovery-offer-cache.ts";
import { DATED_DISCOVERY_POLICY, validDatedSnapshot } from "../app/lib/exact-vacation-discovery.ts";
import { exactEventAvailability } from "../app/lib/event-search-request.ts";
import { publishedSupplierIds } from "../app/lib/published-supplier-ids.ts";
import { liveSupplierSearch } from "../app/lib/vii-live-search.ts";
import { supplierToken } from "../app/lib/vii-supplier-token.ts";
import { requestStageTiming } from "../app/lib/request-stage-timing.ts";
import type { D1Database } from "../types/cloudflare-runtime";
import { readSmallBody } from "./exact-vacation-discovery.ts";

export async function eventSearchAvailabilityResponse(request: Request, db: D1Database) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return null;
  const body = await readSmallBody(request);
  const exact = body && exactEventAvailability(body);
  if (!exact) return null;

  const started = performance.now();
  if (!exact.discovery) {
    const timing = requestStageTiming();
    try {
      const [token, publishedIds] = await Promise.all([
        timing.measure("availability_token", supplierToken),
        timing.measure("availability_catalog", () => publishedSupplierIds("events", db)),
      ]);
      const result = await liveSupplierSearch({
        world: "events", from: exact.from, till: exact.till, guests: exact.guests, slot: exact.slot,
        token, publishedIds, timing,
      });
      return Response.json(result, {
        headers: { "Cache-Control": "no-store", "Server-Timing": timing.header() },
      });
    } catch {
      return Response.json({ error: "supplier_unavailable" }, {
        status: 503, headers: { "Cache-Control": "no-store", "Server-Timing": timing.header() },
      });
    }
  } else {
    const value = await readCachedDiscovery<Record<string, unknown>>({
      db, key: exact.key, policy: DATED_DISCOVERY_POLICY, validate: validDatedSnapshot,
    }).catch(() => null);
    if (value?.cache.status === "fresh") {
      return Response.json({ ...value.value, cache: value.cache }, {
        headers: {
          "Cache-Control": "no-store",
          "X-VII-Discovery-Cache": "fresh",
          "Server-Timing": `vii-event-snapshot;dur=${Math.round(performance.now() - started)}`,
        },
      });
    }
  }

  // Discovery misses keep the existing lease and supplier handling.
  const { POST } = await import("../app/api/vii/live-search/route.ts");
  const response = await POST(request);
  response.headers.append("Server-Timing", `vii-event-route;dur=${Math.round(performance.now() - started)}`);
  return response;
}
