import type { D1Database } from "../types/cloudflare-runtime";
import { DATED_DISCOVERY_POLICY, exactVacationDiscoveryKey, validDatedSnapshot } from "../app/lib/exact-vacation-discovery.ts";
import { readCachedDiscovery } from "../app/lib/discovery-offer-cache.ts";

export async function readSmallBody(request: Request) {
  const reader = request.clone().body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let length = 0;
  let json = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) return null;
      json += decoder.decode(value, { stream: true });
    }
    const value: unknown = JSON.parse(json + decoder.decode());
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** Public, validated snapshot reads avoid loading the app router. A stale or
 * missing snapshot is handed back to the original route for lease-based refresh. */
export async function exactVacationDiscoveryResponse(request: Request, db: D1Database | undefined) {
  if (!db) return null;
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return null;
  const body = await readSmallBody(request);
  const key = body && exactVacationDiscoveryKey(body);
  if (!key) return null;
  const started = performance.now();
  const value = await readCachedDiscovery<Record<string, unknown>>({
    key, db, policy: DATED_DISCOVERY_POLICY, validate: validDatedSnapshot,
  }).catch(() => null);
  if (value?.cache.status !== "fresh") return null;
  return Response.json({ ...value.value, cache: value.cache }, {
    headers: {
      "Cache-Control": "no-store",
      "X-VII-Discovery-Cache": "fresh",
      "Server-Timing": `vii-exact-snapshot;dur=${Math.round(performance.now() - started)}`,
    },
  });
}
