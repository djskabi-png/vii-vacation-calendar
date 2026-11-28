import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

const dependencies = createRequire(createRequire(import.meta.url).resolve("wrangler"));
const { Miniflare } = dependencies("miniflare");
const { buildSync } = dependencies("esbuild");
const host = "https://vii.spaplus.co";
const client = "synthetic-oauth-client";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

test("Cloudflare authenticates a Google-signed form POST using only the public client ID", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), alg: "RS256", use: "sig", kid: "fixture" };
  const worker = buildSync({
    stdin: { resolveDir: process.cwd(), sourcefile: "google-id-token-fixture.ts", contents: `
      import { GET as start } from './app/api/auth/google/route.ts';
      import { POST as callback } from './app/api/auth/google/callback/route.ts';
      import { GET as session } from './app/api/auth/session/route.ts';
      globalThis.fetch = async url => {
        if (url !== 'https://www.googleapis.com/oauth2/v3/certs') throw new Error('Unexpected token exchange');
        return Response.json({keys:[${JSON.stringify(jwk)}]});
      };
      export default {fetch(request) {
        switch (new URL(request.url).pathname) {
          case '/api/auth/google': return start(request);
          case '/api/auth/google/callback': return callback(request);
          case '/api/auth/session': return session(request);
          default: return new Response(null, {status:404});
        }
      }};
    ` },
    bundle: true, format: "esm", target: "es2022", write: false, external: ["cloudflare:*", "node:*"],
  }).outputFiles[0].text;
  const runtime = new Miniflare({
    modules: [{ type: "ESModule", path: "google-id-token-fixture.mjs", contents: worker }],
    compatibilityDate: "2026-05-15", compatibilityFlags: ["nodejs_compat"],
    bindings: { VII_GOOGLE_AUTH_MODE: "oidc-id-token", GOOGLE_OAUTH_CLIENT_ID: client, VII_AUTH_SECRET: "local-google-oidc-test-signing-key-42" },
  });
  try {
    const started = await runtime.dispatchFetch(host + "/api/auth/google?returnTo=/account", { redirect: "manual" });
    assert.equal(started.status, 302);
    const redirect = new URL(started.headers.get("Location"));
    assert.equal(redirect.searchParams.get("response_type"), "id_token");
    assert.equal(redirect.searchParams.get("response_mode"), "form_post");
    assert.equal(redirect.searchParams.get("redirect_uri"), host + "/api/auth/google/callback");
    const nonceHeader = started.headers.getSetCookie()[0];
    assert.match(nonceHeader, /HttpOnly; Secure; SameSite=None/);
    const cookie = nonceHeader.split(";")[0];
    const state = redirect.searchParams.get("state");
    const now = Math.floor(Date.now() / 1000);
    const payload = { iss: "https://accounts.google.com", aud: client, sub: "fixture-google-id", name: "Fixture User",
      email: "fixture@example.test", email_verified: true, nonce: redirect.searchParams.get("nonce"), iat: now, exp: now + 600 };
    const token = (claims, header = { alg: "RS256", kid: "fixture" }) => {
      const value = encode(header) + "." + encode(claims);
      return value + "." + sign("RSA-SHA256", Buffer.from(value), privateKey).toString("base64url");
    };
    const callback = (idToken, cookieHeader = cookie, site = "https://accounts.google.com") =>
      runtime.dispatchFetch(host + "/api/auth/google/callback", {
        method: "POST", redirect: "manual", headers: { Cookie: cookieHeader, Origin: site },
        body: new URLSearchParams({ state, id_token: idToken }),
      });
    for (const invalid of [
      token({ ...payload, aud: "another-client" }),
      token({ ...payload, iss: "https://not-google.example" }),
      token({ ...payload, nonce: "different" }),
      token({ ...payload, exp: now - 1 }),
      token({ ...payload, email_verified: false }),
      token(payload, { alg: "HS256", kid: "fixture" }),
      token(payload, { alg: "RS256", kid: "unknown" }),
      token(payload).replace(/[^.]+$/, "badSignature"),
    ]) {
      const rejected = await callback(invalid);
      assert.match(rejected.headers.get("Location"), /profile_unavailable$/);
      assert.ok(rejected.headers.getSetCookie().every(value => !value.startsWith("vii_customer_session=")));
    }
    assert.match((await callback(token(payload), "")).headers.get("Location"), /invalid_state$/);
    assert.equal((await callback(token(payload), cookie, "https://not-google.example")).status, 400);
    const verified = await callback(token(payload));
    assert.equal(verified.status, 303);
    assert.equal(verified.headers.get("Location"), "/account");
    const sessionCookie = verified.headers.getSetCookie().find(value => value.startsWith("vii_customer_session="));
    assert.match(sessionCookie, /HttpOnly; Secure; SameSite=Lax/);
    assert.ok(verified.headers.getSetCookie().some(value => value.startsWith("vii_customer_oauth_nonce=;")));
    const result = await runtime.dispatchFetch(host + "/api/auth/session", { headers: { Cookie: sessionCookie.split(";")[0] } });
    assert.equal((await result.json()).account.email, payload.email);
  } finally { await runtime.dispose(); }
});
