import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("a saved join with unconfirmed mail returns its reference without resending the receipt", async () => {
  const source = await read("app/api/leads/route.ts");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  let fallbackSends = 0;
  vm.runInNewContext(outputText, {
    exports, Request, Response, AbortSignal,
    process: { env: { VII_LEADS_SECRET: "temporary-test-only-credential-xxxxxxxx" } },
    console: { error() {} },
    require: () => ({ deliverJoinReceipt: async () => { fallbackSends += 1; } }),
    fetch: async () => Response.json({ success: true, reference: "VII-TESTONLY", emailDelivered: false, emailDeliveryStatus: "unconfirmed" }),
  });
  const response = await exports.POST(new Request("https://example.test/api/leads", {
    method: "POST",
    body: JSON.stringify({ purpose: "join", name: "Test User", organization: "Test Business", phone: "0500000000", email: "test@example.invalid", submissionId: "c107f061-0f7d-4ca4-8f1d-6cd94a7d66ca", privacyAccepted: true }),
  }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.success, true);
  assert.equal(result.reference, "VII-TESTONLY");
  assert.equal(result.emailDelivered, false);
  assert.equal(result.emailDeliveryStatus, "unconfirmed");
  assert.equal(fallbackSends, 0);
});

test("VII server forwards leads to the global system with a shared secret", async () => {
  const route = await read("app/api/leads/route.ts");

  assert.match(route, /https:\/\/app\.spaplus\.co\/api\/integrations\/vii-leads/);
  assert.match(route, /VII_LEADS_SECRET/);
  assert.match(route, /"X-VII-Leads-Secret": secret/);
  assert.match(route, /sourceSite: "vii\.co\.il"/);
  assert.match(route, /sourceHost: "vii\.spaplus\.co"/);
  assert.match(route, /sourceBrand: "VII"/);
  assert.match(route, /deliverJoinReceipt/);
  assert.match(route, /upstreamEmailDelivered \|\| localReceipt\?\.status === "sent"/);
});

test("every join form requires email and reports only confirmed delivery", async () => {
  const form = await read("app/components/lead-intake-form.tsx");
  const route = await read("app/api/leads/route.ts");

  assert.match(form, /required=\{isJoin\}/);
  assert.match(route, /const isJoinRequest = payload\.purpose === "join"/);
  assert.match(route, /isJoinRequest && !\/\^\[\^\\s@\]/);
  assert.match(form, /sourceChannel: isJoin \? "site_join" : "site_form"/);
  assert.match(form, /locale: document\.documentElement\.lang \|\| "he"/);
  assert.match(form, /setEmailDelivered\(result\.emailDelivered === true\)/);
  assert.match(form, /אישור קבלת הבקשה נשלח לכתובת הדוא״ל שמילאתם/);
});
