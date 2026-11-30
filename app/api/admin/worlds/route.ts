import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { controllableWorlds, readWorldAvailability, setWorldAvailability, type ControllableWorld } from "../../../lib/world-availability.ts";
import { requestOriginMatches } from "../../../lib/request-origin.ts";
import { contactChannels, type ContactChannel } from "../../../lib/contact-visibility.ts";
import { readContactVisibility, saveContactVisibility } from "../../../lib/contact-visibility-store.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request) {
  if (!await authorizedAdminSession(request).catch(() => null)) return Response.json({ error: "forbidden" }, { status: 403, headers });
  try {
    const [worlds, contacts] = await Promise.all([readWorldAvailability(), readContactVisibility({ fresh: true, admin: true })]);
    return Response.json({ worlds, contacts }, { headers });
  } catch {
    return Response.json({ error: "world_control_unavailable" }, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  const session = await authorizedAdminSession(request).catch(() => null);
  if (!session) return Response.json({ error: "forbidden" }, { status: 403, headers });
  if (!requestOriginMatches(request)) return Response.json({ error: "invalid_origin" }, { status: 403, headers });
  const body = await request.json().catch(() => null) as { world?: unknown; enabled?: unknown; channel?: unknown; visible?: unknown } | null;
  if (!body || typeof body.world !== "string" || !controllableWorlds.includes(body.world as ControllableWorld)) {
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  const world = body.world as ControllableWorld;
  try {
    if (typeof body.enabled === "boolean" && body.channel === undefined) {
      return Response.json({ worlds: await setWorldAvailability(world, body.enabled, session.email) }, { headers });
    }
    if (contactChannels.includes(body.channel as ContactChannel) && typeof body.visible === "boolean" && body.enabled === undefined) {
      const contacts = await saveContactVisibility(world, "", body.channel as ContactChannel, body.visible, session.email);
      return Response.json({ contacts }, { headers });
    }
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  } catch {
    return Response.json({ error: "world_control_unavailable" }, { status: 503, headers });
  }
}
