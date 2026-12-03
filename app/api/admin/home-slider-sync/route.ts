import { getRequestExecutionContext } from "vinext/shims/request-context";
import { readJsonBody } from "../../../../shared/request-body.ts";
import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { readHomeSliderSync, runHomeSliderSync, setHomeSliderSync } from "../../../lib/home-slider-sync.ts";
import { requiredRuntimeDatabase } from "../../../lib/runtime-database.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const bad = (error: string, status: number) => Response.json({ error }, { status, headers });
const getDb = () => requiredRuntimeDatabase("slider_sync_storage_unavailable");

export async function GET(request: Request) {
  if (!await authorizedAdminSession(request).catch(() => null)) return bad("forbidden", 403);
  try {
    return Response.json(await readHomeSliderSync(await getDb()), { headers });
  } catch {
    return bad("slider_sync_unavailable", 503);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin || !await authorizedAdminSession(request).catch(() => null)) return bad("forbidden", 403);
  let body: { id?: unknown; action?: unknown; interval?: unknown };
  try {
    body = await readJsonBody<typeof body>(request, { maxBytes: 600, deadlineMs: 3000 });
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("invalid_request", 400);
  } catch { return bad("invalid_request", 400); }
  if (typeof body.id !== "string" || !/^(near|holiday|event|spa):[a-z0-9-]{1,30}$/.test(body.id)) return bad("invalid_request", 400);
  const refresh = body.action === "refresh";
  if (!refresh && (body.action !== "interval" || body.interval !== null && !Number.isSafeInteger(body.interval))) return bad("invalid_request", 400);
  try {
    const db = await getDb();
    const applied = await setHomeSliderSync(db, body.id, (body.interval as number | null) ?? null, refresh);
    if (!applied) return bad("selection_unavailable", 422);
    if (refresh) {
      const operation = runHomeSliderSync(db, new Date(), { only: body.id })
        .catch(() => console.warn("VII manual slider sync remains queued"));
      const context = getRequestExecutionContext();
      if (context) context.waitUntil(operation);
      else await operation;
    }
    return Response.json({ accepted: true }, { headers, status: refresh ? 202 : 200 });
  } catch {
    return bad("slider_sync_unavailable", 503);
  }
}
