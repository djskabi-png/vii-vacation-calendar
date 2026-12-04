import { readCachedDiscovery } from "../app/lib/discovery-offer-cache.ts";
import { DATED_DISCOVERY_POLICY, validDatedSnapshot } from "../app/lib/exact-vacation-discovery.ts";
import { exactEventAvailability } from "../app/lib/event-search-request.ts";
import type { D1Database } from "../types/cloudflare-runtime";
import { readSmallBody } from "./exact-vacation-discovery.ts";

export async function eventSearchAvailabilityResponse(request: Request, db: D1Database) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return null;
  const body = await readSmallBody(request);
  const exact = body && exactEventAvailability(body);
  if (!exact) return null;

  const started = performance.now();
  if (exact.discovery) {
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

  // A venue inquiry is live. Discovery misses use the existing lease and
  // supplier handling as before. Both can bypass rendering the application.
  const { POST } = await import("../app/api/vii/live-search/route.ts");
  const response = await POST(request);
  response.headers.append("Server-Timing", `vii-event-route;dur=${Math.round(performance.now() - started)}`);
  return response;
}
