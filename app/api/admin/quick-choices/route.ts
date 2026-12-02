import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { isQuickChoiceWorld, parseQuickChoices } from "../../../lib/quick-choices.ts";
import { readQuickChoiceLists, saveQuickChoiceList } from "../../../lib/quick-choices-store.ts";
import { requestOriginMatches } from "../../../lib/request-origin.ts";
import { runtimeD1Database } from "../../../lib/runtime-database.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request) {
  if (!await authorizedAdminSession(request).catch(() => null)) return Response.json({ error: "forbidden" }, { status: 403, headers });
  try {
    return Response.json({ worlds: await readQuickChoiceLists(await runtimeD1Database()) }, { headers });
  } catch {
    return Response.json({ error: "quick_choices_unavailable" }, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  const session = await authorizedAdminSession(request).catch(() => null);
  if (!session || !requestOriginMatches(request)) return Response.json({ error: "forbidden" }, { status: 403, headers });
  const body = await request.json().catch(() => null);
  const choices = parseQuickChoices(body?.choices);
  if (!isQuickChoiceWorld(body?.world) || !Number.isSafeInteger(body.revision) || body.revision < 0 || !choices) {
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  try {
    const result = await saveQuickChoiceList(await runtimeD1Database(), body.world, body.revision, choices, session.email);
    if (!result) return Response.json({ error: "version_conflict" }, { status: 409, headers });
    return Response.json(result, { headers });
  } catch {
    return Response.json({ error: "quick_choices_unavailable" }, { status: 503, headers });
  }
}
