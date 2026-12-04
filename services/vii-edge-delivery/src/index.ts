import { warmHolidaySnapshots } from './holiday-warm.ts';
import { browserRscHashes, regionalWarmPaths, warmCoreDocuments } from './public-warm.ts';
import {publicDiscoveryCachePolicy} from '../../../shared/public-discovery-cache.ts';
import {globalPublicVariant,readGlobalPublicCache,writeGlobalPublicCache,type PublicCacheBucket} from './global-public-cache.ts';
import { qualityGateway, type QualityGatewayEnvironment } from './quality-gateway.ts';
import {readRetainedAsset,retainedAssetRequest} from './retained-assets.ts';
import { experienceGateway, type ExperienceGatewayEnvironment } from './experience-gateway.ts';
import { deliverPublicRubikFont } from './font-delivery.ts';
import { publicDocumentClock, publicDocumentExpiry } from '../../../shared/public-document-clock.ts';
import { publicBusinessContext } from '../../../shared/public-business-context.ts';
import { catalogPlaceWorld } from '../../../shared/catalog-place-fresh-read.ts';
import { PUBLIC_CATALOG_NAVIGATION_HEADER, PUBLIC_CATALOG_NAVIGATION_VERSION, isCatalogNavigationHintCandidate } from '../../../shared/public-catalog-navigation.ts';
import { readCatalogPlaceRevision } from "../../../shared/catalog-place-revision.ts";
import type { D1Database } from "../../../types/cloudflare-runtime";
type OriginFetch = (request: Request) => Promise<Response>;
export type DeliveryEnv=QualityGatewayEnvironment & ExperienceGatewayEnvironment & {
  ORIGIN?:string;EXPECTED_BUILD?:string;PUBLIC_CACHE?:PublicCacheBucket;CATALOG_REVISIONS?:string;
  VII_ORIGIN_MODE?:string;VII_PRIMARY_HOST_ENABLED?:string;OWNED_APP?:{fetch:(request:Request, sharedPersistentCacheChecked?:boolean)=>Promise<Response>};
  CATALOG_DB?: Pick<D1Database, "prepare">;
  COLOCATED_APP?: boolean;
};
type EdgeExecutionContext = { waitUntil(promise: Promise<unknown>): void };
const ORIGIN = "https://vii-vacation-calendar.adir-naor-7510.chatgpt.site";
const OWNED_ORIGIN = "https://vii.spaplus.co";
const PRIMARY_ORIGINS = new Set(["https://www.vii.co.il", "https://vii.co.il"]);
const EXPECTED_BUILD = "9d4fd2ff-5196-580f-e500-73dd839d4ba3";
const EDGE_CACHE_VERSION = "v23";
const refreshAfterHeader = "X-VII-Edge-Refresh-After";
const refreshes = new Set<string>();
const refreshAttempts = new Map<string, number>();
const allowedQuery = new Set(["accessible", "area", "date", "features", "flex", "from", "guests", "id", "location", "maxPrice", "minPrice", "months", "online", "package", "period", "pool", "release", "sort", "source", "spa", "till", "to", "type", "types", "whole", "_rsc"]);
const allowedUtm = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]);
const variantHeaders = ["Accept", "RSC", "Next-Router-State-Tree", "Next-Router-Prefetch", "Next-Router-Segment-Prefetch", "Next-Url", "X-Vinext-Interception-Context", "X-Vinext-Mounted-Slots", "X-Vinext-Rsc-Render-Mode"];
const maxBytes = 2 * 1024 * 1024;
const publicShellSessionCookies = new Set(["vii_customer_session", "vii_admin_session", "vii_session"]);
const infrastructureCookies = new Set(["__cf_bm", "cf_clearance", "__cflb", "_cfuvid"]);
// These client-only analytics identifiers never personalize the public shell.
// Keep them separate from infrastructure cookies: they must not be forwarded
// to the shared origin or make a Set-Cookie response eligible for caching.
function anonymousAnalyticsCookie(name: string) {
  return /^_ga(?:_[A-Za-z0-9]+)?$/.test(name) || name === "_gid"
    || /^_gat(?:_[A-Za-z0-9_-]+)?$/.test(name) || name === "_gcl_au";
}
function infrastructureSetCookieOnly(value: string | null) {
  if (!value) return true;
  const names = [...value.matchAll(/(?:^|,\s*)([^=;,\s]+)=/g)].map((match) => match[1]);
  return names.length > 0 && names.every((name) => infrastructureCookies.has(name));
}
async function boundedBody(stream: ReadableStream<Uint8Array> | null) {
  if (!stream) return null;
  const reader = stream.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > maxBytes) return null; chunks.push(part.value); } }
  finally { reader.releaseLock(); }
  const body = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; } return body;
}
async function boundedMatch(cache: Cache, key: Request) {
  let timer: number | undefined;
  try { return await Promise.race([cache.match(key).catch(() => undefined), new Promise<undefined>((resolve) => { timer = setTimeout(resolve, 100); })]); }
  finally { if (timer) clearTimeout(timer); }
}

function privateRequest(request: Request) {
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("Next-Action") || request.headers.has("X-Server-Action")) return true;
  const cookie = request.headers.get("Cookie");
  if (!cookie?.trim()) return false;
  return cookie.split(";").some(part => {
    if (!part.trim()) return false;
    const separator = part.indexOf("=");
    const name = part.slice(0, separator).trim();
    return separator < 1 || !infrastructureCookies.has(name) && !publicShellSessionCookies.has(name) && !anonymousAnalyticsCookie(name);
  });
}

function bypassOrigin(requestUrl: URL, configuredOrigin: string | undefined) {
  // On the attached public host, private/session/action requests must retain
  // the public origin. Rewriting them to the staging Site alias can break
  // host-bound server actions and CSRF/origin checks. The workers.dev probe
  // continues to use the configured staging origin.
  return requestUrl.hostname === "vii.spaplus.co" ? requestUrl.origin : configuredOrigin || ORIGIN;
}

function anonymousDocumentOrigin(requestUrl: URL, configuredOrigin: string | undefined) {
  // Only the original, build-checked Site may serve this anonymous projection.
  // Private requests/actions keep bypassOrigin's host-bound route. Avoid the
  // additional public-host proxy hop for cache-admitted HTML and Flight reads.
  return (configuredOrigin || ORIGIN) === ORIGIN ? ORIGIN : bypassOrigin(requestUrl, configuredOrigin);
}

function publicDocumentRedirect(response: Response, origin: URL, publicUrl: URL) {
  const location = response.headers.get('Location');
  if (response.status < 300 || response.status >= 400 || !location || origin.origin === publicUrl.origin) return response;
  let target: URL; try { target = new URL(location, origin); } catch { return response; }
  if (target.origin !== origin.origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Location', new URL(target.pathname + target.search + target.hash, publicUrl.origin).href);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Public HTML and public RSC contain no account state. Fetch their anonymous
// projection even for signed-in visitors; account data continues through the
// original uncached API/private/action requests. Never forward viewer identity
// into a response that can be admitted to the shared cache.
function anonymousPublicRequest(origin: URL, request: Request, catalogNavigationHint = false) {
  const headers = new Headers();
  for (const name of [...variantHeaders, "Accept-Language", "User-Agent", "If-None-Match", "If-Modified-Since"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const infrastructure = (request.headers.get("Cookie") || "").split(";").filter(part => {
    const separator = part.indexOf("=");
    return separator > 0 && infrastructureCookies.has(part.slice(0, separator).trim());
  }).map(part => part.trim()).join("; ");
  // Cloudflare cookies belong to the browser's host, not the Site alias.
  if (infrastructure && origin.origin === new URL(request.url).origin) headers.set("Cookie", infrastructure);
  if (catalogNavigationHint) headers.set(PUBLIC_CATALOG_NAVIGATION_HEADER, PUBLIC_CATALOG_NAVIGATION_VERSION);
  return new Request(origin, { method: "GET", headers, redirect: "manual", signal: request.signal });
}

function publicCatalogRead(request: Request, url = new URL(request.url)) {
  if (request.method !== "GET" || privateRequest(request) || url.pathname !== "/api/catalog") return false;
  const accept = request.headers.get("Accept") || "";
  if (!["", "*/*", "application/json"].includes(accept)) return false;
  const allowed = new Set(["id", "view", "world"]), seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || seen.has(key) || value.length > 24) return false;
    seen.add(key);
  }
  const world = url.searchParams.get("world");
  const view = url.searchParams.get("view");
  const id = url.searchParams.get("id");
  if (!world || !["vacations", "events", "rooms", "spa"].includes(world)) return false;
  if (view !== null && !["lookup", "search", "cards"].includes(view)) return false;
  if (id !== null && !/^[1-9]\d{0,8}$/.test(id)) return false;
  if ((view === "lookup" || view === "search") && id !== null) return false;
  if (view === "search" && world !== "vacations" && world !== "events") return false;
  if (view === "cards" && (world !== "spa" || id !== null)) return false;
  return true;
}

function eligible(request: Request, url: URL, now: Date) {
  if(publicCatalogRead(request,url))return true;
  if(!privateRequest(request)&&publicDiscoveryCachePolicy(request, now))return true;
  if (privateRequest(request) || url.pathname.startsWith("/api/") || /^\/(?:admin|account|favorites|booking|handoff|join)(?:\/|$)/.test(url.pathname)) return false;
  const rsc = url.pathname.endsWith(".rsc");
  const path = (rsc ? url.pathname.slice(0, -4) || "/" : url.pathname).replace(/^\/(?:en|ru|fr)(?=\/|$)/, "") || "/";
  if (!/^\/(?:$|last-minute(?:\/|$)|weekend(?:\/|$)|search(?:\/|$)|events(?:\/|$)|spas(?:\/|$)|hourly(?:\/|$)|vacations(?:\/|$)|villas(?:\/|$)|zimmers(?:\/|$)|suites(?:\/|$)|luxury-suites(?:\/|$)|suite-complexes(?:\/|$)|vacation-apartments(?:\/|$)|hospitality-complexes(?:\/|$)|business(?:\/|$)|discover\/place(?:\/|$)|holidays(?:\/|$)|providers(?:\/|$)|attractions(?:\/|$)|activities(?:\/|$)|trails(?:\/|$)|destinations(?:\/|$)|corporate(?:\/|$)|guides(?:\/|$)|questions(?:\/|$)|gift-card(?:\/|$)|contact(?:\/|$)|accessibility(?:\/|$)|legal(?:\/|$))/.test(path)) return false;
  if (rsc ? !(request.headers.get("Accept") || "").includes("text/x-component") : !(request.headers.get("Accept") || "").includes("text/html")) return false;
  const businessContext = publicBusinessContext(url);
  const seen = new Set(); for (const key of url.searchParams.keys()) { if (allowedUtm.has(key)) continue; if ((!allowedQuery.has(key) && !(businessContext && (key === 'roomID' || key === 'price'))) || seen.has(key)) return false; seen.add(key); }
  if (request.headers.get("RSC") || request.headers.get("Next-Router-State-Tree")) return rsc;
  return !rsc;
}

function safePublicRead(request: Request, url: URL, now: Date) {
  // These two extra search fields are passed through unchanged, even when
  // the main application's cache policy intentionally declines admission.
  if (["children", "rooms"].some(key => url.searchParams.getAll(key).length > 1)) return false;
  const eligibilityOnly = new URL(url);
  eligibilityOnly.searchParams.delete("children");
  eligibilityOnly.searchParams.delete("rooms");
  return eligible(request, eligibilityOnly, now);
}

function datedSpaPackageEntry(url: URL) {
  if (!/^(?:\/(?:en|ru|fr))?\/discover\/place\/spa-[1-9]\d{0,8}$/.test(url.pathname)) return false;
  const keys = [...url.searchParams.keys()];
  return keys.length === 2 && new Set(keys).size === 2
    && url.searchParams.getAll("date").length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") || "")
    && url.searchParams.getAll("package").length === 1 && /^[1-9]\d{0,9}$/.test(url.searchParams.get("package") || "");
}

function qualifyDatedSpaPackageEntry(response: Response, url: URL, expectedBuild: string) {
  if (!datedSpaPackageEntry(url) || response.status !== 200
    || response.headers.get("X-VII-App-Build") !== expectedBuild
    || !(response.headers.get("Content-Type") || "").includes("text/html")
    || response.headers.has("X-VII-Cache-Build")) return response;
  const control = (response.headers.get("Cache-Control") || "").trim().toLowerCase();
  if (control !== "no-store, must-revalidate") return response;
  const headers = new Headers(response.headers);
  const until = Date.now() + 5 * 60_000;
  headers.set("X-VII-Cache-Build", expectedBuild);
  headers.set("X-VII-Cache-Until", String(until));
  headers.set("Cache-Control", "public, max-age=60, s-maxage=300");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function publicReadAttemptResponse(response: Response, attempts: 1 | 2) {
  const headers = new Headers(response.headers);
  // This describes the origin fill. A later shared HIT retains this history,
  // while X-VII-Edge-Delivery distinguishes it from a new origin invocation.
  headers.set("X-VII-Edge-Origin-Attempts", String(attempts));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function staleRecoveryResponse(response: Response, attempts: 1 | 2, failure: "origin_5xx" | "origin_transport") {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.set("Warning", '110 - "Response is stale"');
  headers.set("X-VII-Edge-Delivery", "STALE");
  headers.set("X-VII-Edge-Cache-Backend", "global-r2-stale");
  headers.set("X-VII-Edge-Origin-Attempts", String(attempts));
  headers.set("X-VII-Edge-Recovery", `stale_if_${failure}`);
  headers.delete(refreshAfterHeader);
  return new Response(response.body, { status: 200, headers });
}

function temporaryFailureResponse(request: Request, attempts: 0 | 1 | 2,
  failure: "origin_5xx" | "origin_transport" | "edge_unexpected" | "owned_origin_unconfigured") {
  const url = new URL(request.url);
  const headers = new Headers({
    "Cache-Control": "private, no-store, must-revalidate",
    "Retry-After": "2",
    "X-Robots-Tag": "noindex, nofollow",
    "X-VII-Edge-Origin-Attempts": String(attempts),
    "X-VII-Edge-Recovery": failure,
  });
  const documentRequest = request.method === "GET"
    && !url.pathname.endsWith(".rsc")
    && !request.headers.has("RSC")
    && (request.headers.get("Accept") || "").includes("text/html");
  if (!documentRequest) {
    if (url.pathname.startsWith("/api/")) {
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({ error: "temporarily_unavailable", retryable: true }), { status: 503, headers });
    }
    headers.set("Content-Type", "text/plain; charset=utf-8");
    return new Response("Temporarily unavailable", { status: 503, headers });
  }
  headers.set("Content-Type", "text/html; charset=utf-8");
  const language = /^\/(en|ru|fr)(?:\/|$)/.exec(url.pathname)?.[1] || "he";
  const copy = {
    he: ["מחזירים את האתר לפעולה", "החיבור לא הושלם כרגע. אפשר לנסות שוב בלי לאבד את הכתובת שבחרתם.", "מתחברים מחדש", "לנסות שוב", "לדף הבית", "הכתובת והבחירות שלכם נשמרות"],
    en: ["Restoring the site", "The connection did not complete. Try again without losing the address you selected.", "Reconnecting", "Try again", "Homepage", "Your address and selections are preserved"],
    ru: ["Восстанавливаем сайт", "Подключение не завершилось. Повторите попытку без потери выбранного адреса.", "Подключаемся снова", "Попробовать снова", "Главная", "Адрес и выбранные параметры сохранены"],
    fr: ["Rétablissement du site", "La connexion n’a pas abouti. Réessayez sans perdre l’adresse sélectionnée.", "Reconnexion", "Réessayer", "Accueil", "Votre adresse et vos choix sont conservés"],
  }[language] || ["מחזירים את האתר לפעולה", "החיבור לא הושלם כרגע. אפשר לנסות שוב בלי לאבד את הכתובת שבחרתם.", "מתחברים מחדש", "לנסות שוב", "לדף הבית", "הכתובת והבחירות שלכם נשמרות"];
  const direction = language === "he" ? "rtl" : "ltr";
  const body = `<!doctype html><html lang="${language}" dir="${direction}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${copy[0]}</title><style>@font-face{font-family:Rubik;src:url('/fonts/rubik/rubik-hebrew-v31.woff2') format('woff2');font-display:swap}*{box-sizing:border-box}body{margin:0;color:#11363d;background:radial-gradient(circle at 50% 14%,rgba(255,202,79,.22),transparent 27%),radial-gradient(circle at 12% 72%,rgba(111,218,210,.25),transparent 32%),#f5faf9;font-family:Rubik,Arial,sans-serif}.page{min-height:100svh;display:grid;place-items:center;padding:clamp(20px,5vw,64px);text-align:center}.card{width:min(680px,100%);display:grid;justify-items:center;gap:18px;padding:clamp(26px,6vw,52px);border:1px solid rgba(9,111,119,.16);border-radius:32px;background:rgba(255,255,255,.94);box-shadow:0 26px 80px rgba(15,70,74,.13)}.brand{width:108px;height:82px;display:grid;place-items:center;border-radius:24px;background:#fff;box-shadow:0 12px 34px rgba(20,87,91,.1)}.brand img{width:82px;height:auto}.status{display:inline-flex;align-items:center;gap:9px;min-height:36px;padding:7px 14px;border-radius:999px;background:#e7f6f4;color:#087482;font-size:.84rem;font-weight:800}.status i{width:9px;height:9px;border-radius:50%;background:#0a8992;box-shadow:0 0 0 6px rgba(10,137,146,.1)}h1{margin:2px 0 0;font-size:clamp(1.65rem,5vw,2.55rem);line-height:1.14;letter-spacing:-.035em}p{max-width:510px;margin:0;color:#587178;font-size:clamp(.94rem,2.6vw,1.05rem);line-height:1.65}.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}.action{min-height:48px;display:inline-flex;align-items:center;justify-content:center;padding:0 22px;border:1px solid #0a7c86;border-radius:15px;font:inherit;font-weight:800;text-decoration:none;cursor:pointer}.primary{color:#fff;background:linear-gradient(135deg,#087b84,#238fc4)}.secondary{color:#0b6972;background:#fff}small{display:flex;align-items:center;gap:7px;color:#6c8186;font-weight:600}small i{width:7px;height:7px;border-radius:50%;background:#27a36d}@media(max-width:560px){.page{place-items:start center;padding:22px 14px}.card{border-radius:25px}.actions{width:100%}.action{flex:1 1 140px}}</style></head><body><main class="page"><section class="card" role="alert"><span class="brand"><img src="/vii-logo.png" width="82" height="63" alt="V For Vacation"></span><span class="status"><i></i>${copy[2]}</span><h1>${copy[0]}</h1><p>${copy[1]}</p><div class="actions"><button class="action primary" type="button" onclick="location.reload()">${copy[3]}</button><a class="action secondary" href="/">${copy[4]}</a></div><small><i></i>${copy[5]}</small></section></main></body></html>`;
  return new Response(body, { status: 503, headers });
}

async function fetchPublicRead(request: Request, origin: URL, fetchOrigin: OriginFetch, stale?: Response, retryAllowed = true) {
  const anonymous = anonymousPublicRequest(origin, request, isCatalogNavigationHintCandidate(request));
  let failed: Response | undefined;
  try {
    const response = await fetchOrigin(anonymous);
    if (response.status < 500) return publicReadAttemptResponse(response, 1);
    failed = response;
  } catch (error) {
    if (request.signal.aborted || error instanceof Error && error.name === "AbortError") throw error;
    if (stale) return staleRecoveryResponse(stale, 1, "origin_transport");
  }
  if (request.signal.aborted) throw request.signal.reason;
  if (!retryAllowed) return failed ?? temporaryFailureResponse(request, 1, "origin_transport");
  await failed?.body?.cancel().catch(() => undefined);
  if (failed && stale) return staleRecoveryResponse(stale, 1, "origin_5xx");
  const headers = new Headers(anonymous.headers);
  headers.set("Cache-Control", "no-cache");
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  // Exactly one changed, read-only retry. Private/API/action/POST traffic
  // never enters this helper, and a second failure is returned unchanged.
  try {
    // The Workers runtime supports no-cache for revalidation, but rejects reload.
    const retry = await fetchOrigin(new Request(anonymous, { headers, cache: "no-cache", redirect: "manual" }));
    if (retry.status < 500) return publicReadAttemptResponse(retry, 2);
    await retry.body?.cancel().catch(() => undefined);
    console.warn("VII public origin returned repeated 5xx", { build: EXPECTED_BUILD, pathname: new URL(request.url).pathname, status: retry.status, attempts: 2 });
    return temporaryFailureResponse(request, 2, "origin_5xx");
  } catch (error) {
    if (request.signal.aborted || error instanceof Error && error.name === "AbortError") throw error;
    console.error("VII public origin transport failure", { build: EXPECTED_BUILD, pathname: new URL(request.url).pathname, reason: error instanceof Error ? error.name : "unknown", attempts: 2 });
    return temporaryFailureResponse(request, 2, "origin_transport");
  }
}

function keyFor(request: Request, url: URL, build: string, now = new Date(), catalogRevision = "", owned = false) {
  // Next/Vinext appends a request-specific `_rsc` cache-busting token to
  // Flight navigations. It is not application state: the actual response
  // variants are already separated by the router/RSC headers below. Keeping
  // the token in this key made every tap a guaranteed cache MISS even when an
  // identical place payload had just been delivered from the same edge POP.
  // Forward the original token to the origin, but deliberately omit it from
  // the shared cache identity.
  const accept = request.headers.get("Accept") || "";
  const htmlTypes = new Set(["text/html", "application/xhtml+xml", "application/xml", "text/xml", "image/avif", "image/webp", "image/apng", "image/svg+xml", "application/signed-exchange", "*/*"]);
  const ordinaryHtml = !url.pathname.endsWith(".rsc") && !request.headers.has("RSC") && !request.headers.has("Next-Router-State-Tree")
    && accept.includes("text/html") && accept.split(",").every(part => htmlTypes.has(part.split(";")[0].trim().toLowerCase()));
  // Date and package are client display context on this public place page.
  // Reuse the canonical HTML document while the browser keeps the complete
  // URL; hydration reads that URL and selects/scrolls the requested package.
  // Flight requests retain their complete router identity below.
  const canonicalSpaPackageDocument = ordinaryHtml && datedSpaPackageEntry(url);
  const query = [...url.searchParams.entries()].filter(([key]) => !allowedUtm.has(key) && key !== "_rsc"
    && !(canonicalSpaPackageDocument && (key === "date" || key === "package"))).sort().map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  const clock = publicDocumentClock(url.pathname, now);
  const variants = encodeURIComponent(variantHeaders.map((name) => `${name}:${name === "Accept" && ordinaryHtml ? "text/html" : request.headers.get(name) || ""}`).join("|"));
  const cacheVersion = owned ? `${EDGE_CACHE_VERSION}-owned` : EDGE_CACHE_VERSION;
  return new Request(`${url.origin}/__vii-edge/${cacheVersion}/${encodeURIComponent(url.pathname)}?${query}${query ? "&" : ""}__build=${encodeURIComponent(build)}&__variants=${variants}${clock ? `&__clock=${encodeURIComponent(clock)}` : ""}${catalogRevision ? `&__catalog=${encodeURIComponent(catalogRevision)}` : ""}`);
}

const revisionRequests = new Map<string, Promise<string | null>>();
async function currentRevision(origin: string, world: "vacations" | "events", fetchOrigin: OriginFetch, owned: boolean) {
  const probe = new URL(`/api/catalog/revision?world=${world}`, origin).href;
  const readRevision = async () => {
    try {
      const response = await fetchOrigin(new Request(probe, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(1500) }));
      if (!response.ok) return null;
      const result = await response.json() as { revision?: string };
      return typeof result.revision === "string" && /^[A-Za-z0-9_:-]{1,230}$/.test(result.revision) ? result.revision : null;
    } catch { return null; }
  };
  // Service-binding I/O belongs to the incoming Worker invocation.
  if (owned) return readRevision();
  const existing = revisionRequests.get(probe);
  if (existing) return existing;
  const work = readRevision();
  revisionRequests.set(probe, work);
  try { return await work; }
  finally { if (revisionRequests.get(probe) === work) revisionRequests.delete(probe); }
}

// The owned edge can read the same committed D1 revision as the application
// without starting a second Worker invocation. A timeout bypasses shared cache.
async function readOwnedCatalogRevision(db: Pick<D1Database, "prepare">, world: "vacations" | "events") {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readCatalogPlaceRevision(db, world).then(value => value || "bundled"),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 1500); }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function deliveryTiming(headers: Headers, lookupMs: number, originMs?: number, revisionMs?: number) {
  headers.set("X-VII-Edge-Lookup-Ms", String(lookupMs));
  // Origin cache timings can be retained inside stored public HTML. These
  // distinct names always describe this delivery, never the original fill.
  headers.delete("X-VII-Edge-Origin-Ms");
  // Stored HTML may carry timing entries from the request that populated it.
  // Preserve application/server timings, but never expose stale Edge timings
  // as if they described this delivery.
  const existing = headers.get("Server-Timing");
  if (existing) {
    const entries: string[] = []; let start = 0; let quoted = false; let escaped = false;
    for (let index = 0; index < existing.length; index++) {
      const character = existing[index];
      if (escaped) { escaped = false; continue; }
      if (quoted && character === "\\") { escaped = true; continue; }
      if (character === '"') { quoted = !quoted; continue; }
      if (!quoted && character === ",") { entries.push(existing.slice(start, index).trim()); start = index + 1; }
    }
    entries.push(existing.slice(start).trim());
    const current = entries
      .filter((value) => !/^vii-edge-(?:lookup|origin|catalog-revision)\s*(?:;|$)/i.test(value));
    if (current.length) headers.set("Server-Timing", current.join(", "));
    else headers.delete("Server-Timing");
  }
  const timings = [`vii-edge-lookup;dur=${lookupMs}`];
  if (originMs != null) {
    headers.set("X-VII-Edge-Origin-Ms", String(originMs));
    timings.push(`vii-edge-origin;dur=${originMs}`);
  }
  if (revisionMs !== undefined) timings.push(`vii-edge-catalog-revision;dur=${revisionMs}`);
  headers.append("Server-Timing", timings.join(", "));
}

function publicSecurityHeaders(response: Response, request: Request) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), payment=(), usb=()");
  if (new URL(request.url).protocol === "https:")
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function serve(request: Request, env: DeliveryEnv, ctx: EdgeExecutionContext, refresh = false, warming = false): Promise<Response> {
  const url = new URL(request.url);
  const owned = env.VII_ORIGIN_MODE === "owned";
  const ownedApp = env.OWNED_APP;
  const acceptedOwnedOrigin = url.origin === OWNED_ORIGIN
    || (env.VII_PRIMARY_HOST_ENABLED === "1" && PRIMARY_ORIGINS.has(url.origin));
  if (owned && !acceptedOwnedOrigin) {
    return new Response(null, { status: 421, headers: { "Cache-Control": "no-store" } });
  }
  if (owned && (!ownedApp || !env.EXPECTED_BUILD || env.EXPECTED_BUILD.startsWith("pending-"))) {
    return temporaryFailureResponse(request, 0, "owned_origin_unconfigured");
  }
  const fetchOrigin: OriginFetch = owned && ownedApp
    ? upstream => ownedApp.fetch(upstream)
    : upstream => fetch(upstream);
  // A service binding selects the application. Keeping the requested origin
  // preserves host-bound cookies, callbacks, canonicals and redirect targets.
  const privateOrigin = owned ? url.origin : bypassOrigin(url, env.ORIGIN);
  if (env.QUALITY_CONTROL_ENABLED === "true") {
    const experience = await experienceGateway(request, env);
    if (experience) return experience;
    const quality = await qualityGateway(request, env);
    if (quality) return quality;
  }
  const catalogNavigationHint = isCatalogNavigationHintCandidate(request);
  const clockNow = new Date(Date.now());
  const discovery=publicDiscoveryCachePolicy(request, clockNow);
  const catalog=publicCatalogRead(request,url);
  const isEligible = eligible(request, url, clockNow);
  const spaHomeFlight = owned && env.COLOCATED_APP && env.PUBLIC_CACHE && isEligible && url.searchParams.size === 1
    && ((url.pathname === "/spas.rsc" && request.headers.get("X-Vinext-Interception-Context") === "/")
      || (url.pathname === "/.rsc" && request.headers.get("X-Vinext-Interception-Context") === "/spas"))
    && globalPublicVariant(request, env.EXPECTED_BUILD || EXPECTED_BUILD, clockNow);
  if (owned && env.COLOCATED_APP && !spaHomeFlight && url.pathname.endsWith(".rsc") && safePublicRead(request, url, clockNow)) {
    // The application already owns the Flight cache, including the current
    // catalog revision. On this worker a second edge lookup only adds a
    // serial storage read ahead of the same application.
    const originStarted = performance.now();
    const response = await fetchPublicRead(request, url, fetchOrigin);
    const headers = new Headers(response.headers);
    deliveryTiming(headers, 0, Math.round(performance.now() - originStarted));
    headers.set("X-VII-Edge-Delivery", "APP-FLIGHT");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const revisionWorld = isEligible && env.CATALOG_REVISIONS === "1" ? catalogPlaceWorld(url) : null;
  const revisionStarted = performance.now();
  const catalogRevision = revisionWorld
    ? owned && env.CATALOG_DB
      ? await readOwnedCatalogRevision(env.CATALOG_DB, revisionWorld)
      : await currentRevision(privateOrigin, revisionWorld, fetchOrigin, owned)
    : null;
  const revisionMs = Math.round(performance.now() - revisionStarted);
  if (!isEligible || (revisionWorld && !catalogRevision)) {
    const originStarted = performance.now();
    if (safePublicRead(request, url, clockNow)) {
      const response = await fetchPublicRead(request, new URL(url.pathname + url.search, privateOrigin), fetchOrigin);
      const headers = new Headers(response.headers);
      deliveryTiming(headers, 0, Math.round(performance.now() - originStarted), revisionWorld ? revisionMs : undefined);
      if (revisionWorld) headers.set("Cache-Control", "no-store");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    const upstreamHeaders = new Headers(request.headers);
    upstreamHeaders.delete(PUBLIC_CATALOG_NAVIGATION_HEADER);
    const upstreamUrl = new URL(url.pathname + url.search, privateOrigin);
    const originalUpstream = new Request(upstreamUrl, request);
    const upstream = originalUpstream.method === "GET" || originalUpstream.method === "HEAD"
      ? new Request(upstreamUrl, { method: originalUpstream.method, headers: upstreamHeaders, redirect: "manual", signal: originalUpstream.signal })
      : new Request(upstreamUrl, { method: originalUpstream.method, headers: upstreamHeaders, body: originalUpstream.body, redirect: "manual", signal: originalUpstream.signal, duplex: "half" } as RequestInit);
    const response=deliverPublicRubikFont(request, await fetchOrigin(new Request(upstream, { redirect: "manual" })));
    if((response.status===404||response.status===410)&&retainedAssetRequest(request)){
      const retained=await readRetainedAsset(request,env.PUBLIC_CACHE);
      if(retained){void response.body?.cancel().catch(()=>undefined);return retained;}
    }
    if (request.method === "GET" && url.pathname === "/api/vii/stay-calendar") {
      const headers = new Headers(response.headers);
      deliveryTiming(headers, 0, Math.round(performance.now() - originStarted));
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    return response;
  }
  const cache = (globalThis.caches as unknown as { default?: Cache } | undefined)?.default;
  const expectedBuild = env.EXPECTED_BUILD || EXPECTED_BUILD;
  const key = keyFor(request, url, expectedBuild, clockNow, catalogRevision || "", owned);
  const lookupStarted = performance.now();
  let hit = cache && !refresh ? await boundedMatch(cache, key) : undefined;
  if(hit&&(!Number.isFinite(Number(hit.headers.get('X-VII-Cache-Until')))||Number(hit.headers.get('X-VII-Cache-Until'))<=Date.now()))hit=undefined;
  let hitLayer='available';
  const globalVariant=catalog||globalPublicVariant(request,expectedBuild,clockNow);
  let staleGlobal:Response|undefined;
  if(!hit&&!refresh&&globalVariant){
    const global=await readGlobalPublicCache(env.PUBLIC_CACHE,key,expectedBuild,{allowStale:true});
    if(global?.headers.get('X-VII-Global-Cache-State')==='stale')staleGlobal=global;
    else if(global){hit=global;hitLayer='global-r2';if(cache)ctx.waitUntil(cache.put(key,hit.clone()).catch(()=>undefined));}
  }
  const hitExpiry = Number(hit?.headers.get("X-VII-Cache-Until"));
  if (hit && Number.isFinite(hitExpiry) && hitExpiry > Date.now()) {
    const refreshAfter = Number(hit.headers.get(refreshAfterHeader));
    if (!warming && refreshAfter > 0 && Date.now() >= refreshAfter && (refreshAttempts.get(key.url) || 0) <= Date.now() && refreshes.size < 2 && !refreshes.has(key.url)) {
      refreshes.add(key.url);
      refreshAttempts.delete(key.url);
      refreshAttempts.set(key.url, Date.now() + 30_000);
      if (refreshAttempts.size > 128) refreshAttempts.delete(refreshAttempts.keys().next().value!);
      // This calls the SAME anonymous fetch, admission and bounded storage path
      // as a MISS. Only the local lookup is skipped; no request header can
      // activate the internal flag. The current HIT is returned immediately.
      const backgroundRequest = new Request(request, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]) });
      ctx.waitUntil(Promise.resolve().then(() => serve(backgroundRequest, env, ctx, true))
        .then(async response => { await boundedBody(response.body); })
        .catch(() => undefined).finally(() => refreshes.delete(key.url)));
    }
    const remaining = Math.floor((hitExpiry - Date.now()) / 1000);
    const headers = new Headers(hit.headers);
    deliveryTiming(headers, Math.round(performance.now() - lookupStarted), undefined, revisionWorld ? revisionMs : undefined);
    headers.delete(refreshAfterHeader);
    headers.set("Cache-Control", revisionWorld ? "no-cache, must-revalidate" : `public, max-age=${discovery?0:Math.min(60, remaining)}`);
    headers.set("X-VII-Edge-Delivery", "HIT"); headers.set("X-VII-Edge-Cache-Backend", hitLayer);
    return new Response(hit.body, { status: hit.status, headers });
  }
  const ordinaryDocument = !url.pathname.endsWith(".rsc") && !request.headers.has("RSC") && !request.headers.has("Next-Router-State-Tree")
    && (request.headers.get("Accept") || "").includes("text/html");
  const canonicalSpaPackageDocument = ordinaryDocument && datedSpaPackageEntry(url);
  const documentOrigin = owned ? privateOrigin : anonymousDocumentOrigin(url, env.ORIGIN);
  const origin = new URL(url.pathname + (canonicalSpaPackageDocument ? "" : url.search), documentOrigin);
  const lookupMs = Math.round(performance.now() - lookupStarted);
  const originStarted = performance.now();
  // Once the edge has tried the full canonical document in R2, the co-located
  // app still checks its memory and Cache API but need not wait on R2 again.
  // The special SPA package rewrite asks the app for a different document.
  const colocatedDocument = env.COLOCATED_APP && ordinaryDocument && !canonicalSpaPackageDocument;
  const regionalSearchFlight = url.pathname.endsWith(".rsc") && !catalogNavigationHint
    && regionalWarmPaths.includes(url.pathname.slice(0, -4).replace(/^\/(?:en|ru|fr)(?=\/)/, ""));
  const mainSearchDocument = ordinaryDocument && /^\/(?:en\/|ru\/|fr\/)?search\/?$/.test(url.pathname);
  const sharedPersistentCacheChecked = Boolean(ownedApp && owned && env.PUBLIC_CACHE && globalVariant
    && !refresh && (colocatedDocument || mainSearchDocument || regionalSearchFlight || spaHomeFlight));
  const readOrigin: OriginFetch = sharedPersistentCacheChecked && ownedApp
    ? upstream => ownedApp.fetch(upstream, true) : fetchOrigin;
  let response = publicDocumentRedirect(await fetchPublicRead(request, origin, readOrigin, staleGlobal, !warming), origin, url);
  response = qualifyDatedSpaPackageEntry(response, url, expectedBuild);
  let originExpiry = Number(response.headers.get("X-VII-Cache-Until"));
  // The origin computes its discovery lease after the service hop. Admit a
  // verified lease issued during this request, capped at the edge's earlier
  // boundary so network transit cannot force verified offers off the cache.
  if (discovery && response.headers.get("X-VII-Discovery-Verified") === "1"
    && originExpiry > discovery.expiresAt && originExpiry <= Date.now() + discovery.ttlSeconds * 1000 + 1000) {
    const headers = new Headers(response.headers);
    originExpiry = discovery.expiresAt;
    headers.set("X-VII-Cache-Until", String(originExpiry));
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  if (Number.isFinite(originExpiry) && originExpiry > 0 && publicDocumentClock(url.pathname)) {
    const capped = publicDocumentExpiry(url.pathname, originExpiry, clockNow);
    const headers = new Headers(response.headers);
    headers.set("X-VII-Cache-Until", String(capped));
    const remaining = Math.max(0, Math.floor((capped - Date.now()) / 1000));
    // Do not relax private directives while bounding a public lifetime.
    if (!/(?:private|no-store|no-cache)/i.test(headers.get("Cache-Control") || ""))
      headers.set("Cache-Control", `public, max-age=${Math.min(60, remaining)}, s-maxage=${remaining}`);
    response = new Response(response.body, {status: response.status, statusText: response.statusText, headers});
  }
  const originMs = Math.round(performance.now() - originStarted);
  const contentType = response.headers.get("Content-Type") || "";
  const expectedType = discovery||catalog?'application/json':url.pathname.endsWith(".rsc") ? "text/x-component" : "text/html";
  const control = (response.headers.get("Cache-Control") || "").toLowerCase();
  const vary = (response.headers.get("Vary") || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  const allowedVary = new Set(["accept", "rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url", "x-vinext-interception-context", "x-vinext-mounted-slots", "x-vinext-rsc-render-mode", "accept-encoding"]);
  const until = Number(response.headers.get("X-VII-Cache-Until"));
  const remaining = until - Date.now();
  const declaredSize = Number(response.headers.get("Content-Length"));
  const hasUnknownSetCookie = response.headers.has("Set-Cookie") && !infrastructureSetCookieOnly(response.headers.get("Set-Cookie"));
  if (revisionWorld && response.headers.get("X-VII-Catalog-Revision") !== catalogRevision) {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-VII-Edge-Cache-Skip", "catalog_revision_mismatch");
    deliveryTiming(headers, lookupMs, originMs, revisionMs);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const reason = response.status !== 200 ? "status" : !contentType.includes(expectedType) ? "content_type" : response.headers.get("X-VII-Cache-Build") !== expectedBuild ? "build_mismatch" : hasUnknownSetCookie ? "set_cookie" : /(?:^|,)\s*(?:private|no-store|no-cache)(?:\s*(?:,|=|$))/i.test(control) ? "private_or_no_store" : vary.some((name) => !allowedVary.has(name)) ? "vary" : (Number.isFinite(declaredSize) && declaredSize > maxBytes) ? "oversize" : !Number.isFinite(until) || remaining <= 0 ? "missing_expiry" : discovery&&(response.headers.get('X-VII-Discovery-Verified')!=='1'||until>discovery.expiresAt+1000)?'discovery_authority':null;
  if (catalogNavigationHint) {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-VII-Edge-Cache-Skip", "client_catalog_navigation");
    deliveryTiming(headers, lookupMs, originMs, revisionWorld ? revisionMs : undefined);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  if (reason) { const headers = new Headers(response.headers); deliveryTiming(headers, lookupMs, originMs, revisionWorld ? revisionMs : undefined); headers.set("X-VII-Edge-Cache-Skip", reason); return new Response(response.body, { status: response.status, headers }); }
  const headers = new Headers(response.headers); headers.delete("Set-Cookie"); headers.set("Cache-Control", revisionWorld ? "no-cache, must-revalidate" : `public, max-age=${Math.min(60, Math.floor(remaining / 1000))}`); headers.set("X-VII-Edge-Delivery", "MISS"); headers.set("X-VII-Edge-Cache-Backend", cache ? "available" : "unavailable");
  const storedHeaders = new Headers(headers);
  // The browser-facing response remains capped at 60s, while the internal
  // Cache API entry may live for the origin-approved hard expiry.
  storedHeaders.set("Cache-Control", `public, max-age=${Math.max(0, Math.floor(remaining / 1000))}`);
  storedHeaders.set(refreshAfterHeader, String(Date.now() + Math.floor(remaining / 3)));
  const stored = new Response(response.body, { status: response.status, headers: storedHeaders });
  if (cache || globalVariant&&env.PUBLIC_CACHE) ctx.waitUntil(boundedBody(stored.clone().body).then(async body=>{
    if(!body)return;
    await Promise.allSettled([
      ...(cache?[cache.put(key,new Response(body,{status:stored.status,headers:storedHeaders}))]:[]),
      ...(globalVariant?[writeGlobalPublicCache(env.PUBLIC_CACHE,key,expectedBuild,body,storedHeaders)]:[]),
    ]);
  }).catch(()=>undefined));
  const clientHeaders = new Headers(response.headers); clientHeaders.delete(refreshAfterHeader); clientHeaders.set("X-VII-Edge-Delivery", "MISS");
  deliveryTiming(clientHeaders, lookupMs, originMs, revisionWorld ? revisionMs : undefined);
  return new Response(stored.body, { status: stored.status, headers: clientHeaders });
}
const colocatedWarmRoutes = ["/", "/search", "/events", "/spas", "/hourly",
  { path: `/spas.rsc?_rsc=${browserRscHashes["/"]}`, headers: { Accept: "text/x-component", RSC: "1", "X-Vinext-Interception-Context": "/" } },
  { path: `/.rsc?_rsc=${browserRscHashes["/spas"]}`, headers: { Accept: "text/x-component", RSC: "1", "X-Vinext-Interception-Context": "/spas" } },
];

export function warmColocatedPublicDocuments(env: DeliveryEnv, ctx: EdgeExecutionContext, scheduledTime: number) {
  // This bounded optional pass uses the actual public cache key and hard expiry.
  // Keep date searches, places, private traffic and supplier sync out of the pass.
  return warmCoreDocuments((request, ownedContext) => serve(request, env, ownedContext, false, true),
    ctx, scheduledTime, colocatedWarmRoutes, 1);
}

type EdgeScheduledController = { scheduledTime: number; cron: string; noRetry?: () => void };
export default { fetch: async (request: Request, env: DeliveryEnv, ctx: EdgeExecutionContext) => {
  try {
    return publicSecurityHeaders(await serve(request, env, ctx), request);
  } catch (error) {
    if (request.signal.aborted || error instanceof Error && error.name === "AbortError") throw error;
    const reason = error instanceof Error && /different request|will never generate a response/.test(error.message)
      ? "request_scoped_io" : error instanceof Error ? error.name : "unknown";
    const frame = error instanceof Error ? /^\s*at ([\w$.]+) \(/m.exec(error.stack || "")?.[1] : undefined;
    console.error("VII edge request contained", { build: env.EXPECTED_BUILD || EXPECTED_BUILD, method: request.method, pathname: new URL(request.url).pathname, reason, frame });
    return publicSecurityHeaders(temporaryFailureResponse(request, 1, "edge_unexpected"), request);
  }
}, async scheduled(_controller: EdgeScheduledController, env: DeliveryEnv, ctx: EdgeExecutionContext) {
  const expectedBuild = env.EXPECTED_BUILD || EXPECTED_BUILD;
  if (expectedBuild.startsWith("pending-")) return;
  const owned = env.VII_ORIGIN_MODE === "owned";
  const ownedApp = env.OWNED_APP;
  if (owned && (!ownedApp || !env.EXPECTED_BUILD)) return;
  const core = warmCoreDocuments((request, ownedContext) => serve(request, env, ownedContext), ctx, _controller.scheduledTime)
    .then(report => console.log('VII core document warming', { build: expectedBuild, cron: _controller.cron, ...report }))
    .catch(error => { console.warn('VII core document warming unavailable', { build: expectedBuild, reason: error instanceof Error ? error.name : 'unknown' }); });
  const minute = new Date(_controller.scheduledTime).getUTCMinutes();
  const holiday = minute % 10 === 0
    ? warmHolidaySnapshots(owned && ownedApp
      ? { origin: OWNED_ORIGIN, build: expectedBuild, ownedFetch: request => ownedApp.fetch(request) }
      : { origin: env.ORIGIN || ORIGIN, build: expectedBuild })
      .then(report => console.log('VII discovery snapshot warming', { build: expectedBuild, cron: _controller.cron, ...report }))
      .catch(error => { console.warn('VII discovery snapshot warming unavailable', { build: expectedBuild, reason: error instanceof Error && /^(?:holiday_warm_[a-z_]+|request_body_timeout|request_cancelled|body_too_large|invalid_json)$/.test(error.message) ? error.message : error instanceof Error ? error.name : 'unknown' }); })
    : Promise.resolve();
  ctx.waitUntil(core); ctx.waitUntil(holiday);
  await Promise.all([core, holiday]);
} };
