import { quickChoiceWorlds } from "../../../lib/quick-choices.ts";
import { readQuickChoiceLists } from "../../../lib/quick-choices-store.ts";
import { runtimeD1Database } from "../../../lib/runtime-database.ts";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const lists = await readQuickChoiceLists(await runtimeD1Database());
    const worlds = Object.fromEntries(quickChoiceWorlds.map(world => [world, lists[world].choices.filter(choice => choice.state === "active")]));
    return Response.json({ worlds }, { headers });
  } catch {
    return Response.json({ error: "quick_choices_unavailable" }, { status: 503, headers });
  }
}
