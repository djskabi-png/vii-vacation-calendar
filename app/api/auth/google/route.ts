import { authAudience, createSignedValue, nonceCookieFor, safeReturnTo, secureCookie } from "../../../lib/google-auth";
import { googleIdTokenMode } from "../../../lib/google-id-token";

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  if (!clientId) return new Response("Google sign-in is not configured", { status: 503 });
  const url = new URL(request.url);
  const audience = authAudience(url.searchParams.get("returnTo"), url.searchParams.get("audience"));
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"), audience);
  const nonce = crypto.randomUUID();
  const idToken = googleIdTokenMode();
  const state = await createSignedValue({ nonce, returnTo, audience, exp: Math.floor(Date.now() / 1000) + 600,
    ...(idToken ? { flow: "id_token" } : {}) });
  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.search = new URLSearchParams({ client_id: clientId, redirect_uri: `${url.origin}/api/auth/google/callback`,
    scope: "openid email profile", state, prompt: "select_account",
    ...(idToken ? { response_type: "id_token", response_mode: "form_post", nonce } : { response_type: "code", include_granted_scopes: "true" }),
  }).toString();
  const sessionNonce = secureCookie(nonceCookieFor(audience), nonce, 600);
  // Only the short-lived nonce needs to accompany Google's cross-site POST.
  const cookie = idToken ? sessionNonce.replace("SameSite=Lax", "SameSite=None") : sessionNonce;
  return new Response(null, { status: 302, headers: { Location: authorize.toString(), "Set-Cookie": cookie, "Cache-Control": "no-store" } });
}
