import { requiredRuntimeDatabase } from "./runtime-database.ts";
import { controllableWorlds, type ControllableWorld } from "./world-availability.ts";
import { emptyContactVisibility, type ContactChannel, type ContactVisibility } from "./contact-visibility.ts";

type Row = { world: ControllableWorld; supplier: string; phone: number | null; whatsapp: number | null };
let cache: { value: ContactVisibility; validUntil: number } | undefined;
let initialization: Promise<void> | undefined;
const table = "vii_contact_visibility";

async function database() {
  return requiredRuntimeDatabase("contact_visibility_unavailable");
}

async function initialize(db: Awaited<ReturnType<typeof database>>) {
  initialization ??= db.prepare(`CREATE TABLE IF NOT EXISTS ${table} (
    world TEXT NOT NULL, supplier TEXT NOT NULL, phone INTEGER, whatsapp INTEGER,
    updated_at TEXT NOT NULL, updated_by TEXT NOT NULL, PRIMARY KEY(world, supplier)
  )`).run().then(() => undefined).catch(error => { initialization = undefined; throw error; });
  await initialization;
}

export async function readContactVisibility({ fresh = false, admin = false } = {}): Promise<ContactVisibility> {
  if (!fresh && cache && cache.validUntil > Date.now()) return cache.value;
  const value = await queryContactVisibility(admin, 250);
  return value ?? cache?.value ?? emptyContactVisibility;
}

// Cached HTML and fallbacks can be useful for phone rendering. The live
// policy endpoint must distinguish an unavailable read from an empty policy.
export function readCurrentContactVisibility() {
  return queryContactVisibility(false, 2_500);
}

async function queryContactVisibility(admin: boolean, timeoutMs: number): Promise<ContactVisibility | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const db = await database();
    if (admin) await initialize(db);
    const query = db.prepare(`SELECT world, supplier, phone, whatsapp FROM ${table} WHERE phone IS NOT NULL OR whatsapp IS NOT NULL`).all<Row>();
    const result = admin ? await query : await Promise.race([
      query,
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (!result) return null;
    if (!result.success) throw new Error("contact_visibility_unavailable");
    const value: ContactVisibility = { worlds: {}, suppliers: {} };
    for (const row of result.results) {
      if (!controllableWorlds.includes(row.world)) continue;
      const channels = {
        ...(row.phone !== null ? { phone: row.phone === 1 } : {}),
        ...(row.whatsapp !== null ? { whatsapp: row.whatsapp === 1 } : {}),
      };
      if (row.supplier) value.suppliers[row.supplier] = channels;
      else value.worlds[row.world] = channels;
    }
    cache = { value, validUntil: Date.now() + 20_000 };
    return value;
  } catch (error) {
    if (admin) throw error;
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function saveContactVisibility(world: ControllableWorld, supplier: string, channel: ContactChannel, visible: boolean | null, actor: string) {
  const db = await database();
  await initialize(db);
  const column = channel === "phone" ? "phone" : "whatsapp";
  await db.prepare(`INSERT INTO ${table} (world, supplier, ${column}, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(world, supplier) DO UPDATE SET
     ${column} = excluded.${column}, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(world, supplier, visible === null ? null : Number(visible), new Date().toISOString(), actor.slice(0, 200)).run();
  cache = undefined;
  return readContactVisibility({ fresh: true, admin: true });
}
