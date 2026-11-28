import { readTextBody } from "../../shared/request-body.ts";

const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
const decoder = new TextDecoder();

export function googleIdTokenMode() {
  return process.env.VII_GOOGLE_AUTH_MODE === "oidc-id-token";
}

function base64Url(part: string): Uint8Array<ArrayBuffer> {
  if (!/^[a-zA-Z0-9_-]+$/.test(part)) throw new Error("invalid_google_id_token");
  return Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
}

type GoogleKey = JsonWebKey & { kid?: string };

export async function verifyGoogleIdToken(token: string, audience: string, nonce: string) {
  if (token.length > 8192) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const info = JSON.parse(decoder.decode(base64Url(header)));
    if (info?.alg !== "RS256" || typeof info.kid !== "string" || !info.kid || info.kid.length > 256 || info.crit !== undefined) return null;
    const claim = JSON.parse(decoder.decode(base64Url(payload)));
    const now = Math.floor(Date.now() / 1000);
    if (!claim || !GOOGLE_ISSUERS.has(claim.iss) || claim.aud !== audience || (claim.azp !== undefined && claim.azp !== audience)
      || claim.nonce !== nonce || !Number.isSafeInteger(claim.exp) || claim.exp <= now
      || !Number.isSafeInteger(claim.iat) || claim.iat > now + 30 || claim.iat < now - 660
      || (claim.nbf !== undefined && (!Number.isSafeInteger(claim.nbf) || claim.nbf > now + 30))
      || typeof claim.sub !== "string" || !claim.sub || claim.sub.length > 255
      || typeof claim.name !== "string" || !claim.name.trim() || claim.name.length > 255
      || typeof claim.email !== "string" || !claim.email.includes("@") || claim.email.length > 254 || claim.email_verified !== true) return null;

    const response = await fetch(GOOGLE_JWKS, { redirect: "manual", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const jwks = JSON.parse(await readTextBody(new Request(GOOGLE_JWKS, { method: "POST", body: response.body, duplex: "half" } as RequestInit), { maxBytes: 32_768 }));
    const jwk = Array.isArray(jwks.keys) ? jwks.keys.find((key: GoogleKey) =>
      key.kid === info.kid && key.kty === "RSA" && key.alg === "RS256" && key.use === "sig") : undefined;
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64Url(signature), new TextEncoder().encode(header + "." + payload));
    if (!valid) return null;
    const picture = typeof claim.picture === "string" && claim.picture.startsWith("https://") ? claim.picture : undefined;
    return { sub: claim.sub as string, name: claim.name as string, email: claim.email as string, picture };
  } catch { return null; }
}
