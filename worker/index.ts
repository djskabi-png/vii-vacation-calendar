import type { DeliveryEnv } from "../services/vii-edge-delivery/src/index.ts";
import { withServerRequestReads } from "../app/lib/server-request-reads.ts";
import { publicCatalogRequestRevision } from "../app/lib/public-catalog-request-revision.ts";
import { PUBLIC_CATALOG_NAVIGATION_HEADER, isCatalogNavigationHintCandidate } from '../shared/public-catalog-navigation.ts';
import { catalogPlaceWorld } from '../shared/catalog-place-fresh-read.ts';
import type { PublicLocale } from "./localized-html.ts";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import { mayHaveLegacyRedirect, shouldCheckRedirect } from "../app/lib/redirect-path-policy.ts";
import { publicCachePolicy, readPublicCache, refreshPublicCacheAhead, storePublicCache } from "./public-response-cache.ts";
import { rewriteCanonicalStream } from "./stream-canonical.ts";
import { rewriteOriginStream } from "./stream-origin.ts";
import { editorialWorldLinks } from "../app/data/editorial-world-links";
import { cloudflareDatabaseForEnv } from "../app/lib/runtime-database.ts";
import { readPublishedQuickChoices } from "../app/lib/quick-choices-store.ts";
import { hasQuickChoicesDocumentSeed, QUICK_CHOICES_DOCUMENT_SEED } from "../app/lib/header-search-visibility.ts";
import { deploymentMediaAliases } from "../app/lib/deployment-media-aliases.generated.ts";
import { optimizedMediaSource } from "./optimized-media-source.ts";
import { transformResponsiveImage, type NativeImageBinding } from "./responsive-image-transform.ts";
import { EXACT_VACATION_DISCOVERY_HEADER } from "../app/lib/exact-vacation-discovery.ts";
import { EVENT_SEARCH_REQUEST_HEADER } from "../app/lib/event-search-request.ts";

declare const __VII_CACHE_BUILD_ID__: string;
const publicCacheBuild = typeof __VII_CACHE_BUILD_ID__ === "string" ? __VII_CACHE_BUILD_ID__ : "local";
type AppHandler = typeof import("vinext/server/app-router-entry").default;
let loadedAppHandler: AppHandler | undefined;

async function appHandler(): Promise<AppHandler> {
  if (loadedAppHandler) return loadedAppHandler;

  // A pending promise belongs to the Worker request that created it. Cache the
  // loaded handler so a cancelled cold request cannot break other requests.
  const { default: handler } = await import("vinext/server/app-router-entry");
  loadedAppHandler = handler;
  return handler;
}

const temporaryOrigin = "https://vii.spaplus.co";
const primaryOrigin = "https://www.vii.co.il";

function appendServerTiming(response: Response, entries: string[]) {
  const headers = new Headers(response.headers);
  const current = headers.get("Server-Timing");
  headers.set("Server-Timing", [...(current ? [current] : []), ...entries].join(", "));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function goneResponse(request: Request) {
  const body = request.method === "HEAD" ? null : "העמוד הישן הוסר ואין לו עמוד חלופי מדויק.";
  return new Response(body, { status: 410, headers: {
    "Cache-Control": "public, max-age=300, s-maxage=86400",
    "Content-Type": "text/plain; charset=utf-8",
    "X-Robots-Tag": "noindex, follow",
  } });
}

function withLaunchSeo(response: Response, url: URL, primary: boolean) {
  const headers = new Headers(response.headers);
  const type = headers.get("content-type") || "";
  const sitemapDocument = url.pathname === "/sitemap.xml" || url.pathname.startsWith("/sitemaps/");
  if (!primary && (type.includes("text/html") || sitemapDocument)) {
    headers.set("X-Robots-Tag", "noindex");
  }
  if (primary && (url.pathname === "/robots.txt" || sitemapDocument) &&
      (type.includes("text/plain") || type.includes("xml"))) {
    headers.delete("content-length");
    return response.text().then((body) => new Response(body.replaceAll(temporaryOrigin, primaryOrigin), {
      status: response.status, statusText: response.statusText, headers,
    }));
  }
  const body = [204, 205, 304].includes(response.status) ? null : response.body;
  return Promise.resolve(new Response(body, { status: response.status, statusText: response.statusText, headers }));
}

interface Env {
  VII_COLOCATED_EDGE?: string;
  PUBLIC_CACHE?: DeliveryEnv["PUBLIC_CACHE"];
  QUALITY_CONTROL?: DeliveryEnv["QUALITY_CONTROL"];
  QUALITY_CONTROL_ENABLED?: string;
  EXPERIENCE_ENABLED?: string;
  EXPERIENCE_SAMPLE_RATE_BPS?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  UPLOADS: R2Bucket;
  IMAGES?: NativeImageBinding;
  VII_STATIC_MAP_PROVIDER?: string;
  VII_MAPBOX_STATIC_TOKEN?: string;
  VII_MAPTILER_API_KEY?: string;
  VII_OWNER_STAGING_CATALOG_QA?: string;
  VII_QUALITY_ORIGIN?: string;
  VII_QUALITY_EMAIL_PROVIDER?: string;
  VII_QUALITY_EMAIL_API_KEY?: string;
  VII_QUALITY_EMAIL_FROM?: string;
  VII_QUALITY_EMAIL_RECIPIENTS?: string;
  SERGEY_VII_API_TOKEN?: string;
  SPAPLUS_VII_API_KEY?: string;
  BIZONLINE_SPA_AVAILABILITY_TOKEN?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

async function scheduledPhase<T>(runAt: number, phase: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  console.log("VII scheduled phase start", { runAt, phase });
  try {
    const result = await work();
    console.log("VII scheduled phase finish", { runAt, phase, ms: Math.round(performance.now() - started) });
    return result;
  } catch (error) {
    console.error("VII scheduled phase failed", { runAt, phase, ms: Math.round(performance.now() - started) });
    throw error;
  }
}

let scheduledMaintenanceActive = false;

async function runScheduledMaintenance(database: NonNullable<Env["DB"]>, env: Env, scheduledAt: Date) {
  // A slow tick can still be running in this isolate when the next trigger
  // arrives. Skip only optional cache/QA work; catalog scheduling runs first.
  if (scheduledMaintenanceActive) {
    console.info("VII scheduled phase skipped", { runAt: scheduledAt.getTime(), phase: "maintenance-overlap" });
    return false;
  }
  scheduledMaintenanceActive = true;
  const run = (phase: string, work: () => Promise<unknown>) =>
    scheduledPhase(scheduledAt.getTime(), phase, work).catch(error => console.error("VII scheduled maintenance unavailable", phase, error));
  try {
    await run("vacation-booking-capabilities", async () => {
      const { cachedOnlineCapabilities } = await import("../app/lib/online-booking-capability-cache.ts");
      await cachedOnlineCapabilities(database);
    });
    await run("quality", async () => {
      const { runQualityChecks, flushQueuedQualityNotifications } = await import("../app/lib/quality-platform.ts");
      const { resumeDueQualityJobs } = await import("../app/lib/quality-job-platform.ts");
      await resumeDueQualityJobs(database, env).catch(() => console.error("VII quality job resume unavailable"));
      await flushQueuedQualityNotifications(database, env).catch(() => console.error("VII quality notification outbox unavailable"));
      await runQualityChecks(database, {
        origin: env.VII_QUALITY_ORIGIN || temporaryOrigin, trigger: "scheduled", scheduledAt,
        releaseId: publicCacheBuild, actor: "cloudflare-scheduler", notificationEnv: env,
      });
    });
    const { isWeeklyMapSnapshotWindow, reconcileMapSnapshots } = await import("../app/lib/map-snapshot-store.ts");
    if (isWeeklyMapSnapshotWindow(scheduledAt)) {
      await run("weekly-map", async () => {
        const { bundledMapSnapshotCandidates } = await import("../app/lib/map-snapshot-catalog.ts");
        const result = await reconcileMapSnapshots({
          db: database, bucket: env.UPLOADS, env, candidates: bundledMapSnapshotCandidates(), now: scheduledAt, limit: 50,
        });
        if (result.failed) console.error("VII weekly map snapshot reconciliation incomplete", result.failed, result.failures.slice(0, 5));
      });
    }
    await run("spa-media", async () => {
      const { runScheduledSpaMediaBackfill } = await import("../app/lib/supplier-media-backfill.ts");
      const state = await runScheduledSpaMediaBackfill(database, env.UPLOADS, async () => {
        const { bundledCatalogBaseline } = await import("../app/lib/supplier-catalog-runtime.ts");
        return bundledCatalogBaseline("spa");
      });
      if (state.status === "blocked") console.error("VII supplier media backfill blocked", state.failures.slice(0, 3));
    });
    return true;
  } finally {
    scheduledMaintenanceActive = false;
  }
}

const worker = {
  async scheduled(controller: { scheduledTime: number; cron?: string }, env: Env, ctx: ExecutionContext) {
    const database = cloudflareDatabaseForEnv(env);
    if (!database) throw new Error("scheduled_database_unavailable");
    if (env.VII_OWNER_STAGING_CATALOG_QA === "1") {
      const { runOwnerStagingCatalogQaTick } = await import("../app/lib/owner-staging-catalog-qa.ts");
      ctx.waitUntil(runOwnerStagingCatalogQaTick(database, env.UPLOADS, new Date(controller.scheduledTime)));
      return;
    }
    const scheduledAt = new Date(controller.scheduledTime);
    const sliderSync = scheduledPhase(controller.scheduledTime, "home-slider-sync", async () => {
      const { runHomeSliderSync } = await import("../app/lib/home-slider-sync.ts");
      const outcome = await runHomeSliderSync(database, scheduledAt, { spaToken: env.BIZONLINE_SPA_AVAILABILITY_TOKEN });
      console.info("VII home slider sync", { runAt: controller.scheduledTime, ...outcome });
    }).catch(() => undefined);
    ctx.waitUntil(sliderSync);
    if (controller.cron === "* * * * *") return;
    const { runSupplierCatalogScheduleTick } = await import("../app/lib/supplier-catalog-retry-runner.ts");
    try {
      const { scheduled, retries, activations } = await scheduledPhase(controller.scheduledTime, "catalog", () => runSupplierCatalogScheduleTick(database, {
        now: scheduledAt, mediaArchive: { bucket: env.UPLOADS },
      }));
      for (const result of [...retries, ...scheduled, ...activations]) {
        if (result.status === "failed" || result.status === "rejected") {
          console.error("VII scheduled catalog sync did not publish", result.id, result.errorCode);
        }
      }
      if ([...retries, ...scheduled].some(result => result.status === "ready")) return;
    } catch (error) {
      console.error("VII scheduled catalog sync unavailable", error);
    }
    // Use the existing scheduled Worker only, outside customer requests.
    ctx.waitUntil((async () => {
      const maintenanceCompleted = await runScheduledMaintenance(database, env, scheduledAt);
      try {
        const { scheduledAmenityParity } = await import("../app/lib/place-amenity-parity.ts");
        await scheduledAmenityParity({ db: database, bucket: env.UPLOADS, env });
      } catch (error) {
        console.error("VII amenity audit schedule unavailable", error instanceof Error ? error.name : "unknown");
      }
      if (maintenanceCompleted && env.VII_COLOCATED_EDGE === "1" && env.PUBLIC_CACHE && controller.cron === "*/2 * * * *") {
        // Do not compete with supplier sync or its image and snapshot work.
        await sliderSync;
        await scheduledPhase(controller.scheduledTime, "public-document-warming", async () => {
          const { warmColocatedPublicDocuments } = await import("../services/vii-edge-delivery/src/index.ts");
          const report = await warmColocatedPublicDocuments(colocatedDeliveryEnvironment(env, ctx, true), ctx, controller.scheduledTime);
          console.info("VII colocated document warming", { runAt: controller.scheduledTime, ...report });
        }).catch(() => undefined);
      }
    })());
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext, refreshPublic = false, skipPersistentCacheRead = false, warming = false): Promise<Response> {
    return withServerRequestReads(async () => {
    const workerStarted = performance.now();
    // Vinext's local production server does not provide Cloudflare bindings.
    // Keep the public bundled-data paths testable locally while production
    // continues to receive the real Env object from Cloudflare.
    env = env || ({} as Env);
    const database = cloudflareDatabaseForEnv(env);
    const url = new URL(request.url);
    const mediaAlias = deploymentMediaAliases[url.pathname];
    if ((request.method === "GET" || request.method === "HEAD") && mediaAlias) {
      return Response.redirect(new URL(mediaAlias, url.origin), 308);
    }
    // Maintenance belongs to the scheduled handler above. Starting catalog
    // synchronization and the sitewide QA runner from every customer HTML
    // request made ordinary navigation pay for unrelated background work and
    // could exhaust the Worker request budget. Public requests now render only
    // their requested page; the scheduler remains the single durable owner.
    const primary = url.hostname === "www.vii.co.il" || url.hostname === "vii.co.il";
    // An exact availability read only needs the accepted D1 snapshot. Keep
    // the same response contract without running the application router.
    if (database && url.origin === temporaryOrigin && request.method === "GET"
      && url.pathname === "/api/spa/search-availability"
      && url.searchParams.size === 1 && url.searchParams.has("date")
      && !["Authorization", "Next-Action", "X-Server-Action", "RSC"].some(name => request.headers.has(name))) {
      const { spaSearchAvailabilityResponse } = await import("../app/lib/spa-search-availability.ts");
      const readStarted = performance.now();
      const response = await spaSearchAvailabilityResponse(url.searchParams.get("date") || "", database);
      response.headers.set("X-VII-App-Build", publicCacheBuild);
      response.headers.set("X-VII-Data-Origin", "cloudflare-d1");
      return appendServerTiming(response, [`vii-spa-snapshot;dur=${Math.round(performance.now() - readStarted)}`, `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`]);
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const articleAlias = /^(\/(?:en|ru|fr))?\/guides\/article(?:\/?|(\.rsc))$/.exec(url.pathname);
      const articleIds = articleAlias ? url.searchParams.getAll("id") : [];
      if (articleAlias && articleIds.length === 1 && /^[a-z0-9-]+$/.test(articleIds[0])) {
        const { magazineArticles } = await import("../app/data/magazine-data.ts");
        const article = magazineArticles.find(({ slug }) => slug === articleIds[0]);
        if (article) {
          // Match a known legacy ID before rendering the application.
          const target = new URL(`${articleAlias[1] || ""}/guides/${article.slug}${articleAlias[2] || ""}`, primary ? primaryOrigin : url.origin);
          const flightToken = articleAlias[2] && url.searchParams.get("_rsc");
          if (flightToken) target.searchParams.set("_rsc", flightToken);
          return new Response(null, { status: 308, headers: { Location: target.href, "X-VII-App-Build": publicCacheBuild } });
        }
      }
      let managedOverride = false;
      const checkManaged = shouldCheckRedirect(url.pathname);
      if (database && checkManaged) {
        try {
          const { redirectRecordForUrl } = await import("../app/lib/admin-redirects.ts");
          const managed = await redirectRecordForUrl(database, url);
          managedOverride = Boolean(managed);
          if (managed && !managed.deleted && managed.active && managed.status === 301 && managed.target_path) {
            const { canonicalLocationDestination } = await import("../app/lib/canonical-location-redirect.ts");
            const destination = new URL(managed.target_path, primary ? primaryOrigin : temporaryOrigin);
            return Response.redirect(canonicalLocationDestination(destination) || destination, 301);
          }
          if (managed && !managed.deleted && managed.active && managed.status === 410) return goneResponse(request);
        } catch (error) {
          console.error("VII managed redirect lookup failed", error);
        }
      }
      if (mayHaveLegacyRedirect(url.pathname)) {
        const { legacyDisposition, looksLikeUninventoriedLegacyPath } = await import("../app/lib/legacy-route-map.ts");
        const legacy = managedOverride ? null : legacyDisposition(url);
        if (legacy?.status === 301) return Response.redirect(new URL(legacy.target, primary ? primaryOrigin : temporaryOrigin), 301);
        if (legacy?.status === 410 || (primary && checkManaged && looksLikeUninventoriedLegacyPath(url.pathname))) return goneResponse(request);
      }
      if (!managedOverride && /^\/(?:[a-z]{2}\/)?[a-z-]+\/(?:city-[a-z0-9-]+|south|tel-aviv)\/?$/.test(url.pathname)) {
        const { canonicalAccommodationRegionPath } = await import("../app/data/accommodation-landings.ts");
        const path = canonicalAccommodationRegionPath(url.pathname);
        if (path) {
          const destination = new URL(url);
          destination.pathname = path;
          return Response.redirect(destination, 301);
        }
      }
    }
    if (url.hostname === "vii.co.il") {
      return Response.redirect(`${primaryOrigin}${url.pathname}${url.search}`, 301);
    }

    // Public verification keys must remain addressable independently of the
    // framework's route discovery for dot-prefixed directories. The private
    // quality service verifies delegated admin requests against this endpoint.
    // Dot-directory discovery must not depend on app-router filesystem traversal.
    if (url.pathname === "/.well-known/ard.json" || url.pathname === "/agent-guide.md") {
      const { serveAgentDiscovery } = await import("./agent-discovery.ts");
      return serveAgentDiscovery(request, primary ? primaryOrigin : temporaryOrigin, publicCacheBuild)!;
    }

    if (url.pathname === "/.well-known/vii-quality-jwks.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
      }
      const { GET } = await import("../app/.well-known/vii-quality-jwks.json/route.ts");
      const response = await GET();
      response.headers.set("X-VII-App-Build", publicCacheBuild);
      return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
    }

    // Preserve the normal host/redirect policy before the manifest-bound
    // public photo fast path. Streaming R2 bytes does not need the app router.
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/api/vii/media/")) {
      const { servePublicGalleryMedia } = await import("./public-gallery-media.ts");
      return servePublicGalleryMedia(request, env.UPLOADS, env.ASSETS, env.DB);
    }

    if (request.method === "GET" && url.pathname === "/api/vii/quick-choices") {
      // This public projection depends only on D1, not the app router.
      const { publicQuickChoicesResponse } = await import("../app/api/vii/quick-choices/route.ts");
      const response = await publicQuickChoicesResponse(cloudflareDatabaseForEnv(env));
      response.headers.set("X-VII-App-Build", publicCacheBuild);
      response.headers.set("X-VII-Data-Origin", "cloudflare-d1");
      return appendServerTiming(response, [
        `vii-quick-choice;dur=${Math.round(performance.now() - workerStarted)}`,
      ]);
    }

    if (request.method === "GET" && url.pathname === "/api/vii/stay-calendar") {
      const routeStarted = performance.now();
      const { GET } = await import("../app/api/vii/stay-calendar/route.ts");
      const routeLoadMs = Math.round(performance.now() - routeStarted);
      const response = await GET(request);
      response.headers.set("X-VII-App-Build", publicCacheBuild);
      return appendServerTiming(response, [
        `vii-calendar-route-load;dur=${routeLoadMs}`,
        `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`,
      ]);
    }

    if (request.method === "POST" && url.pathname === "/api/vii/live-search" &&
        request.headers.get(EXACT_VACATION_DISCOVERY_HEADER) === "1") {
      const { exactVacationDiscoveryResponse } = await import("./exact-vacation-discovery.ts");
      const response = await exactVacationDiscoveryResponse(request, cloudflareDatabaseForEnv(env));
      if (response) {
        response.headers.set("X-VII-App-Build", publicCacheBuild);
        response.headers.set("X-VII-Data-Origin", "cloudflare-d1");
        return appendServerTiming(response, [`vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`]);
      }
    }

    if (database && url.origin === temporaryOrigin && request.method === "POST"
      && url.pathname === "/api/vii/live-search" && !url.search
      && request.headers.get(EVENT_SEARCH_REQUEST_HEADER) === "1"
      && !["Authorization", "Next-Action", "X-Server-Action", "RSC"].some(name => request.headers.has(name))) {
      const { eventSearchAvailabilityResponse } = await import("./event-search-availability.ts");
      const response = await eventSearchAvailabilityResponse(request, database);
      if (response) {
        response.headers.set("X-VII-App-Build", publicCacheBuild);
        response.headers.set("X-VII-Data-Origin", "cloudflare-d1");
        return appendServerTiming(response, [`vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`]);
      }
    }

    const policyStarted = performance.now();
    const placeWorld = catalogPlaceWorld(url);
    const revisionProbe = url.pathname === '/api/catalog/revision';
    const requestedWorld = revisionProbe ? url.searchParams.get('world') : placeWorld;
    // The validated thin flight uses the browser's current public catalog
    // projection and never enters a shared cache. Only rich reads need a D1
    // revision before the application can start streaming.
    const hintedCachePolicy = isCatalogNavigationHintCandidate(request)
      ? await publicCachePolicy(request, url, publicCacheBuild)
      : null;
    const catalogNavigation = hintedCachePolicy?.kind === 'navigation';
    let catalogRevision: string | undefined;
    let revisionLookupFailed = false;
    let revisionMs: number | undefined;
    if (!catalogNavigation && (requestedWorld === 'vacations' || requestedWorld === 'events')) {
      const db = cloudflareDatabaseForEnv(env);
      if (db) {
        const revisionStarted = performance.now();
        try {
          catalogRevision = (await publicCatalogRequestRevision(db, requestedWorld)) || 'bundled';
        } catch { revisionLookupFailed = true; }
        revisionMs = Math.round(performance.now() - revisionStarted);
      }
    }
    if (revisionProbe) {
      const headers = { 'Cache-Control': 'no-store' };
      if (request.method !== 'GET') return Response.json({ error: 'method_not_allowed' }, { status: 405, headers });
      if (requestedWorld !== 'vacations' && requestedWorld !== 'events') return Response.json({ error: 'invalid_world' }, { status: 400, headers });
      return Response.json({ revision: catalogRevision ?? null }, { status: catalogRevision ? 200 : 503, headers });
    }
    const cachePolicy = catalogNavigation || revisionLookupFailed ? null : await publicCachePolicy(request, url, publicCacheBuild, new Date(), catalogRevision);
    const policyMs = Math.round(performance.now() - policyStarted);
    let cacheLookupMs = 0;
    const withRequestTiming = (output: Response) => appendServerTiming(output, [
      `vii-worker-policy;dur=${policyMs}`,
      ...(revisionMs === undefined ? [] : [`vii-app-catalog-revision;dur=${revisionMs}`]),
      `vii-cache-lookup;dur=${cacheLookupMs}`,
      `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`,
    ]);
    if (cachePolicy && !refreshPublic) {
      const lookupStarted = performance.now();
      try {
        const cached = await readPublicCache(cachePolicy, skipPersistentCacheRead ? undefined : env, ctx);
        cacheLookupMs = Math.round(performance.now() - lookupStarted);
        if (cached) {
          const cacheReadMs = cacheLookupMs;
          cached.headers.set("X-VII-Cache-Read-Ms", String(cacheReadMs));
          // Keep the cache tier visible in browser/server timing traces. This
          // is diagnostic only and does not alter cache eligibility or body.
          cached.headers.set("Server-Timing", `vii-cache;dur=${cacheReadMs}`);
          const timed = appendServerTiming(cached, [
            `vii-worker-policy;dur=${policyMs}`,
            `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`,
          ]);
          if (!warming) timed.headers.set("X-VII-Cache-Refresh", refreshPublicCacheAhead(timed, cachePolicy, ctx,
            () => worker.fetch(request, env, ctx, true)));
          return timed;
        }
      } catch (error) {
        cacheLookupMs = Math.round(performance.now() - lookupStarted);
        console.error("VII public cache read failed", cachePolicy.kind, error);
      }
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      const { cachedGalleryTransform } = await import("./gallery-transform-cache.ts");
      return cachedGalleryTransform(request, allowedWidths, ctx, () => handleImageOptimization(request, {
        fetchAsset: async (path) => (await optimizedMediaSource(path, env.UPLOADS, env.ASSETS, env.DB))
          || env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: (body, options) => transformResponsiveImage(body, options, env.IMAGES),
      }, allowedWidths));
    }

    // Vinext resolves locale-prefixed routes through Next rewrites, but the
    // root layout still needs the original request path to render the correct
    // server-side lang/dir, canonical URL and hreflang alternates. Forwarding
    // these values as internal request headers preserves the URL and query
    // string, so search and filter routes keep working normally.
    // Vinext asks for React Server Component payloads by appending `.rsc` to
    // the public pathname.  Treat that suffix as a transport detail.  Passing
    // `/en.rsc` to the application made the locale detector fall back to
    // Hebrew and also leaked the transport URL into canonical/OG metadata.
    const documentPathname = url.pathname.endsWith(".rsc")
      ? url.pathname.slice(0, -4) || "/"
      : url.pathname;
    const localeMatch = documentPathname.match(/^\/(en|ru|fr)(?:\/|$)/);
    const requestHeaders = new Headers(request.headers);
    if (!catalogNavigation) requestHeaders.delete(PUBLIC_CATALOG_NAVIGATION_HEADER);
    requestHeaders.set("x-vii-pathname", documentPathname);
    requestHeaders.set("x-vii-locale", localeMatch?.[1] || "he");
    requestHeaders.delete("x-vii-entry-place");
    if (/^\/(?:en\/|ru\/|fr\/)?business\/?$/.test(documentPathname)) {
      const ids = url.searchParams.getAll("id");
      if (ids.length === 1 && /^vacation-[1-9]\d{0,8}$/.test(ids[0])) requestHeaders.set("x-vii-entry-place", ids[0]);
    }

    const appLoadStarted = performance.now();
    const handler = await appHandler();
    const appLoadMs = Math.round(performance.now() - appLoadStarted);
    const appRenderStarted = performance.now();
    const appResponse = await handler.fetch(new Request(request, { headers: requestHeaders }), env, ctx);
    const businessId = /^\/(?:en\/|ru\/|fr\/)?business\/?$/.test(url.pathname)
      ? url.searchParams.getAll("id").at(-1) : undefined;
    if (appResponse.status === 101) return appResponse;
    // Asset and redirect responses can have immutable headers in workerd.
    let response = new Response(appResponse.body, appResponse);
    if (businessId && (request.method === "GET" || request.method === "HEAD") && response.status === 200
      && response.headers.get("Content-Type")?.includes("text/html")) {
      // The streamed loading shell can commit 200 before notFound() resolves.
      // Resolve the same identity before forwarding headers, sharing the page's reads.
      const { vacationBusinessIsMissing } = await import("../app/lib/vacation-business-route.ts");
      if (await vacationBusinessIsMissing(businessId)) {
        response = new Response(response.body, { status: 404, headers: response.headers });
      }
    }
    // Generation identity belongs to the application, including uncached HTML.
    // Cache admission stays separate and must not be implied by this header.
    response.headers.set("X-VII-App-Build", publicCacheBuild);
    if (catalogRevision) response.headers.set("X-VII-Catalog-Revision", catalogRevision);
    if (revisionLookupFailed) {
      response.headers.set("Cache-Control", "no-store");
      response.headers.delete("Expires");
    }
    if (catalogNavigation) {
      response.headers.set('Cache-Control', 'private, no-store');
      response.headers.delete('Expires');
      response.headers.set('X-VII-Catalog-Navigation', 'client-fresh');
    }
    // Separate lazy module startup from time spent producing response headers.
    // These fixed numeric metrics contain no URL, SQL, identity or user input.
    response.headers.append("Server-Timing", `vii-app-load;dur=${appLoadMs}, vii-app-render;dur=${Math.round(performance.now() - appRenderStarted)}`);
    // API routes can report a more precise runtime origin such as the accepted
    // D1 fallback used during an Aurora incident. Preserve that evidence and
    // only supply the configured database mode when the route did not.
    if (!response.headers.has("X-VII-Data-Origin")) {
      response.headers.set("X-VII-Data-Origin", "cloudflare-d1");
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) {
      // Vite gives every compiled asset a content hash. Let the browser keep
      // those immutable files locally so returning visitors and world changes
      // do not revalidate the same JavaScript, CSS and fonts on every visit.
      if (url.pathname.startsWith("/assets/")) {
        if (response.ok || response.status === 304) response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
        else response.headers.set("Cache-Control", "no-store");
        return response;
      }
      const output = await withLaunchSeo(response, url, primary);
      const timedOutput = appendServerTiming(output, [
        `vii-worker-policy;dur=${policyMs}`,
        `vii-cache-lookup;dur=${cacheLookupMs}`,
        `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`,
      ]);
      return storePublicCache(timedOutput, cachePolicy?.kind !== "document" ? cachePolicy : null, env, ctx);
    }

    const locale = (localeMatch?.[1] || "he") as PublicLocale;
    // Cache hits and Hebrew origin responses never initialize language dictionaries.
    const seo = locale === "he" ? undefined : await import("./localized-html.ts");
    const translateServerText = seo?.translateServerText ?? ((text: string) => text);
    const localizeStructuredData = seo?.localizeStructuredData ?? ((value: unknown) => value);
    const translateSeoHtml = seo?.translateSeoHtml ?? ((html: string) => html);
    const makeLocaleLinks = (currentHref: string) => {
      const canonicalUrl = new URL(currentHref || documentPathname, url.origin);
      const basePathname = canonicalUrl.pathname.replace(/^\/(en|ru|fr)(?=\/|$)/, "") || "/";
      const basePath = `${basePathname}${canonicalUrl.search}`;
      const hebrewOnlyArticle = editorialWorldLinks.some(article => basePathname.replace(/\/$/, "") === `/guides/${article.slug}`);
      const localizedPath = locale === "he" || hebrewOnlyArticle
        ? basePath
        : `/${locale}${basePathname === "/" ? "" : basePathname}${canonicalUrl.search}`;
      const publicOrigin = primary ? primaryOrigin : temporaryOrigin;
      const canonical = new URL(localizedPath, publicOrigin).toString();
      const alternatePaths: Record<string, string> = hebrewOnlyArticle ? { "he-IL": basePath, "x-default": basePath } : {
        "he-IL": basePath,
        en: `/en${basePathname === "/" ? "" : basePathname}${canonicalUrl.search}`,
        ru: `/ru${basePathname === "/" ? "" : basePathname}${canonicalUrl.search}`,
        fr: `/fr${basePathname === "/" ? "" : basePathname}${canonicalUrl.search}`,
        "x-default": basePath,
      };
      const alternates = Object.entries(alternatePaths)
        .map(([hrefLang, path]) => `<link rel="alternate" hreflang="${hrefLang}" href="${new URL(path, publicOrigin)}">`)
        .join("");
      return { canonical, alternates };
    };

    if (typeof HTMLRewriter !== "undefined") {
      const rewriter = new HTMLRewriter()
        // The application already emits a complete locale-aware alternate set.
        // Replace it at the worker boundary instead of appending a second set.
        // This also normalizes absolute production origins without duplicate
        // hreflang entries in raw HTML or the rendered document.
        .on('link[rel="alternate"][hreflang]', {
          element(element) {
            element.remove();
          },
        })
        .on('link[rel="canonical"]', {
          element(element) {
            const links = makeLocaleLinks(element.getAttribute("href") || documentPathname);
            element.setAttribute("href", links.canonical);
            element.after(links.alternates, { html: true });
          },
        });

      if (locale !== "he") {
        let structuredData = "";
        rewriter
          .on("title", {
            text(text) {
              const translated = translateServerText(text.text, locale);
              if (translated !== text.text) text.replace(translated);
            },
          })
          .on('meta[content]', {
            element(element) {
              const content = element.getAttribute("content");
              if (!content) return;
              const translated = translateServerText(content, locale);
              if (translated !== content) element.setAttribute("content", translated);
            },
          })
          .on('script[type="application/ld+json"]', {
            text(text) {
              structuredData += text.text;
              text.remove();
              if (!text.lastInTextNode) return;
              try {
                text.after(JSON.stringify(localizeStructuredData(JSON.parse(structuredData), locale)), { html: false });
              } catch {
                text.after(structuredData, { html: false });
              } finally {
                structuredData = "";
              }
            },
          });
      }

      const transformed = rewriter.transform(response);
      if (!primary) {
        const output = await withLaunchSeo(transformed, url, false);
        output.headers.set("X-VII-Html-Transform", "native-stream");
        return storePublicCache(withRequestTiming(output), cachePolicy, env, ctx);
      }
      const output = rewriteOriginStream(transformed, temporaryOrigin, primaryOrigin);
      output.headers.set("X-VII-Html-Transform", "native-stream");
      return storePublicCache(appendServerTiming(output, [`vii-worker-policy;dur=${policyMs}`, `vii-cache-lookup;dur=${cacheLookupMs}`, `vii-worker-entry;dur=${Math.round(performance.now() - workerStarted)}`]), cachePolicy, env, ctx);
    }

    // The standalone Vinext production server used by local QA does not
    // expose Cloudflare's HTMLRewriter. Keep the same output contract there
    // so raw-HTML SEO checks exercise the exact locale behavior.
    if (locale === "he" && cachePolicy?.kind === "document") {
      const canonical = rewriteCanonicalStream(response, makeLocaleLinks);
      const output = primary ? rewriteOriginStream(canonical, temporaryOrigin, primaryOrigin) : canonical;
      return storePublicCache(withRequestTiming(await withLaunchSeo(output, url, primary)), cachePolicy, env, ctx);
    }
    const html = await response.text();
    const htmlWithoutAlternates = html.replace(
      /<link\b(?=[^>]*\brel=["']alternate["'])(?=[^>]*\bhreflang=)[^>]*>/gi,
      "",
    );
    const rewritten = htmlWithoutAlternates.replace(
      /<link rel="canonical" href="([^"]+)"\s*\/?>/,
      (_match, currentHref: string) => {
        const links = makeLocaleLinks(currentHref);
        return `<link rel="canonical" href="${links.canonical}">${links.alternates}`;
      },
    );
    const output = translateSeoHtml(rewritten, locale);
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    if (!primary) headers.set("X-Robots-Tag", "noindex");
    return storePublicCache(withRequestTiming(new Response(primary ? output.replaceAll(temporaryOrigin, primaryOrigin) : output, {
      status: response.status, statusText: response.statusText, headers,
    })), cachePolicy, env, ctx);
    }, ctx);
  },
};

export { worker as originWorker };

async function worldShutdown(request: Request, env: Env) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  let pathname: string;
  try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
  const localized = pathname.match(/^\/(en|fr|ru)(?=\/|$|\.rsc$)/)?.[0] ?? "";
  const flight = pathname.endsWith(".rsc");
  const path = pathname.slice(localized.length).replace(/\.rsc$/, "");
  const placeId = /^\/discover\/place\/([a-z0-9-]+)\/?$/i.exec(path)?.[1];
  let world: "gift-card" | "attractions" | undefined;
  if (/^\/gift-card(?:\/|$)/.test(path)) world = "gift-card";
  else if (/^\/(?:attractions|activities)(?:\/|$)/.test(path)
    || (path === "/booking" && ["attractions", "activities"].includes(url.searchParams.get("world") ?? ""))) world = "attractions";
  else if (placeId && !/^(?:spa|hourly)-\d+$/.test(placeId)) {
    const { discoveryItems } = await import("../app/data/world-data");
    if (discoveryItems.some(item => item.id === placeId && item.world === "activities")) world = "attractions";
  }
  if (!world) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const db = cloudflareDatabaseForEnv(env);
    if (db) {
      const result = await Promise.race([
        db.prepare("SELECT enabled FROM vii_world_availability WHERE world = ?").bind(world).first<{ enabled: number }>(),
        new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 650); }),
      ]);
      if (result === null || result?.enabled === 1) return null;
    }
  } catch { /* An unavailable flag read cannot reopen a disabled world. */ }
  finally { if (timer !== undefined) clearTimeout(timer); }

  const destination = world === "attractions" && /^\/activities(?:\/|$)/.test(path) ? "/trails" : "/";
  const target = new URL(localized + (flight ? destination === "/" && localized ? ".rsc" : destination + ".rsc" : destination), url);
  return new Response(null, { status: 307, headers: {
    Location: target.href, "Cache-Control": "no-store", "X-VII-App-Build": publicCacheBuild,
  } });
}

function colocatedDeliveryEnvironment(env: Env, ctx: ExecutionContext, warming = false): DeliveryEnv {
  return {
    ...env,
    VII_ORIGIN_MODE: "owned",
    EXPECTED_BUILD: publicCacheBuild,
    CATALOG_REVISIONS: "1",
    CATALOG_DB: env.DB,
    COLOCATED_APP: true,
    OWNED_APP: { fetch: (upstream, sharedPersistentCacheChecked) => worker.fetch(upstream, env, ctx, false, sharedPersistentCacheChecked, warming) },
  };
}

export default {
  scheduled: worker.scheduled,
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const closedWorld = await worldShutdown(request, env);
    if (closedWorld) return closedWorld;
    const url = new URL(request.url);
    const database = cloudflareDatabaseForEnv(env ?? {});
    const seed = database && typeof HTMLRewriter !== "undefined" && request.method === "GET"
      && (url.origin === temporaryOrigin || url.hostname === "127.0.0.1" || url.hostname === "localhost")
      && request.headers.get("Accept")?.includes("text/html") && !request.headers.has("RSC")
      && hasQuickChoicesDocumentSeed(url.pathname)
      ? quickChoicesDocumentSeed(database)
      : null;
    let response: Response;
    if (env?.VII_COLOCATED_EDGE !== "1" || url.origin !== temporaryOrigin) {
      response = await worker.fetch(request, env, ctx);
    } else {
      const { default: edge } = await import("../services/vii-edge-delivery/src/index.ts");
      response = await edge.fetch(request, colocatedDeliveryEnvironment(env, ctx), ctx);
    }
    if (!seed || response.status !== 200 || !response.headers.get("Content-Type")?.includes("text/html")) return response;
    const payload = await seed;
    if (!payload) return response;
    // Rewrite only the outgoing copy, after the HTML cache read/write path.
    return new HTMLRewriter().on(`#${QUICK_CHOICES_DOCUMENT_SEED}`, {
      element(element) { element.setInnerContent(payload, { html: true }); },
    }).transform(response);
  },
};

async function quickChoicesDocumentSeed(db: NonNullable<ReturnType<typeof cloudflareDatabaseForEnv>>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const worlds = await Promise.race([
      readPublishedQuickChoices(db),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 200); }),
    ]);
    return worlds ? JSON.stringify({ expiresAt: Date.now() + 30_000, worlds }).replace(/</g, "\\u003c") : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
