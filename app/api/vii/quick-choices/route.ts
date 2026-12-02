import { quickChoiceWorlds } from "../../../lib/quick-choices.ts";
import { readQuickChoiceLists } from "../../../lib/quick-choices-store.ts";
import { runtimeD1Database } from "../../../lib/runtime-database.ts";
import type { D1Database } from "../../../../types/cloudflare-runtime";

const headers = { "Cache-Control": "no-store" };

export async function publicQuickChoicesResponse(database?: D1Database) {
  try {
    if (!database) throw new Error("quick_choices_database_unavailable");
    const lists = await readQuickChoiceLists(database);
    const worlds = Object.fromEntries(quickChoiceWorlds.map(world => [world, lists[world].choices.filter(choice => choice.state === "active")]));
    return Response.json({ worlds }, { headers });
  } catch {
    return Response.json({ error: "quick_choices_unavailable" }, { status: 503, headers });
  }
}

export async function GET() {
  return publicQuickChoicesResponse(await runtimeD1Database().catch(() => undefined));
}
