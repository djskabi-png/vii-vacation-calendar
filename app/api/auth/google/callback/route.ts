import { ADMIN_OAUTH_NONCE_COOKIE, CUSTOMER_OAUTH_NONCE_COOKIE, LEGACY_SESSION_COOKIE, clearCookie, cookieValue, createSignedValue, nonceCookieFor, readSignedValue, safeReturnTo, secureCookie, sessionCookieFor, type AuthAudience, type AuthenticatedAccount } from "../../../../lib/google-auth";
import { googleIdTokenMode, verifyGoogleIdToken } from "../../../../lib/google-id-token";
import { readTextBody } from "../../../../../shared/request-body";

type State = { nonce: string; returnTo: string; audience: AuthAudience; exp: number; flow?: "id_token" };
type GoogleProfile = { sub?: string; name?: string; email?: string; email_verified?: boolean; picture?: string };
function failureAudience(request: Request, state: State | null): AuthAudience {
  if (state?.audience === "admin") return "admin";
  if (cookieValue(request, ADMIN_OAUTH_NONCE_COOKIE) && !cookieValue(request, CUSTOMER_OAUTH_NONCE_COOKIE)) return "admin";
  return "customer";
}
function failed(request: Request, origin: string, reason: string, state: State | null = null) {
  const audience = failureAudience(request, state);
  const location = audience === "admin" ? `${origin}/admin/login?authError=${encodeURIComponent(reason)}` : `${origin}/account?authError=${encodeURIComponent(reason)}`;
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  headers.append("Set-Cookie", clearCookie(nonceCookieFor(audience)));
  return new Response(null, { status: request.method === "POST" ? 303 : 302, headers });
}

function validState(request: Request, state: State | null): state is State {
  if (!state || (state.audience !== "admin" && state.audience !== "customer") || state.exp <= Math.floor(Date.now() / 1000)) return false;
  const nonce = cookieValue(request, nonceCookieFor(state.audience));
  return !!nonce && state.nonce === nonce;
}

async function signedIn(state: State, profile: { sub: string; name: string; email: string; picture?: string }, status: 302 | 303) {
  const audience = state.audience;
  const lifetime = 604800;
  const account: AuthenticatedAccount & { exp: number } = { ...profile, provider: "google", exp: Math.floor(Date.now() / 1000) + lifetime };
  const headers = new Headers({ Location: safeReturnTo(state.returnTo, audience), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  headers.append("Set-Cookie", secureCookie(sessionCookieFor(audience), await createSignedValue(account), lifetime));
  headers.append("Set-Cookie", clearCookie(nonceCookieFor(audience)));
  headers.append("Set-Cookie", clearCookie(LEGACY_SESSION_COOKIE));
  return new Response(null, { status, headers });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = await readSignedValue<State>(url.searchParams.get("state") || undefined);
  if (url.searchParams.get("error")) return failed(request, url.origin, "cancelled", state);
  if (!validState(request, state) || state.flow) return failed(request, url.origin, "invalid_state", state);
  const code = url.searchParams.get("code");
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!code || !clientId || !clientSecret) return failed(request, url.origin, "not_configured", state);
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: `${url.origin}/api/auth/google/callback`, grant_type: "authorization_code" }), signal: AbortSignal.timeout(12_000) });
    const token = await tokenResponse.json() as { access_token?: string };
    if (!tokenResponse.ok || !token.access_token) return failed(request, url.origin, "token_exchange_failed", state);
    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
    const profile = await profileResponse.json() as GoogleProfile;
    if (!profileResponse.ok || !profile.sub || !profile.name || !profile.email || profile.email_verified !== true) return failed(request, url.origin, "profile_unavailable", state);
    return await signedIn(state, { sub: profile.sub, name: profile.name, email: profile.email, picture: profile.picture }, 302);
  } catch { return failed(request, url.origin, "provider_unavailable", state); }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  if (!googleIdTokenMode() || !clientId) return failed(request, url.origin, "not_configured");
  if ((origin && origin !== "null" && origin !== "https://accounts.google.com") ||
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return new Response(null, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  let params: URLSearchParams;
  try { params = new URLSearchParams(await readTextBody(request, { maxBytes: 12_288 })); }
  catch { return new Response(null, { status: 400, headers: { "Cache-Control": "no-store" } }); }
  const stateParam = params.get("state");
  if (!stateParam || stateParam.length > 2048 || params.getAll("state").length !== 1) return failed(request, url.origin, "invalid_state");
  const state = await readSignedValue<State>(stateParam).catch(() => null);
  if (!validState(request, state) || state.flow !== "id_token") return failed(request, url.origin, "invalid_state", state);
  if (params.has("error")) return failed(request, url.origin, "cancelled", state);
  const idToken = params.get("id_token");
  if (!idToken || params.getAll("id_token").length !== 1 || params.has("code") || params.has("access_token")) {
    return failed(request, url.origin, "profile_unavailable", state);
  }
  const profile = await verifyGoogleIdToken(idToken, clientId, state.nonce);
  if (!profile) return failed(request, url.origin, "profile_unavailable", state);
  return signedIn(state, profile, 303);
}
