import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { deliverOperationsNotification, parseRecipients, readNotificationSettings, saveNotificationSettings } from "../app/lib/operations-notifications.ts";

function store() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE vii_operations_email_settings (id INTEGER PRIMARY KEY, recipients TEXT, version INTEGER, updated_by TEXT, updated_at TEXT);
    CREATE TABLE vii_operations_email_attempts (kind TEXT, reference TEXT, status TEXT, provider_ids TEXT, created_at TEXT, PRIMARY KEY (kind, reference));`);
  return {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const run = (params) => ({ meta: statement.run(...params) });
      const first = (params) => statement.get(...params) || null;
      return { first: () => first([]), bind: (...params) => ({ first: () => first(params), run: () => run(params) }) };
    },
  };
}

const mailEnv = {
  VII_BOOKING_COPY_RECIPIENTS: "operations@example.com",
  VII_OPERATIONS_EMAIL_PROVIDER: "resend",
  VII_OPERATIONS_EMAIL_API_KEY: "fake-key",
  VII_OPERATIONS_EMAIL_FROM: "VII <notice@example.com>",
};

test("notification settings start with the booking copy address and can be replaced or cleared", async () => {
  const db = store();
  assert.equal(parseRecipients(["bad-address"]), null);
  assert.deepEqual(parseRecipients([" SAME@example.com ", "same@example.com"]), ["same@example.com"]);
  const original = await readNotificationSettings(db, mailEnv);
  assert.deepEqual(original.recipients, { booking: ["operations@example.com"], review: [] });
  assert.equal(original.providerConfigured, true);
  const changed = { booking: [], review: ["moderation@example.com"] };
  assert.equal((await saveNotificationSettings(db, changed, 0, "admin@example.com")).version, 1);
  assert.equal(await saveNotificationSettings(db, original.recipients, 0, "admin@example.com"), null);
  assert.deepEqual((await readNotificationSettings(db, mailEnv)).recipients, changed);
});

test("each booking or review is sent once and email addresses are isolated per message", async () => {
  const db = store();
  await saveNotificationSettings(db, { booking: ["one@example.com", "two@example.com"], review: ["review@example.com"] }, 0, "admin@example.com");
  const calls = [];
  const provider = async (url, options) => {
    const messages = JSON.parse(options.body);
    calls.push({ key: options.headers["Idempotency-Key"], messages });
    return Response.json({ data: messages.map((_, index) => ({ id: `provider-${index}` })) });
  };
  await Promise.all([
    deliverOperationsNotification(db, "booking", "VII-test-reference", mailEnv, provider),
    deliverOperationsNotification(db, "booking", "VII-test-reference", mailEnv, provider),
  ]);
  await deliverOperationsNotification(db, "review", "VII-test-reference", mailEnv, provider);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(({ messages }) => messages.map(({ to }) => to)), [[["one@example.com"], ["two@example.com"]], [["review@example.com"]]]);
  assert.deepEqual(calls.map(({ key }) => key), ["vii-ops/booking/VII-test-reference", "vii-ops/review/VII-test-reference"]);
  assert.match(calls[0].messages[0].html, /dir="rtl"/);
  assert.match(calls[0].messages[0].html, /\/admin\/operations\?q=VII-test-reference/);
  assert.doesNotMatch(calls[1].messages[0].html, /\?q=/);
  assert.equal((await db.prepare("SELECT status FROM vii_operations_email_attempts WHERE kind = ?").bind("booking").first()).status, "accepted");
});

test("an uncertain send remains visible and a repeated event does not send a second copy", async () => {
  const db = store();
  let aimed = 0;
  const networkFailure = async () => { aimed++; throw new Error("connection lost"); };
  await deliverOperationsNotification(db, "booking", "VII-test-uncertain", mailEnv, networkFailure);
  await deliverOperationsNotification(db, "booking", "VII-test-uncertain", mailEnv, networkFailure);
  assert.equal(aimed, 1);
  assert.equal((await db.prepare("SELECT status FROM vii_operations_email_attempts").first()).status, "unknown");
});

test("Cloudflare Email Sending uses the existing binding without a key and sends a separate message per recipient", async () => {
  const db = store();
  const env = { ...mailEnv, VII_OPERATIONS_EMAIL_PROVIDER: "cloudflare", VII_OPERATIONS_EMAIL_FROM: "notices@example.com" };
  const messages = [];
  const binding = { send: async (message) => { messages.push(message); return { messageId: "cloudflare-id" }; } };
  const unexpectedFetch = () => { throw new Error("outside transport must not be called"); };
  assert.equal((await readNotificationSettings(db, env, binding)).providerConfigured, true);
  await deliverOperationsNotification(db, "booking", "VII-cloudflare", env, unexpectedFetch, binding);
  assert.deepEqual(messages.map(({ from, to }) => [from, to]), [["notices@example.com", "operations@example.com"]]);
  assert.equal((await db.prepare("SELECT status FROM vii_operations_email_attempts").first()).status, "accepted");
});
