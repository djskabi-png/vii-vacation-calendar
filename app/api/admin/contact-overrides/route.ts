import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { requestOriginMatches } from "../../../lib/request-origin.ts";
import { controllableWorlds, type ControllableWorld } from "../../../lib/world-availability.ts";
import { contactChannels, supplierContactKey, type ContactChannel, type ContactVisibility } from "../../../lib/contact-visibility.ts";
import { readContactVisibility, saveContactVisibility } from "../../../lib/contact-visibility-store.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const invalid = () => Response.json({ error: "invalid_request" }, { status: 400, headers });
const forbidden = () => Response.json({ error: "forbidden" }, { status: 403, headers });
const unavailable = () => Response.json({ error: "contact_visibility_unavailable" }, { status: 503, headers });

function target(world: unknown, placeId: unknown) {
  if (!controllableWorlds.includes(world as ControllableWorld) || typeof placeId !== "string" || !/^[a-z0-9][a-z0-9-]{0,95}$/i.test(placeId.trim())) return null;
  return { world: world as ControllableWorld, key: supplierContactKey(world as string, placeId) };
}

function result(policy: ContactVisibility, selected: NonNullable<ReturnType<typeof target>>) {
  return Response.json({ defaults: policy.worlds[selected.world] ?? {}, override: policy.suppliers[selected.key] ?? {} }, { headers });
}

export async function GET(request: Request) {
  if (!await authorizedAdminSession(request).catch(() => null)) return forbidden();
  const query = new URL(request.url).searchParams;
  const selected = target(query.get("world"), query.get("placeId"));
  if (!selected) return invalid();
  try {
    return result(await readContactVisibility({ fresh: true, admin: true }), selected);
  } catch { return unavailable(); }
}

export async function POST(request: Request) {
  const session = await authorizedAdminSession(request).catch(() => null);
  if (!session || !requestOriginMatches(request)) return forbidden();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const selected = target(body?.world, body?.placeId);
  if (!body || !selected || !contactChannels.includes(body.channel as ContactChannel)
      || (typeof body.visible !== "boolean" && body.visible !== null)) return invalid();
  try {
    return result(await saveContactVisibility(selected.world, selected.key, body.channel as ContactChannel, body.visible, session.email), selected);
  } catch { return unavailable(); }
}
