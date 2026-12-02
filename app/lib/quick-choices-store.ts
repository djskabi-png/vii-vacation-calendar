import type { D1Database } from "../../types/cloudflare-runtime";
import { defaultQuickChoices, isQuickChoiceWorld, parseQuickChoices, quickChoiceWorlds, type QuickChoice, type QuickChoiceList, type QuickChoiceLists, type QuickChoiceWorld } from "./quick-choices.ts";

const table = "vii_search_quick_choices";
const initial = () => Object.fromEntries(quickChoiceWorlds.map(world => [world, { revision: 0, choices: defaultQuickChoices() }])) as QuickChoiceLists;

export async function readQuickChoiceLists(db: D1Database): Promise<QuickChoiceLists> {
  const lists = initial();
  let rows;
  try {
    rows = await db.prepare("SELECT world, revision, choices_json AS choices FROM " + table)
      .all<{ world: string; revision: number; choices: string }>();
  } catch (error) {
    // Pre-migration installations read the original defaults. Operational
    // errors and bad stored data must not revive previously removed entries.
    if (String(error).includes("no such table: " + table)) return lists;
    throw error;
  }
  if (!rows.success) throw new Error("quick_choices_unavailable");
  for (const row of rows.results) {
    if (!isQuickChoiceWorld(row.world)) continue;
    const choices = parseQuickChoices(JSON.parse(row.choices));
    if (!choices) throw new Error("invalid_stored_quick_choices");
    lists[row.world] = { revision: row.revision, choices };
  }
  return lists;
}

export async function readPublishedQuickChoices(db: D1Database) {
  const lists = await readQuickChoiceLists(db);
  return Object.fromEntries(quickChoiceWorlds.map(world => [world, lists[world].choices.filter(choice => choice.state === "active")])) as Record<QuickChoiceWorld, QuickChoice[]>;
}

export async function saveQuickChoiceList(db: D1Database, world: QuickChoiceWorld, revision: number, choices: QuickChoice[], actor: string): Promise<QuickChoiceList | null> {
  await db.prepare("CREATE TABLE IF NOT EXISTS " + table + " (world TEXT PRIMARY KEY, revision INTEGER NOT NULL, choices_json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL)").run();
  const now = new Date().toISOString();
  const startingRows = JSON.stringify(defaultQuickChoices());
  const result = await db.batch([
    ...quickChoiceWorlds.map(key => db.prepare("INSERT OR IGNORE INTO " + table + " (world, revision, choices_json, updated_at, updated_by) VALUES (?, 0, ?, ?, 'defaults')")
      .bind(key, startingRows, now)),
    db.prepare("UPDATE " + table + " SET revision = revision + 1, choices_json = ?, updated_at = ?, updated_by = ? WHERE world = ? AND revision = ?")
      .bind(JSON.stringify(choices), now, actor, world, revision),
  ]);
  return result.at(-1)?.meta.changes === 1 ? { revision: revision + 1, choices } : null;
}
