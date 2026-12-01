import type { D1Database } from "../../types/cloudflare-runtime";
import { requiredRuntimeDatabase } from "./runtime-database.ts";
import { serverRequestContext } from "./server-request-reads.ts";
import { renderViiEmail } from "./vii-email-layout.ts";

export const notificationKinds = ["booking", "review"] as const;
export type NotificationKind = typeof notificationKinds[number];
export type NotificationRecipients = Record<NotificationKind, string[]>;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

export function parseRecipients(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > 20) return null;
  const emails = new Set<string>();
  for (const value of input) {
    if (typeof value !== "string") return null;
    const email = value.trim().toLowerCase();
    if (email.length > 254 || !emailPattern.test(email)) return null;
    emails.add(email);
  }
  return [...emails];
}

type EmailMessage = { from: string; to: string; subject: string; text: string; html: string };
type EmailBinding = { send: (message: EmailMessage) => Promise<{ messageId: string }> };
type BookingGuestReceipt = {
  email: string;
  reference: string;
  status: "confirmed" | "pending_approval";
  from: string;
  till: string;
  replay: boolean;
};

const referencePattern = /^[A-Za-z0-9._-]{1,120}$/;

async function runtimeEmailBinding(): Promise<EmailBinding | undefined> {
  const moduleName = "cloudflare:workers";
  try {
    const runtime = await import(/* @vite-ignore */ moduleName);
    return (runtime.env as { VII_OPERATIONS_EMAIL?: EmailBinding }).VII_OPERATIONS_EMAIL;
  } catch { return undefined; }
}

async function provider(env = process.env, binding?: EmailBinding) {
  const name = (env.VII_OPERATIONS_EMAIL_PROVIDER || env.VII_JOIN_EMAIL_PROVIDER || env.VII_QUALITY_EMAIL_PROVIDER || "").trim().toLowerCase();
  if (name === "cloudflare") {
    const email = binding || await runtimeEmailBinding();
    const from = env.VII_OPERATIONS_EMAIL_FROM?.trim() || "";
    return { email, key: "", from, configured: Boolean(email && emailPattern.test(from)) };
  }
  const key = (env.VII_OPERATIONS_EMAIL_API_KEY || env.VII_JOIN_EMAIL_API_KEY || env.VII_QUALITY_EMAIL_API_KEY || "").trim();
  const from = (env.VII_OPERATIONS_EMAIL_FROM || env.VII_JOIN_EMAIL_FROM || env.VII_QUALITY_EMAIL_FROM || "").trim();
  return { email: undefined, key, from, configured: name === "resend" && Boolean(key && from) };
}

export async function notificationDatabase() {
  const db = await requiredRuntimeDatabase("notification_database_unavailable");
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS vii_operations_email_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1), recipients TEXT NOT NULL, version INTEGER NOT NULL,
      updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS vii_operations_email_attempts (
      kind TEXT NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL, provider_ids TEXT,
      created_at TEXT NOT NULL, PRIMARY KEY (kind, reference)
    )`),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_vii_operations_email_latest ON vii_operations_email_attempts(kind, created_at DESC)"),
  ]);
  return db;
}

export async function readNotificationSettings(db: D1Database, env = process.env, binding?: EmailBinding) {
  const row = await db.prepare("SELECT recipients, version FROM vii_operations_email_settings WHERE id = 1")
    .first<{ recipients: string; version: number }>();
  const recipients: NotificationRecipients = row ? JSON.parse(row.recipients) : {
    booking: parseRecipients((env.VII_BOOKING_COPY_RECIPIENTS || "").split(",").map((email) => email.trim()).filter(Boolean)) || [],
    review: [],
  };
  return { recipients, version: row?.version || 0, providerConfigured: (await provider(env, binding)).configured };
}

export async function saveNotificationSettings(db: D1Database, recipients: NotificationRecipients, version: number, actor: string) {
  const params = [JSON.stringify(recipients), actor, new Date().toISOString()];
  const statement = version === 0
    ? db.prepare("INSERT INTO vii_operations_email_settings VALUES (1, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING").bind(...params)
    : db.prepare("UPDATE vii_operations_email_settings SET recipients = ?, updated_by = ?, updated_at = ?, version = version + 1 WHERE id = 1 AND version = ?").bind(...params, version);
  const result = await statement.run();
  if (result.meta.changes !== 1) return null;
  return { recipients, version: version + 1, providerConfigured: (await provider()).configured };
}

export async function latestNotificationAttempts(db: D1Database) {
  const rows = await db.batch<{ kind: NotificationKind; status: string; createdAt: string }>(notificationKinds.map((kind) =>
    db.prepare("SELECT kind, status, created_at AS createdAt FROM vii_operations_email_attempts WHERE kind = ? ORDER BY created_at DESC LIMIT 1").bind(kind)));
  return rows.flatMap((row) => row.results);
}

export async function deliverOperationsNotification(db: D1Database, kind: NotificationKind, reference: string, env = process.env, fetcher = fetch, binding?: EmailBinding, guestEmail?: string) {
  const settings = await readNotificationSettings(db, env, binding);
  const recipients = settings.recipients[kind].filter((email) => email.toLowerCase() !== guestEmail?.toLowerCase());
  if (!recipients.length) return;

  const title = kind === "booking" ? "בקשת הזמנה חדשה" : "חוות דעת חדשה";
  const subject = `${title} ב־VII`;
  const consoleUrl = "https://vii.spaplus.co/admin/operations";
  const link = kind === "booking" ? `${consoleUrl}?q=${encodeURIComponent(reference)}` : consoleUrl;
  const text = `${subject}\nאסמכתה ${reference}\nלפרטים במערכת הניהול: ${link}`;
  const html = renderViiEmail({
    title, status: "התראה לצוות",
    note: "אפשר לפתוח את פרטי הפנייה במערכת הניהול לפי האסמכתה.",
    details: [{ label: "אסמכתה", value: reference, direction: "ltr" }],
    action: { href: link, label: "לפרטים במערכת הניהול" },
  });
  return deliverNotification(db, kind, reference, recipients, { subject, text, html }, env, fetcher, binding);
}

async function deliverNotification(
  db: D1Database, kind: NotificationKind | "booking_guest", reference: string, recipients: string[],
  { subject, text, html }: Pick<EmailMessage, "subject" | "text" | "html">, env: NodeJS.ProcessEnv, fetcher: typeof fetch, binding?: EmailBinding,
) {
  const config = await provider(env, binding);
  const attempt = await db.prepare(`INSERT INTO vii_operations_email_attempts (kind, reference, status, created_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(kind, reference) DO NOTHING`)
    .bind(kind, reference, config.configured ? "sending" : "provider_missing", new Date().toISOString()).run();
  if (!attempt.meta.changes || !config.configured) return;

  let status = "unknown";
  let ids: string[] = [];
  if (config.email) {
    const email = config.email;
    const results = await Promise.allSettled(recipients.map((to) => email.send({ from: config.from, to, subject, text, html })));
    ids = results.flatMap((result) => result.status === "fulfilled" && result.value.messageId ? [result.value.messageId] : []);
    if (ids.length === recipients.length) status = "accepted";
    else if (results.every((result) => result.status === "rejected" &&
      ["E_SENDER_DOMAIN_NOT_AVAILABLE", "E_SENDER_DOMAIN_NOT_CONFIGURED", "E_RECIPIENT_PLAN_RESTRICTED", "E_RECIPIENT_NOT_ALLOWED"].includes(result.reason?.code))) status = "failed";
  } else try {
    const response = await fetcher("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json", "Idempotency-Key": `vii-ops/${kind}/${reference}` },
      body: JSON.stringify(recipients.map((recipient) => ({ from: config.from, to: [recipient], subject, text, html }))),
      signal: AbortSignal.timeout(8000),
    });
    const payload = await response.json().catch(() => null) as { data?: { id?: string }[] } | null;
    if (Array.isArray(payload?.data)) ids = payload.data.flatMap((item) => typeof item?.id === "string" && item.id ? [item.id] : []);
    if (response.ok && ids.length === recipients.length) status = "accepted";
    else if (!response.ok && response.status < 500 && ![408, 409].includes(response.status)) status = "failed";
  } catch { /* An uncertain provider write must not be repeated automatically. */ }
  await db.prepare("UPDATE vii_operations_email_attempts SET status = ?, provider_ids = ? WHERE kind = ? AND reference = ?")
    .bind(status, ids.length ? JSON.stringify(ids) : null, kind, reference).run();
}

function ownedGuestReceipt(receipt: BookingGuestReceipt, env: NodeJS.ProcessEnv) {
  // The pilot enables only the reserved reference until sender ownership is verified.
  const pilotReference = env.VII_VACATION_BOOKING_RECEIPT_PILOT_REFERENCE;
  return env.VII_VACATION_BOOKING_RECEIPT_OWNER === "vii" &&
    (!pilotReference || receipt.reference === pilotReference) &&
    referencePattern.test(receipt.reference) &&
    receipt.email.length <= 254 && emailPattern.test(receipt.email) &&
    /^\d{4}-\d{2}-\d{2}$/.test(receipt.from) && /^\d{4}-\d{2}-\d{2}$/.test(receipt.till);
}

export async function deliverVacationBookingGuestReceipt(
  db: D1Database, receipt: BookingGuestReceipt, env = process.env, fetcher = fetch, binding?: EmailBinding,
) {
  if (receipt.replay || !ownedGuestReceipt(receipt, env)) return;
  const pending = receipt.status === "pending_approval";
  const subject = pending ? "בקשת ההזמנה שלכם התקבלה ב־VII" : "ההזמנה שלכם ב־VII אושרה";
  const detail = pending ? "ההזמנה תאושר סופית לאחר שבעל המתחם ייצור איתכם קשר." : "בעל המתחם אישר את ההזמנה.";
  const arrival = receipt.from.split("-").reverse().join(".");
  const departure = receipt.till.split("-").reverse().join(".");
  const text = `${subject}\n\n${detail}\n\nאסמכתה ${receipt.reference}\nכניסה ${arrival}\nיציאה ${departure}`;
  const html = renderViiEmail({
    title: pending ? "בקשת ההזמנה התקבלה" : "ההזמנה שלכם אושרה",
    status: pending ? "ממתינה לאישור מקום האירוח" : "הזמנה מאושרת",
    description: detail,
    details: [
      { label: "כניסה", value: arrival, direction: "ltr" },
      { label: "יציאה", value: departure, direction: "ltr" },
      { label: "אסמכתה", value: receipt.reference, direction: "ltr" },
    ],
  });
  return deliverNotification(db, "booking_guest", receipt.reference, [receipt.email], { subject, text, html }, env, fetcher, binding);
}

export async function notifyOperations(kind: NotificationKind, reference: string, guestReceipt?: BookingGuestReceipt) {
  if (!referencePattern.test(reference)) return;
  const receipt = kind === "booking" && guestReceipt?.reference === reference && ownedGuestReceipt(guestReceipt, process.env)
    ? guestReceipt
    : undefined;
  const work = notificationDatabase().then((db) => Promise.all([
    deliverOperationsNotification(db, kind, reference, process.env, fetch, undefined, receipt?.email),
    receipt && deliverVacationBookingGuestReceipt(db, receipt),
  ])).catch(() => {
    console.error("VII operations email could not be recorded or dispatched", { kind });
  });
  const context = serverRequestContext();
  if (context) context.waitUntil(work);
  else await work;
}
