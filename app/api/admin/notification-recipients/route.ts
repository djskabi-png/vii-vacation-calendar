import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { latestNotificationAttempts, notificationDatabase, parseRecipients, readNotificationSettings, saveNotificationSettings } from "../../../lib/operations-notifications.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const error = (code: string, status: number) => Response.json({ error: code }, { status, headers });

export async function GET(request: Request) {
  if (!await authorizedAdminSession(request).catch(() => null)) return error("forbidden", 403);
  try {
    const db = await notificationDatabase();
    const [settings, attempts] = await Promise.all([readNotificationSettings(db), latestNotificationAttempts(db)]);
    return Response.json({ ...settings, attempts }, { headers });
  } catch { return error("unavailable", 503); }
}

export async function POST(request: Request) {
  const actor = await authorizedAdminSession(request).catch(() => null);
  if (!actor || request.headers.get("origin") !== new URL(request.url).origin) return error("forbidden", 403);
  const raw = await request.text().catch(() => "");
  if (raw.length > 12000) return error("invalid_input", 413);
  let input;
  try { input = JSON.parse(raw); } catch { return error("invalid_input", 400); }
  const booking = parseRecipients(input?.recipients?.booking);
  const review = parseRecipients(input?.recipients?.review);
  if (!booking || !review || !Number.isSafeInteger(input?.version) || input.version < 0) return error("invalid_input", 400);
  try {
    const saved = await saveNotificationSettings(await notificationDatabase(), { booking, review }, input.version, actor.email);
    return saved ? Response.json(saved, { headers }) : error("version_conflict", 409);
  } catch { return error("unavailable", 503); }
}
