import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import { readMapImplementation } from "./helpers/map-implementation-source.mjs";
import { readWorldDataSource } from "./helpers/world-data-source.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { promisify } from "node:util";

const workerPromise = import(new URL("../dist/server/index.js", import.meta.url).href);

async function withDeadline(promise, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Rendering did not finish within 20 seconds: ${label}`)), 20_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function render(pathname = "/", init = {}) {
  const { default: worker } = await workerPromise;
  return withDeadline(worker.fetch(new Request(`http://localhost${pathname}`, { ...init, headers: { accept: "text/html", ...(init.headers || {}) } }), { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} }), pathname);
}

async function renderWithCorporateEnabled() {
  // Use a separate isolate because successful flag reads are cached by the Worker.
  const workerUrl = new URL("../dist/server/index.js", import.meta.url).href;
  const program = `
    import { register } from "node:module";
    const binding = \`export const env = { DB: {
      prepare(sql) {
        if (sql !== "SELECT world, enabled FROM vii_world_availability") throw new Error("No D1 fixture for " + sql);
        return { all: async () => ({ results: [
          { world: "corporate", enabled: 1 }, { world: "attractions", enabled: 0 }, { world: "gift-card", enabled: 0 }
        ] }) };
      }
    } };\`;
    const loader = \`export async function resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return { shortCircuit: true, url: \${JSON.stringify("data:text/javascript," + encodeURIComponent(binding))} };
      return next(specifier, context);
    }\`;
    register("data:text/javascript," + encodeURIComponent(loader));
    const { default: worker } = await import(${JSON.stringify(workerUrl)});
    const env = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    const page = await worker.fetch(new Request("http://localhost/corporate", { headers: { accept: "text/html" } }), env, ctx);
    const core = await worker.fetch(new Request("http://localhost/sitemaps/core/1.xml", { headers: { accept: "application/xml" } }), env, ctx);
    process.stdout.write(JSON.stringify({ status: page.status, html: await page.text(), sitemapStatus: core.status, sitemap: await core.text() }));`;
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", program], {
    // Include node startup and the independent module loader under suite load.
    timeout: 60_000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function readSitemapDocuments() {
  const indexResponse = await render("/sitemap.xml", { headers: { accept: "application/xml" } });
  assert.equal(indexResponse.status, 200);
  const indexXml = await indexResponse.text();
  const paths = [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1].replaceAll("&amp;", "&")).pathname);
  const documents = await Promise.all(paths.map(async (path) => {
    const response = await render(path, { headers: { accept: "application/xml" } });
    assert.equal(response.status, 200, path);
    return { path, xml: await response.text() };
  }));
  return { indexXml, documents };
}

test("home, magazine, holiday and spa primary headings are localized in raw server output and contact retains locale", async () => {
  for (const locale of ["he", "en", "fr", "ru"]) {
    const prefix = locale === "he" ? "" : `/${locale}`;
    const contact = await render(`${prefix}/contact`);
    assert.equal(contact.status, 308);
    assert.equal(new URL(contact.headers.get("location"), "http://localhost").pathname, `${prefix}/join`);
    for (const path of ["/", "/guides", "/holidays/hanukkah", "/spas"]) {
      const response = await render(path === "/" ? prefix || "/" : `${prefix}${path}`);
      assert.equal(response.status, 200);
      const html = await response.text();
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]?.replace(/<[^>]+>/g, "");
      assert.ok(title && h1, `${locale}${path} must contain title and H1 before hydration`);
      if (locale !== "he") { assert.doesNotMatch(title, /[\u0590-\u05ff]/); assert.doesNotMatch(h1, /[\u0590-\u05ff]/); }
    }
  }
});

test("all ten legacy editorial SEO titles use the same reviewed localized headline as the UI", async () => {
  const overrides=JSON.parse(await readFile(new URL("../app/data/visitor-ui-translations.json",import.meta.url),"utf8"));
  const source=await readFile(new URL("../app/data/magazine-data.ts",import.meta.url),"utf8");
  const rows=[...source.matchAll(/slug: "([^"]+)",\s*title: "([^"]+)"/g)].slice(0,10);
  assert.equal(rows.length,10);
  for(const [locale] of [["en"],["fr"],["ru"]]) {
    for(const [,slug,title] of rows) {
      const response=await render(`/${locale}/guides/${slug}`);
      const html=await response.text();
      assert.equal(response.status,200);
      const expected=overrides[title][locale];
      assert.ok(html.includes("<title>"+expected+" | V Vacation</title>"),locale+" / "+slug);
    }
  }
});

for (const [pathname, expected] of [
  ["/", /<h1>החופש שלכם מתחיל כאן<\/h1>/],
  ["/search", /נופש ברחבי הארץ/],
  ["/business", /אחוזת דוריאל/],
  ["/events", /מוצאים מקום לחגוג בו/],
  ["/events/search", /מקומות לאירועים/],
  ["/events/place/event-2", /סטאר לופט/],
  ["/favorites", /המקומות שאהבתי/],
  ["/guides", /החופשה הטובה מתחילה ברעיון טוב/],
  ["/guides/choose-the-right-place", /איך בוחרים מקום שבאמת מתאים/],
  ["/guides/private-event-checklist", /אירוע במקום פרטי/],
  ["/spas", /מוצאים את הספא שמתאים/],
  ["/hourly", /חדרים לפי שעה/],
  ["/providers", /ספקים לאירוח ולאירועים/],
  ["/activities", /בוחרים איך לבלות את היום/],
  ["/trails", /יוצאים מהצימר. נכנסים לישראל היפה/],
  ["/trails/snir-hatzbani", /נחל שניר, חצבאני/],
  ["/discover/place/spa-6", /ספא במלון דיוויד אינטרקונטיננטל/],
  ["/join", /מצטרפים בדרך שמתאימה בדיוק לעסק שלכם/],
  ["/gift-card", /גיפט קארד אחד/],
  ["/corporate", null],
  ["/accessibility", /הצהרת נגישות/],
]) {
  test(`server renders ${pathname}`, async () => {
    const response = await render(pathname);
    if (pathname === "/activities" || pathname === "/gift-card" || pathname === "/corporate") {
      assert.equal(response.status, 307);
      assert.ok(response.headers.get("location"));
      return;
    }
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
    assert.match(await response.text(), expected);
  });
}

test("homepage hero keeps one focused message and compact local spacing", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/components/home-search-hero.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(page, /<h1>\{headline\}<\/h1>/);
  assert.match(page, /<p>\{translate\("נופש, ספא, אירועים ופעילויות\. מחפשים ומזמינים ישר כאן\."\)\}<\/p>/);
  assert.doesNotMatch(page, /<span className="eyebrow">נופש, אירועים, ספא וחוויות<\/span>/);
  assert.match(css, /\.home-hero \{[^}]*min-height: 470px;[^}]*padding: 52px 0 42px;/);
  assert.match(css, /\.home-recommended \{[^}]*padding-block: 64px;/);
});

test("retired contact route redirects to site enrollment", async () => {
  const response = await render("/contact");
  assert.equal(response.status, 308);
  assert.equal(new URL(response.headers.get("location")).pathname, "/join");
});

test("uses the live production subdomain for public metadata", async () => {
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /metadataBase: new URL\("https:\/\/vii\.spaplus\.co\/"\)/);
  assert.doesNotMatch(layout, /new\.vii\.co\.il/);
});

test("spa detail exposes VII metadata and a short original introduction", async () => {
  const response = await render("/discover/place/spa-6");
  const html = await response.text();
  assert.match(html, /<title>ספא במלון דיוויד אינטרקונטיננטל[^<]*\| וי פור ויקיישן<\/title>/);
  assert.match(html, /class="spa-about__summary"/);
  assert.match(html, /aria-expanded="false" aria-controls="spa-source-description"[^>]*>קרא עוד<\/button>/);
  assert.doesNotMatch(html, /מידע נוסף שנמסר מספא פלוס<\/h3>/);
});

test("language control uses the branded accessible menu instead of a native select", async () => {
  const response = await render("/");
  const html = await response.text();
  const source = await readFile(new URL("../app/i18n/locale-provider.tsx", import.meta.url), "utf8");
  assert.match(source, /className="language-trigger"/);
  assert.match(source, /role="menuitemradio"/);
  assert.doesNotMatch(html, /<select[^>]*aria-label="שפה"/);
});

test("language routes use real path prefixes and keep the Hebrew homepage canonical", async () => {
  const [provider, routing, config, layout] = await Promise.all([
    readFile(new URL("../app/i18n/locale-provider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n/locale-routing.ts", import.meta.url), "utf8"),
    readFile(new URL("../next.config.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(config, /:locale\(en\|ru\|fr\)/);
  assert.match(provider, /window\.location\.assign\(destination\)/);
  assert.match(provider, /preserveLanguageOnInternalNavigation/);
  assert.match(provider, /document\.addEventListener\("click", preserveLanguageOnInternalNavigation, true\)/);
  assert.match(provider, /language === "he" && destination === href/);
  assert.match(provider, /window\.history\.pushState =/);
  assert.match(provider, /window\.history\.replaceState =/);
  assert.match(provider, /languageFromPathname\(window\.location\.pathname\)/);
  assert.doesNotMatch(provider, /url\.searchParams\.set\("lang"/);
  assert.match(routing, /language === "he" \? basePath/);
  assert.match(layout, /location\.pathname\.match/);
  const searchBox = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
  const searchPage = await readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8");
  assert.match(searchBox, /const target = localizedPath\(destination, language\)/);
  assert.match(searchBox, /router\.push\(target\)/);
  assert.match(searchPage, /router\.replace\(localizedPath/);
  for (const path of ["/en", "/en/search?guests=2", "/ru/guides", "/fr/spas"]) {
    const response = await render(path);
    assert.equal(response.status, 200, path);
  }
});

test("query-driven detail pages render the requested content on the server", async () => {
  for (const [pathname, expected, unexpected] of [
    ["/business?id=vacation-1", /אחוזת דוריאל/, /אקווה ריזורט/],
    ["/events/place/event-2", /סטאר לופט/, /לופט פארטי טיים/],
    ["/discover/place/spa-442", /קסיה מרכז וולנס וספא/, /ספא במלון דיוויד/],
  ]) {
    const response = await render(pathname);
    const html = await response.text();
    const firstHeading = (html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "").replace(/<[^>]+>/g, "");
    assert.equal(response.status, 200, pathname);
    assert.match(firstHeading, expected, pathname);
    assert.doesNotMatch(firstHeading, unexpected, pathname);
  }
});

test("spa pages use the supplier catalog and preserve only verified legacy routes", async () => {
  const [current, noPackages, oldMatch, oldMissing, booking] = await Promise.all([
    render("/discover/place/spa-6"),
    render("/discover/place/spa-68"),
    render("/discover/place/assemblage-spa"),
    render("/discover/place/spa-butik-tlv"),
    render("/booking?world=spa&place=spa-6&package=2054"),
  ]);
  assert.equal(current.status, 200);
  assert.match(await current.text(), /בדיקת זמינות והזמנה/);
  assert.equal(noPackages.status, 200);
  assert.match(await noPackages.text(), /לבירור חבילות ומחירים/);
  assert.equal(oldMatch.status, 307);
  assert.match(oldMatch.headers.get("location") || "", /\/discover\/place\/spa-365$/);
  assert.equal(oldMissing.status, 404);
  assert.equal(booking.status, 307);
  assert.match(booking.headers.get("location") || "", /\/discover\/place\/spa-6\?booking=2054$/);
});

test("removed places stay out of the public catalogs and magazine", async () => {
  const [searchResponse, eventSearchResponse, guidesResponse, sitemapResponse, removedResponse] = await Promise.all([
    render("/search"),
    render("/events/search"),
    render("/guides"),
    render("/sitemap.xml", { headers: { accept: "application/xml" } }),
    render("/business?id=infinity-suites"),
  ]);
  const [searchHtml, eventSearchHtml, guidesHtml, sitemapXml] = await Promise.all([
    searchResponse.text(),
    eventSearchResponse.text(),
    guidesResponse.text(),
    sitemapResponse.text(),
  ]);
  assert.doesNotMatch(searchHtml, /infinity-suites|e65d757e686fda64/i);
  assert.doesNotMatch(eventSearchHtml, /party-time|לופט פארטי טיים|95d6a4d598adae11/i);
  assert.doesNotMatch(guidesHtml, /e65d757e686fda64/i);
  assert.doesNotMatch(sitemapXml, /infinity-suites/i);
  assert.equal(removedResponse.status, 307);
  assert.match(removedResponse.headers.get("location"), /search\?unavailable=infinity-suites/);
});

test("hourly search starts with location and exposes filters only with the results", async () => {
  const response = await render("/hourly/search/center");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /data-vii-header-search(?:=|[ >])/);
  assert.match(html, /data-vii-header-search-anchor/);
  assert.match(html, /לפי שעה במרכז/);
  assert.match(html, /נמצאו \d+ מקומות/);
  assert.match(html, /כניסה עצמאית/);
  assert.match(html, /הצגת תוצאות על המפה/);
  assert.doesNotMatch(html, /בחרו תאריכים/);
});

test("unknown detail IDs do not silently show another place", async () => {
  for (const pathname of ["/discover/place/not-real", "/events/place/not-real", "/guides/article?id=not-real"]) {
    assert.equal((await render(pathname)).status, 404, pathname);
  }
});

test("legacy guide IDs redirect directly to the published article in the same language", async () => {
  for (const prefix of ["", "/fr"]) {
    const article = `${prefix}/guides/choose-the-right-place`;
    const link = await render(`${prefix}/guides/article?id=choose-the-right-place`);
    assert.equal(link.status, 308);
    assert.equal(new URL(link.headers.get("location")).pathname, article);
    assert.equal((await render(article)).status, 200);
  }
});

test("vacation search keeps a complete Airbnb-style party breakdown", async () => {
  const searchBox = await readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8");
  for (const label of ["מבוגרים", "ילדים", "תינוקות", "חיות מחמד", "חדרים"]) {
    assert.match(searchBox, new RegExp(`label: "${label}"`));
  }
  assert.match(searchBox, /params\.set\("adults", String\(selectedVacationParty\.adults\)\)/);
  assert.match(searchBox, /params\.set\("children", String\(selectedVacationParty\.children\)\)/);
  assert.match(searchBox, /params\.set\("infants", String\(selectedVacationParty\.infants\)\)/);
  assert.match(searchBox, /params\.set\("pets", String\(selectedVacationParty\.pets\)\)/);
  assert.match(searchBox, /applyVacationBedroomSelection\(params, retainedParams, selectedVacationParty\.rooms\)/);
  assert.match(searchBox, /mode === "vacation"/);
});

test("search result bars preserve the submitted criteria", async () => {
  const [vacationResponse, eventResponse, spaResponse, hourlyResponse] = await Promise.all([
    render("/vacations/eilat?from=2027-08-10&till=2027-08-12&guests=4"),
    render("/events/search/center?guests=80&from=2027-08-15&to=2027-08-15"),
    render("/spas/search/tel-aviv?guests=2&spaFor=couple&date=2027-08-18&withoutDate=0"),
    render("/hourly/search/haifa"),
  ]);
  const [vacationHtml, eventHtml, spaHtml, hourlyHtml] = await Promise.all([
    vacationResponse.text(),
    eventResponse.text(),
    spaResponse.text(),
    hourlyResponse.text(),
  ]);

  assert.match(vacationHtml, /אילת/);
  assert.match(vacationHtml, /10\.08 עד 12\.08/);
  assert.match(vacationHtml, /4 אורחים/);
  assert.match(eventHtml, /מרכז/);
  assert.match(eventHtml, /15\.08/);
  assert.match(eventHtml, /80 משתתפים/);
  assert.match(spaHtml, /תל אביב/);
  assert.match(spaHtml, /18\.08/);
  assert.match(spaHtml, /זוגי/);
  assert.match(hourlyHtml, /hourly\/search\/haifa/);
});

test("vacation search uses a curated geography and descriptive breadcrumbs", async () => {
  const [response, cleanResponse] = await Promise.all([
    render("/search?location=%D7%9E%D7%A8%D7%9B%D7%96&guests=2"),
    render("/vacations/center"),
  ]);
  const taxonomy = await readFile(new URL("../app/data/search-taxonomy.ts", import.meta.url), "utf8");
  const html = await response.text();
  const cleanHtml = await cleanResponse.text();
  assert.equal(response.status, 200);
  assert.equal(cleanResponse.status, 200);
  assert.match(html, /aria-label="פירורי לחם"/);
  assert.match(html, /נופש במרכז/);
  assert.match(html, />נופש</);
  assert.match(cleanHtml, /נופש במרכז/);
  assert.match(cleanHtml, /BreadcrumbList/);
  assert.doesNotMatch(taxonomy, /וילה 8 חדרים עד 30 אורחים/);
  assert.doesNotMatch(taxonomy, /4 יחידות לזוגות ומשפחות/);
});

test("search submissions keep client navigation and use its shared progress indicator", async () => {
  const [source, progress, feedback, shell, styles] = await Promise.all([
    readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/navigation-progress.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/global-action-feedback.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/page-shell.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(source, /router\.push\(target\)/);
  assert.doesNotMatch(source, /window\.location\.assign\(target\)/);
  assert.match(source, /isSearching/);
  assert.match(source, /aria-busy=\{isSearching\}/);
  assert.match(source, /new CustomEvent\(NAVIGATION_START_EVENT, \{ detail: \{ href: target, retry: "manual" \} \}\)/);
  assert.doesNotMatch(source, /inline-search__spinner|data-global-feedback/);
  assert.match(progress, /!retryHref && <span className="navigation-progress__bar"/);
  assert.match(progress, /active && retryHref && <span className="navigation-progress__panel"/);
  assert.match(feedback, /showIfStillWaiting/);
  assert.match(feedback, /delay = 500/);
  assert.doesNotMatch(feedback, /copy\.page/);
  assert.doesNotMatch(feedback, /destination\.origin/);
  assert.match(feedback, /dataset\.globalFeedback/);
  assert.doesNotMatch(feedback, /טוענים את העמוד\.\.\./);
  assert.match(feedback, /document\.addEventListener\("click", onClick, true\)/);
  assert.match(shell, /<GlobalActionFeedback \/>/);
  assert.match(styles, /\.global-action-feedback\.is-visible/);
  assert.match(styles, /\.search-submit__icon > i/);
});

test("supplier records remain scoped to their source world without inferred shared capacity", async () => {
  const catalog = JSON.parse(await readFile(new URL("../app/data/sergey-public-catalog.json", import.meta.url)));
  for (const world of ["vacations", "events"]) {
    const place = catalog.places.find((place) => place.world === world);
    const path = world === "vacations" ? `/business?id=${place.slug}&mode=events` : `/events/place/${place.slug}`;
    const response = await render(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(place.name));
    assert.doesNotMatch(html, /"maximumAttendeeCapacity":/);
    const wrongWorld = await render(world === "vacations" ? `/events/place/${place.slug}` : `/business?id=${place.slug}`);
    assert.equal(wrongWorld.status, 404);
  }
});

test("spa, hourly, event and attraction worlds expose interactive maps", async () => {
  const [spaResponse, hourlyResponse, eventResponse, attractionResponse, spaDetailResponse] = await Promise.all([
    render("/spas"),
    render("/hourly"),
    render("/events/search"),
    render("/attractions"),
    render("/discover/place/spa-6"),
  ]);
  for (const response of [spaResponse, hourlyResponse, eventResponse, spaDetailResponse]) assert.equal(response.status, 200);
  assert.equal(attractionResponse.status, 307);
  const detail = await spaDetailResponse.text();
  assert.match(detail, /המקום על המפה/);

  const [mapSource, worldData, hourlyResults, worldResults, attractionResults, searchResults, eventResults, styles] = await Promise.all([
    readMapImplementation(),
    Promise.resolve(readWorldDataSource()),
    readFile(new URL("../app/components/hourly-results.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/world-map-results.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/attractions/attractions-explorer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(eventResults, /results-map-control/);
  assert.match(mapSource, /scrollWheelZoom: interactive/);
  assert.match(mapSource, /const \[interactive, setInteractive\] = useState\(autoLoad\)/);
  assert.doesNotMatch(mapSource, /addEventListener\("wheel"/);
  assert.doesNotMatch(mapSource, /map\.flyTo\(/);
  assert.match(mapSource, /touchZoom: interactive/);
  assert.match(mapSource, /tile\.openstreetmap\.org/);
  assert.match(mapSource, /openstreetmap\.org\/copyright/);
  assert.match(mapSource, /מפה בעברית/);
  assert.match(mapSource, /map\.getBounds\(\)\.pad/);
  assert.match(mapSource, /visibleCountCallback\.current/);
  assert.match(mapSource, /const clusterGrid = new Map/);
  assert.match(mapSource, /nearbyIndexes\.find/);
  assert.match(mapSource, /is-cluster/);
  assert.match(mapSource, /initialPlaceIds/);
  assert.match(mapSource, /import type \{ MapPlace, MapTone \} from "\.\.\/\.\.\/lib\/map\/map-place"/);
  assert.match(mapSource, /map-tone--\$\{tone\}/);
  assert.match(worldData, /mapPrecision: verifiedCoordinates \? "exact" : coordinates \? "area" : undefined/);
  assert.match(worldData, /mapPrecision: "exact"/);
  assert.match(hourlyResults, /<DeferredDiscoveryMap(?: focusKey=\{(?:location|area)\})? items=\{resultItems\} tone="hourly" autoLoad onClose=/);
  assert.match(worldResults, /<DeferredDiscoveryMap(?: focusKey=\{(?:location|area)\})? items=\{items\} tone=\{world\} autoLoad onClose=/);
  assert.match(attractionResults, /<DeferredDiscoveryMap(?: focusKey=\{(?:location|area)\})? items=\{resultItems\} tone="activities" autoLoad onClose=/);
  for (const source of [hourlyResults, worldResults, attractionResults, searchResults, eventResults]) assert.match(source, /results-map-control/);
  assert.match(styles, /\.mobile-map-fab \{/);
  assert.match(styles, /bottom: calc\(18px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(styles, /min-height: 44px !important/);
  assert.match(styles, /\.mobile-map-fab\.active \{ display: none; \}/);
  assert.match(styles, /body:has\(\.filter-panel\.open\) \.world-dock/);
  assert.match(styles, /left: 50%/);
  assert.match(styles, /transform: translateX\(-50%\)/);
  assert.match(styles, /body:has\(\.map-results-experience\) \.mobile-map-fab/);
  assert.match(styles, /body:has\(\.map-results-experience\) \.smart-concierge/);
  assert.match(mapSource, /map-results-experience/);
  assert.doesNotMatch(mapSource, /map-results-side|map-results-list/);
  assert.match(mapSource, /setSelectedId\(id\)/);
});

test("map markers use the rich synchronized place card instead of legacy text tooltips", async () => {
  const [source, styles] = await Promise.all([
    readMapImplementation(),
    readEffectiveWorldCss(),
  ]);
  assert.doesNotMatch(source, /bindTooltip/);
  assert.doesNotMatch(styles, /\.vii-map-tooltip/);
  assert.doesNotMatch(source, /\.on\("mouseover", \(\) => setSelectedId/);
  assert.doesNotMatch(source, /\.on\("focus", \(\) => setSelectedId/);
  assert.doesNotMatch(source, /title: entry\.name|title: clustered \?/);
  assert.match(source, /marker\.on\("click", \(event\) => \{[\s\S]*selectPlace\(place\.id\)/);
  assert.match(source, /const initialSelectedId = single \?/);
  assert.match(source, /tile\.openstreetmap\.org/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /map-selection-card__media/);
  assert.match(source, /map-selection-card__body/);
  assert.match(source, /map-selection-card__close/);
  assert.match(source, /View details/);
  assert.match(source, /Voir les détails/);
  assert.match(styles, /\.map-selection-card \{ position: absolute/);
  assert.match(styles, /grid-template-rows: 178px auto/);
  assert.match(styles, /backdrop-filter: blur\(20px\)/);
  assert.match(styles, /-webkit-line-clamp: 2/);
  assert.match(styles, /\.map-selection-card__close[^}]*width: 40px[^}]*height: 40px/);
  assert.match(styles, /grid-template-columns: 112px minmax\(0,1fr\)/);
  assert.doesNotMatch(styles, /\.map-selection-card strong[^}]*white-space: nowrap/);
});

test("shared map markers use modern icon markers and visible active list controls", async () => {
  const mapSource = await readMapImplementation();
  const worldSwitcherSource = await readFile("app/components/world-switcher.tsx", "utf8");
  const css = await readFile("app/globals.css", "utf8");
  assert.match(mapSource, /function markerIcon\(tone: MapTone\)/);
  assert.match(mapSource, /vii-map-marker__icon/);
  assert.match(mapSource, /const markerContent = clustered[\s\S]+vii-map-marker__icon[\s\S]+vii-map-marker__label/);
  assert.match(mapSource, /m3\.5 10\.6 8\.5-6\.8 8\.5 6\.8/);
  assert.match(worldSwitcherSource, /M8\.6 14\.8c\.9 1\.1 2 1\.6 3\.4 1\.6s2\.5-\.5 3\.4-1\.6/);
  assert.match(mapSource, /M12 20\.5c4\.3-2\.3/);
  assert.match(mapSource, /M12 5\.2c\.7 3\.6/);
  assert.match(mapSource, /M12 7\.3v5l3\.3 2/);
  assert.doesNotMatch(mapSource, /<b>\$\{/);
  assert.match(css, /\.listing-map-shell[^}]+font-family:\s*Rubik, Heebo, Assistant, Arial, sans-serif/);
  assert.match(css, /\.map-button\.active[^}]+color:\s*#fff\s*!important/);
  assert.match(css, /\.map-button\.active \.map-button__desktop-label/);
  assert.match(css, /\.vii-map-marker-wrap\.is-icon \.vii-map-marker/);
  assert.match(css, /\.vii-map-marker-wrap\.is-text:not\(\.is-cluster\) \.vii-map-marker[^}]+grid-template-columns:\s*20px auto/);
  assert.match(css, /\.vii-map-marker-wrap\.is-text:not\(\.is-cluster\) \.vii-map-marker__icon svg[^}]+width:\s*18px/);
  assert.match(css, /\.vii-map-marker__icon svg[^}]+stroke-width:\s*1\.75/);
  assert.match(css, /\.vii-map-marker-wrap:not\(\.is-cluster\)\.is-active \.vii-map-marker[\s\S]+background: #0b5964/);
  assert.match(css, /\.vii-map-marker-wrap\.is-cluster \.vii-map-marker[\s\S]+#087e8b[\s\S]+#168fbd/);
});

test("spa booking uses only the supplier handoff while other discovery stays in VII", async () => {
  const responses = await Promise.all([
    render("/discover/place/spa-6"),
    render("/discover/place/hourly-1915"),
    render("/business?id=vacation-1"),
    render("/events/place/event-2"),
  ]);
  const [spaPage, ...otherPages] = await Promise.all(responses.map((response) => response.text()));
  const pages = [spaPage, ...otherPages].join("\n");
  assert.match(spaPage, /בדיקת זמינות והזמנה/);
  assert.doesNotMatch(spaPage, /detail-sticky-dock__phone|aria-label="חיוג להזמנה אצל/);
  assert.match(otherPages[0], /detail-sticky-dock__phone/);
  const spaSource = await readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8");
  assert.match(spaSource, /<SpaBookingDialog bookingUrl=\{selectedBooking\.url\}/);
  assert.match(spaSource, /onClick=\{\(\) => onBook\(pack\)\}/);
  assert.match(spaSource, /spa-booking-dialog|<iframe/);
  assert.doesNotMatch(otherPages.join("\n").replaceAll('href="https://www.spaplus.co.il/club/?src=vii"', ""), /href=["'][^"']*(?:roomsvip\.com|spaplus\.co\.il)/i);
  assert.doesNotMatch(pages, /פתיחה במפה מלאה/);
  assert.match(pages, /בדיקת זמינות מול המקום/);
  assert.match(pages, /מגדילים, מקטינים ומזיזים את המפה כאן בעמוד/);
});

test("gift cards, corporate experiences and MASU form one internal journey", async () => {
  const [giftResponse, corporate, masuResponse, homeResponse, sitemap, worldData, businessSource, eventSource, discoverySource, translations] = await Promise.all([
    render("/gift-card"),
    renderWithCorporateEnabled(),
    render("/discover/place/masu-home-wellness"),
    render("/"),
    readSitemapDocuments(),
    Promise.resolve(readWorldDataSource()),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n/translations.generated.json", import.meta.url), "utf8"),
  ]);
  const [giftHtml, masuHtml, homeHtml] = await Promise.all([
    giftResponse.text(), masuResponse.text(), homeResponse.text(),
  ]);
  const corporateHtml = corporate.html;
  const sitemapXml = sitemap.documents.map((document) => document.xml).join("\n");
  assert.equal(giftResponse.status, 307);
  assert.equal(giftHtml, "");
  assert.equal(corporate.status, 200);
  assert.match(corporateHtml, /כל מה שצריך כדי לעשות טוב לאנשים שלכם/);
  assert.match(corporateHtml, /למנהלות רווחה, משאבי אנוש ומועדוני צרכנות/);
  assert.match(corporateHtml, /מועדוני צרכנות וארגונים/);
  assert.match(corporateHtml, /חבילות מלאות שקל להתחיל מהן/);
  assert.match(corporateHtml, /ללא אשראי וללא התחייבות/);
  assert.match(masuHtml, /מאסו/);
  assert.match(masuHtml, /עיסוי עד הבית/);
  assert.match(masuHtml, /href=["']https:\/\/masu\.co\.il\/partners\/\?page=product&amp;lang=he["']/i);
  assert.match(masuHtml, /href=["']https:\/\/masu\.co\.il\/partners\/\?page=skincare&amp;lang=he["']/i);
  assert.match(masuHtml, /href=["']https:\/\/masu\.co\.il\/your-office-massage\/["']/i);
  assert.match(masuHtml, /href=["']https:\/\/masu\.co\.il\/your-pamper-party\/["']/i);
  assert.match(masuHtml, /target=["']_blank["']/i);
  assert.match(masuHtml, /rel=["']noopener noreferrer["']/i);
  for (const html of [corporateHtml]) {
    assert.match(html, /href=["']\/discover\/place\/masu-home-wellness["']/i);
    assert.match(html, />כניסה<\/a>/);
    assert.doesNotMatch(html, /href=["']https:\/\/masu\.co\.il/i);
  }
  assert.match(homeHtml, /masu-experience--stay/);
  assert.doesNotMatch(sitemapXml, /\/gift-card</);
  assert.doesNotMatch(sitemapXml, /\/corporate</);
  assert.equal(corporate.sitemapStatus, 200);
  assert.match(corporate.sitemap, /\/corporate</);
  assert.match(sitemapXml, /masu-home-wellness/);
  assert.match(worldData, /id: "masu-home-wellness"/);
  assert.doesNotMatch(worldData, /id: "masu-home-wellness"[^\n]*rating:/);
  assert.match(businessSource, /property-provider-strip/);
  assert.match(businessSource, /providers\.map\(\(item\) => <DiscoveryCard key=\{item\.id\} item=\{item\}/);
  assert.match(eventSource, /eventProviders\.map/);
  assert.doesNotMatch(eventSource, /<MasuExperience context="event"/);
  assert.match(discoverySource, /<MasuExperience context=/);
  const dictionaries = JSON.parse(translations);
  for (const language of ["en", "ru", "fr"]) {
    assert.ok(dictionaries[language]["גיפט קארד אחד."]);
    assert.ok(dictionaries[language]["מאסו לעובדים ולארגונים"]);
  }
});

test("gift card mobile flow keeps the preview first and collapses long form sections", async () => {
  const pageSource = await readFile(new URL("../app/gift-card/page.tsx", import.meta.url), "utf8");
  const builderSource = await readFile(new URL("../app/gift-card/gift-card-builder.tsx", import.meta.url), "utf8");
  const css = await readEffectiveWorldCss();
  assert.ok(pageSource.indexOf('id="gift-builder"') < pageSource.indexOf('className="section shell gift-worlds"'));
  assert.match(builderSource, /activeFormSection/);
  assert.match(builderSource, /gift-form-panel__body/);
  assert.match(css, /\.gift-builder__preview \{ order: -1; display: grid; position: sticky;/);
  assert.match(css, /\.gift-form-panel__body \{ display: none;/);
  assert.match(css, /\.gift-form-panel\.active \.gift-form-panel__body \{ display: grid;/);
  assert.match(css, /\.gift-worlds > div:last-child \{ display: flex;[^}]*overflow-x: auto;/s);
});

test("checkout journeys include legal consent and requests without card collection", async () => {
  const [giftResponse, bookingResponse, giftSource, bookingSource] = await Promise.all([
    render("/gift-card"),
    render("/booking"),
    readFile(new URL("../app/gift-card/gift-card-builder.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/booking/client-page.tsx", import.meta.url), "utf8"),
  ]);
  const [giftHtml, bookingHtml] = await Promise.all([giftResponse.text(), bookingResponse.text()]);
  assert.equal(giftResponse.status, 307);
  assert.equal(giftHtml, "");
  assert.doesNotMatch(giftSource, /type="date"/);
  assert.doesNotMatch(giftSource, /type="time"/);
  assert.match(giftSource, /gift-schedule-picker/);
  assert.match(giftSource, /gift-voucher/);
  assert.match(giftSource, /gift-notification-previews/);
  assert.doesNotMatch(giftSource, /<DemoPaymentFields/);
  assert.doesNotMatch(bookingSource, /DemoPaymentFields/);
  assert.doesNotMatch(bookingHtml, /demo-payment/);
  assert.match(bookingSource, /שליחת בקשת הזמנה/);
  assert.doesNotMatch(giftSource, /4242 4242 4242 4242/);
  assert.doesNotMatch(bookingSource, /demoCardNumber/);
  assert.doesNotMatch(giftSource, /demoCardNumber\s*:/);
  assert.doesNotMatch(bookingSource, /demoCardNumber\s*:/);
  for (const source of [giftSource, bookingSource]) {
    assert.match(source, /href="\/legal\/terms"/);
    assert.match(source, /href="\/legal\/privacy"/);
    assert.match(source, /legal-consent/);
  }
});

test("attraction booking follows the supplier conversion mode", async () => {
  const response = await render("/discover/place/kfar-blum-kayaks");
  const html = await response.text();
  assert.equal(response.status, 307);
  assert.equal(html, "");
});

test("lead proxy handles bot submissions locally without contacting the lead system", async () => {
  const response = await render("/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ honey: "bot", submissionId: "qa", name: "qa", phone: "000", privacyAccepted: true }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
});

test("keeps calendar contexts, real listing ids and maps", async () => {
  const [calendar, searchBox, business, detailDock, sleeping, unitDetails, search, eventsPage, eventSearch, eventPlace, data, worldData, worldSwitcher, map, homeShowcase, magazineData, magazinePage, articlePage, styles] = await Promise.all([
    readFile(new URL("../app/calendar-demo.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/search-box.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/detail-sticky-dock.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/sleeping-arrangements.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/unit-details-dialog.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/site-data.ts", import.meta.url), "utf8"),
    Promise.resolve(readWorldDataSource()),
    readFile(new URL("../app/components/world-switcher.tsx", import.meta.url), "utf8"),
    readMapImplementation(),
    readFile(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/magazine-data.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/guides/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/guides/article/client-page.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(calendar, /mode === "home"/);
  assert.match(calendar, /mode === "business"/);
  assert.match(searchBox, /mode="home"/);
  assert.match(business, /businessKind=\{property\.scenario\}/);
  assert.match(business, /<DetailStickyDock/);
  assert.doesNotMatch(business, /sticky-property-search/);
  assert.match(detailDock, /onlineHref/);
  assert.match(detailDock, /phone/);
  assert.match(detailDock, /ניווט בתוך עמוד המקום/);
  assert.match(business, /initialSlug/);
  assert.doesNotMatch(business, /URLSearchParams\(location\.search\)/);
  assert.match(search, /setPool/);
  assert.match(eventSearch, /setEventType/);
  assert.doesNotMatch(data, /liveUrl|href[^\n]+https:\/\/www\.vii\.co\.il\//);
  assert.match(business, /property\.roomOptions\.map/);
  assert.match(business, /סוויטות ויחידות/);
  assert.match(business, /property\.sleepingArrangements/);
  assert.doesNotMatch(business, /property\.roomOptions\?\.length && !property\.sleepingArrangements/);
  assert.match(business, /room-card__facts/);
  assert.match(business, /className="room-card__more"/);
    assert.match(business, />\{translate\("כל פרטי היחידה"\)\}<\/button>/);
  assert.match(business, /<SleepingArrangements/);
  assert.match(unitDetails, /לכל תמונות היחידה/);
  assert.match(unitDetails, /translate\("עד"\)\} \{room\.guests\} \{translate\("אורחים"\)/);
  assert.doesNotMatch(business, /www\.vii\.co\.il/);
  assert.doesNotMatch(eventPlace, /www\.vii\.co\.il/);
  assert.doesNotMatch(business, /לכל פרטי המקום|לצפייה בעמוד המקור/);
  assert.doesNotMatch(eventPlace, /מעבר לעמוד המקור|צפייה בפרטים באתר הקיים/);
  const legalPages = (await Promise.all([
    readFile(new URL("../app/legal/cancellation/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/legal/privacy/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/legal/terms/page.tsx", import.meta.url), "utf8"),
  ])).join("\n");
  assert.doesNotMatch(legalPages, /href=["']https:\/\/www\.vii\.co\.il/);
  assert.match(sleeping, /איפה ישנים\?/);
  assert.match(sleeping, /כל כרטיס מייצג חדר שינה ולא יחידת אירוח/);
  assert.match(sleeping, /alt=\{`\$\{arrangement\.name\} ב\$\{placeName\}`\}/);
  assert.match(business, /translate\("מה יש בסביבה של"\).*\{localizedPropertyName\}\?/);
  assert.match(business, /complementaryInventory/);
  assert.match(business, /nearbyRecommendations/);
  assert.match(eventPlace, /ספקים שיכולים להשלים את החגיגה/);
  assert.doesNotMatch(eventPlace, /המחיר, הזמינות והתנאים יאושרו ישירות מול הספק לפני ההזמנה/);
  assert.match(business, /bookingQuery/);
  assert.match(business, /world: activeWorld/);
  assert.match(business, /initialFrom/);
  assert.match(business, /FloatingContactActions/);
  assert.match(business, /<WhatsAppLeadButton/);
  assert.doesNotMatch(business, /wa\.me/);
  assert.match(business, /booking-summary/);
  const vacationHub = await readFile(new URL("../app/components/vacation-booking-hub.tsx", import.meta.url), "utf8");
  assert.match(vacationHub, /buttonLabel=\{bookingEnabled \? "בדיקת זמינות" : "פנייה להזמנה"\}/);
  assert.match(business, /<FavoriteButton compact className="property-gallery__favorite"/);
  assert.match(eventPlace, /<FavoriteButton[^>]*className="discovery-detail__favorite(?: [^"]*)?"/);
  assert.match(styles, /\.universal-favorite\.is-saved/);
  assert.match(worldData, /spaPlaces: DiscoveryItem\[\] = spaPlacesFromSites\(spaPlusSites\)/);
  assert.match(worldData, /hourlyPlaces: DiscoveryItem\[\] = hourlyPlacesFromCatalog\(hourlyCatalog\.places\)/);
  assert.match(worldSwitcher, /בחירת עולם/);
  assert.match(worldSwitcher, /מה מחפשים\?/);
  assert.match(worldSwitcher, /aria-current/);
  assert.match(worldSwitcher, /primaryWorlds = \["vacation", "spa", "events", "hourly"\]/);
  assert.match(worldSwitcher, /search-world-tabs__more/);
  assert.match(calendar, /id: "month", label: ".+", nights: 30/);
  assert.match(calendar, /aria-pressed/);
  assert.match(styles, /\.flexible-section/);
  assert.match(searchBox, /SearchWorldTabs/);
  assert.match(searchBox, /בחרו כמות משתתפים/);
  assert.doesNotMatch(searchBox, /mode === "events" \? 40/);
  assert.match(eventsPage, /<SearchBox mode="events" compact showWorlds worldEntrySlot \/>/);
  assert.match(map, /tile\.openstreetmap\.org/);
  assert.match(map, /World_Imagery/);
  assert.match(map, /map-preview-image/);
  assert.match(map, /if \(!enabled\)/);
  assert.match(map, /autoLoad/);
  assert.match(search, /<DeferredListingMap(?: focusKey=\{area\})? listings=\{resultSet\} initialListings=\{resultSet\} autoLoad/);
  assert.match(search, /onVisibleCountChange=\{setVisibleMapCount\}/);
  assert.doesNotMatch(search, /מתוך \$\{properties\.length\}/);
  assert.match(map, /listing\.bedrooms/);
  assert.match(map, /validMapPrice\(listing\.price\)/);
  assert.match(map, /priceById\?\.\[listing\.slug\]/);
  assert.match(data, /readVerifiedCount\(item\.location/);
  assert.match(search, /האזור שמוצג במפה/);
  assert.match(eventSearch, /mode="events" autoLoad/);
  assert.match(eventSearch, /const \[guests, setGuests\] = useState\(/);
  assert.match(eventSearch, /initialGuests/);
  assert.match(eventSearch, /matchesEventAttendance\(place, guests\)/);
  assert.match(eventPlace, /startEventWhatsAppInquiry\(/);
  const inquiryHelper = await readFile(new URL('../app/lib/event-whatsapp-inquiry.ts', import.meta.url), 'utf8');
  assert.match(inquiryHelper, /purpose: 'whatsapp_enquiry'/);
  assert.match(inquiryHelper, /https:\/\/wa\.me\//);
  assert.doesNotMatch(eventPlace, /purpose:\s*["']booking["']/);
  assert.match(eventPlace, /privacyAccepted/);
  assert.doesNotMatch(eventPlace, /defaultValue=\{Math\.min\(40/);
  assert.equal((magazineData.match(/slug: "/g) || []).length, 10);
  assert.equal((magazineData.match(/checklist: \[/g) || []).length, 10);
  assert.match(magazinePage, /vii-magazine-saved/);
  assert.match(magazinePage, /quizOptions/);
  assert.match(articlePage, /reading-progress/);
  assert.match(articlePage, /vii-magazine-checklist/);
  assert.match(homeShowcase, /<HomeLiveDeals deferUntilNearViewport preparedTabs=\{nearby\}/);
  assert.doesNotMatch(homeShowcase, /nightlyPrice/);
  assert.match(homeShowcase, /כל סיבה טובה הופכת כאן לאירוע/);
  assert.match(homeShowcase, /enabled\("spa"\) \? spaDeals/);
  assert.match(homeShowcase, /orderDiscoveryRail\(hourlyPlaces/);
  assert.match(homeShowcase, /featuredHourly = orderDiscoveryRail\(hourlyPlaces,[\s\S]*?id: item => item\.id[\s\S]*?seed: `\$\{documentSeed\}:home-hourly`/);
  assert.match(homeShowcase, /featuredHourly\.map/);
  assert.doesNotMatch(homeShowcase, /המחיר והזמינות הסופיים יאומתו/);
});

test("keeps every date dialog above the site header with a reachable close action", async () => {
  const [vacationCalendar, eventCalendar, spaCalendar, styles] = await Promise.all([
    readFile(new URL("../app/calendar-demo.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/event-date-picker.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/spa-date-picker.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);

  for (const calendar of [vacationCalendar, eventCalendar, spaCalendar]) {
    assert.match(calendar, /createPortal\(/);
    assert.match(calendar, /document\.body/);
    assert.match(calendar, /dialog-close/);
  }

  assert.match(styles, /\.calendar-overlay\s*\{[^}]*z-index:\s*10000/s);
  assert.match(styles, /\.calendar-dialog-header\s*\{[^}]*position:\s*sticky/s);
});

test("footer destinations and booking forms have real destinations", async () => {
  const [footer, form, contact, join, onboarding, cookieConsent] = await Promise.all([
    readFile(new URL("../app/components/site-footer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/lead-intake-form.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/contact/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/join/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/join/partner-onboarding.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/cookie-consent.tsx", import.meta.url), "utf8"),
  ]);
  for (const href of ["/search", "/events", "/spas", "/hourly", "/providers", "/trails", "/attractions", "/booking", "/guides", "/accessibility", "/legal/terms", "/legal/privacy", "/legal/cancellation"]) {
    assert.match(footer, new RegExp(href.replaceAll("/", "\\/")));
  }
  assert.match(footer, /href=\{`\/join\/\$\{variant\}#\$\{joinTarget\}`\}/);
  assert.match(form, /const endpoint = "\/api\/leads\/"/);
  const leadRoute = await readFile(new URL("../app/api/leads/route.ts", import.meta.url), "utf8");
  assert.match(leadRoute, /https:\/\/app\.spaplus\.co\/api\/integrations\/vii-leads/);
  assert.match(leadRoute, /sourceSite: "vii\.co\.il"/);
  assert.match(form, /privacyAccepted/);
  assert.match(form, /crypto\.randomUUID\(\)/);
  assert.match(form, /state === "success"/);
  assert.match(contact, /permanentRedirect\(localizedPath\("\/join", language\)\)/);
  assert.match(form, /type Purpose = "join" \| "booking" \| "accessibility"/);
  assert.match(join, /PartnerOnboarding/);
  assert.match(onboarding, /LeadIntakeForm purpose="join"/);
  assert.match(onboarding, /מחירון ודרך הצטרפות לפי תחום/);
  assert.match(onboarding, /התחייבות שנתית משתלמת משמעותית/);
  assert.match(form, /רישום ראשוני והעברה לנציג מומחה/);
  assert.match(onboarding, /fixedWorld="providers"/);
  assert.doesNotMatch(onboarding, /DemoPaymentFields/);
  assert.match(onboarding, /אישור ושליחת הבקשה/);
  assert.match(onboarding, /selectedPackage=\{selectionLabel\}/);
  assert.match(cookieConsent, /SETTINGS_HASH = "#privacy-settings"/);
  assert.match(cookieConsent, /window\.addEventListener\("hashchange", openFromHash\)/);
  assert.match(cookieConsent, /href=\{SETTINGS_HASH\}/);
});

test("independent trails are sourced, filterable and connected to stays", async () => {
  const [data, listing, detail, activities, home, homepage, business, header, footer, styles] = await Promise.all([
    readFile(new URL("../app/data/trail-data.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/trails/trails-explorer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/trails/[slug]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/activities/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/site-header.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/site-footer.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.equal((data.match(/officialSource: "https:\/\/www\.parks\.org\.il\//g) || []).length, 36);
  assert.equal((data.match(/sourceName: "רשות הטבע והגנים"/g) || []).length, 36);
  assert.equal((data.match(/difficulty: "/g) || []).length, 56);
  assert.equal((data.match(/duration: "/g) || []).length, 56);
  assert.equal((data.match(/safety: \[/g) || []).length, 31);
  assert.match(listing, /סינון מסלולי טיול/);
  assert.match(listing, /setSelectedDifficulties/);
  assert.match(listing, /setSelectedNatures/);
  assert.match(detail, /המידע אינו אישור שהמסלול פתוח כרגע/);
  assert.match(detail, /sourceName/);
  assert.doesNotMatch(detail, /נקודת התחלה לחיפוש במפה/);
  assert.match(detail, /href=\{trail\.officialSource\}/);
  assert.match(activities, /מסלולי טיול עצמאיים/);
  assert.match(activities, /אטרקציות בתשלום/);
  assert.match(home, /מסלולים ליד החופשה/);
  assert.match(home, /enabled\("spa"\) \? spaDeals/);
  assert.match(home, /חדרים לכמה שעות/);
  assert.ok(homepage.indexOf("<HomeTrails />") > homepage.indexOf("רעיונות שממשיכים את החופשה"));
  assert.match(business, /nearbyTrails/);
  assert.match(business, /מסלולים באזור/);
  assert.match(header, /publicWorldNavigation\.map/);
  assert.match(header, /<SearchBox mode=\{searchMode\} forceExpanded showWorlds initialLocation=\{searchDestination\} onEditorClose=\{closeSearch\} \/>/);
  assert.match(footer, /\["trails", "מסלולי טיולים", "\/trails"\]/);
  assert.match(styles, /\.trail-filters/);
  assert.match(styles, /\.trail-detail__layout/);
});

test("all trail guides render as public pages", async () => {
  const slugs = ["snir-hatzbani", "banias-middle", "el-al-waterfalls", "tel-dan-short", "ein-afek-wetland", "dor-habonim-coast", "jordan-river-bridges", "har-kfir", "tzur-natan", "ein-prat", "nahal-masor", "mamshit-stream", "nahal-sfunim"];
  for (const slug of slugs) {
    const response = await render(`/trails/${slug}`);
    assert.equal(response.status, 200, slug);
    const html = await response.text();
    assert.match(html, /מקור המידע שנבדק/, slug);
    assert.doesNotMatch(html, /נקודת התחלה לחיפוש במפה/, slug);
    assert.match(html, /פתיחה במפה/, slug);
    assert.match(html, /ממשיכים לטייל/, slug);
    assert.match(html, /application\/ld\+json/, slug);
  }
});

test("includes the accessibility system and honest place disclosures", async () => {
  const [widget, statement, data, listing, header, footer, propertyCard, searchPage, business, eventSearch, eventPlace, discoveryCard, discoveryPlace, styles] = await Promise.all([
    readFile(new URL("../app/components/accessibility-widget.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/accessibility/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/accessibility-data.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/listing-accessibility.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/site-header.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/site-footer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/property-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/discovery-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);

  assert.match(widget, /vii-accessibility-settings/);
  assert.match(widget, /aria-modal="true"/);
  assert.match(widget, /event\.key === "Escape"/);
  assert.match(widget, /a11y-high-contrast/);
  assert.match(widget, /a11y-pause-motion/);
  assert.match(widget, /a11y-visible-focus/);
  assert.match(statement, /תקן הישראלי 5568/);
  assert.match(statement, /WCAG 2\.0/);
  assert.match(statement, /ספא פלוס אתרים בע״מ, ח\.פ\. 514301837/);
  assert.match(statement, /href="tel:036338080"/);
  assert.match(statement, /href="mailto:spaplus100@gmail\.com"/);
  assert.match(statement, /פרטי רכז הנגישות טרם נמסרו/);
  assert.match(statement, /נמצאת בתהליך השלמה/);
  assert.match(data, /VERIFIED_ACCESSIBILITY_FEATURE = "נגישות לנכים"/);
  assert.match(data, /hasVerifiedAccessibilityFeature/);
  assert.match(data, /return null/);
  assert.doesNotMatch(data, /status: "unknown"/);
  assert.doesNotMatch(data, /מידע הנגישות טרם אומת/);
  assert.match(listing, /נגישות במקום/);
  assert.match(listing, /if \(!information\) return null/);
  assert.match(header, /<AccessibilityWidget placement="menu" label=\{accessibilityLabel\} \/>/);
  assert.match(header, /<LanguageSwitcher compact/);
  assert.match(footer, /href="\/accessibility"/);
  assert.match(footer, /<AccessibilityWidget placement="footer" \/>/);
  assert.doesNotMatch(propertyCard, /ListingAccessibility/);
  assert.match(searchPage, /נגישות לנכים/);
  assert.match(business, /ListingAccessibility slug=\{property\.slug\} features=\{property\.features\}/);
  assert.doesNotMatch(eventSearch, /ListingAccessibility/);
  assert.match(eventSearch, /נגישות לנכים/);
  assert.match(eventPlace, /ListingAccessibility slug=\{place\.slug\} features=\{place\.features\}/);
  assert.doesNotMatch(discoveryCard, /ListingAccessibility/);
  assert.match(discoveryPlace, /ListingAccessibility slug=\{item\.id\} features=\{item\.features\}/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(styles, /accessibility-status-explainer/);
});

test("ships a favicon, four languages and no dependency on the retired site", async () => {
  const [layout, locale, localeRouting, translations, header, footer, data, worldData, styles, favicon] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n/locale-provider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n/locale-routing.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n/translations.generated.json", import.meta.url), "utf8"),
    readFile(new URL("../app/site-header.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/site-footer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/site-data.ts", import.meta.url), "utf8"),
    Promise.resolve(readWorldDataSource()),
    readEffectiveWorldCss(),
    readFile(new URL("../app/favicon.ico", import.meta.url)),
  ]);
  const dictionaries = JSON.parse(translations);
  assert.match(layout, /icons:\s*\{\s*icon:/);
  assert.equal(favicon.length > 0, true);
  assert.match(layout, /<LocaleProvider\s+initialLanguage=\{locale\}(?:\s|>)/);
  assert.match(localeRouting, /"he" \| "en" \| "ru" \| "fr"/);
  assert.match(locale, /document\.documentElement\.dir/);
  assert.equal(Object.keys(dictionaries.en).length >= 2000, true);
  assert.equal(Object.keys(dictionaries.ru).length >= 2000, true);
  assert.equal(Object.keys(dictionaries.fr).length >= 2000, true);
  assert.match(header, /<LanguageSwitcher compact/);
  assert.match(header, /<AccessibilityWidget placement="menu" label=\{accessibilityLabel\} \/>/);
  assert.match(header, /const advertiseHref = localizedPath\("\/join#join-pricing", language\)/);
  assert.match(header, /className="menu-panel__join" href=\{advertiseHref\}/);
  assert.doesNotMatch(header, /className="menu-panel__eyebrow"/);
  // Two placements are intentional: the new first row and the retained CTA.
  assert.equal((header.match(/href=\{advertiseHref\}/g) || []).length, 2);
  assert.equal((header.match(/translate\("פרסום באתר"\)/g) || []).length, 1);
  assert.equal((header.match(/translate\("פרסום והצטרפות לאתר"\)/g) || []).length, 1);
  assert.doesNotMatch(header, /הצטרפות כספק/);
  assert.match(styles, /\.menu-panel__main > a \{[^}]*border: 1px solid #d8e9eb/);
  assert.match(styles, /\.menu-panel__join \{[^}]*border: 2px solid/);
  assert.match(styles, /scroll-padding-bottom:\s*calc\(36px \+ env\(safe-area-inset-bottom/);
  assert.match(styles, /\.menu-panel \{ width: 100%; max-width: 100%;/);
  assert.doesNotMatch(footer, /<LanguageSwitcher/);
  assert.match(footer, /<AccessibilityWidget placement="footer" \/>/);
  assert.doesNotMatch([header, footer, worldData].join("\n"), /https:\/\/www\.vii\.co\.il/);
  assert.doesNotMatch(data, /href[^\n]+https:\/\/www\.vii\.co\.il/);
  const response = await render("/");
  const html = await response.text();
  assert.match(html, /vii-logo\.png/);
});

test("keeps each world cross-sell relevant to the page the visitor is viewing", async () => {
  const landing = await readFile(new URL("../app/components/world-landing.tsx", import.meta.url), "utf8");

  assert.match(landing, /hourly:[\s\S]*משהייה קצרה לחופשה או ליום של פינוק/);
  assert.match(landing, /spa:[\s\S]*הופכים את הטיפול ליום שלם/);
  assert.match(landing, /providers:[\s\S]*מוצאים מקום שמתאים לספק שבחרתם/);
  assert.doesNotMatch(landing, /בכל דף מקום יוצגו בהמשך/);
});

test("keeps the footer foundation fixed while adapting discovery links to each world and curated topic", async () => {
  const [footer, footerContext, shell, search, providers, trails] = await Promise.all([
    readFile(new URL("../app/components/site-footer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/footer-context.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/page-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/provider-results.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/trails/trails-explorer.tsx", import.meta.url), "utf8"),
  ]);

  for (const world of ["vacation", "events", "spa", "hourly", "providers", "activities"]) assert.match(footerContext, new RegExp(`${world}:`));
  assert.match(footer, /העולמות שלנו/);
  assert.match(footer, /מידע ושירות/);
  assert.match(footerContext, /בתי ספא לפי אזור/);
  assert.match(footerContext, /מקומות לאירועים לפי אזור/);
  assert.match(footerContext, /חדרים לפי שעה לפי אזור/);
  assert.match(footerContext, /סוויטות יוקרה לפי אזור/);
  assert.match(footerContext, /footerTopicForPropertyType/);
  assert.doesNotMatch(footerContext, /עולם הספא/);
  assert.doesNotMatch(footer, /LanguageSwitcher/);
  assert.match(footer, /AccessibilityWidget/);
  assert.match(shell, /<SiteFooter variant=\{variant\} topic=\{footerTopic\} \/>/);
  assert.match(search, /footerTopicForPropertyType\(selectedTypes\[0\] \|\| "הכל"\)/);
  assert.match(providers, /providerCategorySearchHref/);
  assert.match(trails, /searchParams\.get\("area"\)/);
});

test("ships the immersive media, review and concierge experiences", async () => {
  const [gallery, reviews, concierge, shell, business, eventPlace, discoveryPlace, trailPlace, home, data, styles] = await Promise.all([
    readFile(new URL("../app/components/gallery-experience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/guest-review-studio.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/smart-concierge.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/page-shell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/trails/[slug]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/site-data.ts", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(gallery, /המקום והמתקנים/);
  assert.match(gallery, /title=\{current\.label\}/);
  assert.match(gallery, /onSelectionChange/);
  assert.match(gallery, /alt="" title=\{item\.label\}/);
  assert.match(gallery, /יחידות האירוח/);
  assert.match(gallery, /חדרי השינה/);
  assert.match(gallery, /onPointerDown=\{startGesture\}/);
  assert.match(gallery, /onPointerUp=\{finishGesture\}/);
  assert.match(gallery, /<video controls playsInline/);
  assert.match(data, /אינו צילום וידאו רציף/);
  assert.match(reviews, /כל תוכן חדש עובר בדיקה לפני שהוא מוצג לציבור/);
  assert.match(reviews, /תגובות מטיילים על המסלול/);
  assert.match(reviews, /ממתינה לאישור/);
  assert.match(reviews, /צירוף אסמכתה לביקור/);
  assert.match(reviews, /אינו מוצג לגולשים אחרים/);
  assert.match(concierge, /נציג החופשה של וי/);
  assert.match(concierge, /serviceWhatsappNumber = "972542298986"/);
  assert.match(concierge, /conversationSummary/);
  assert.match(concierge, /useSiteLanguage/);
  assert.match(concierge, /smart-concierge__trigger-icon/);
  assert.match(concierge, /אירוע או חגיגה/);
  assert.match(concierge, /מעבר לוואטסאפ/);
  assert.doesNotMatch(concierge, /המחשה מקומית/);
  assert.doesNotMatch(shell, /<SmartConcierge/);
  assert.match(business, /<GalleryExperience/);
  assert.match(business, /<GuestReviewStudio/);
  assert.match(eventPlace, /<GalleryExperience/);
  assert.match(eventPlace, /<GuestReviewStudio/);
  assert.match(discoveryPlace, /<GuestReviewStudio/);
  assert.match(trailPlace, /subjectType="trail"/);
  assert.match(home, /featuredTours.length/);
  assert.match(home, /eligibleHomeTourProperties\(properties\)\.flatMap/);
  assert.doesNotMatch(home, /nightlyPrice|role="tablist"/);
  assert.doesNotMatch(styles, /story-gallery__progress/);
  assert.match(styles, /\.property-gallery \{ display: block; overflow: hidden; border-radius: 18px; background: #edf5f5; \}/);
  assert.match(styles, /\.property-gallery button\.property-gallery__image[^}]*display: none[^}]*aspect-ratio: 4 \/ 3/);
  assert.match(styles, /\.property-gallery button\.property-gallery__image\.is-active[^}]*display: block/);
  assert.match(styles, /\.property-gallery img \{ object-fit: cover; background: #edf5f5; \}/);
  assert.match(styles, /The mobile stage is separate from the desktop viewer/);
  assert.match(styles, /\.story-gallery__story,.story-gallery__grid \{ display: none !important; \}/);
  assert.match(styles, /\.story-gallery__mobile-stage \{ position: relative; display: block; width: 100%; min-height: 0; background: #02090c; \}/);
  assert.match(styles, /\.story-gallery__mobile-image \{ display: block; width: 100%; min-width: 0; height: auto; max-width: 100%; background: #02090c; object-fit: contain; filter: none !important; transform: none !important; \}/);
  assert.match(styles, /\.story-gallery__mobile-stage \.story-gallery__tap \{ top: 0; bottom: 0; width: 30%; height: auto; border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; transform: none; \}/);
  assert.doesNotMatch(styles, /\.property-gallery button \{ flex: 0 0 90%; height: 300px; scroll-snap-align: center; \}/);
  assert.match(styles, /\.smart-concierge__trigger \{ position: relative; width: 72px/);
  assert.match(styles, /smart-concierge__panel/);
});

test("publishes crawler guidance, answer-engine guidance and an RSS feed", async () => {
  const robots = await render("/robots.txt", { headers: { accept: "text/plain" } });
  const robotsText = await robots.text();
  assert.equal(robots.status, 200);
  assert.match(robotsText, /User-Agent: OAI-SearchBot/);
  assert.match(robotsText, /User-Agent: GPTBot/);
  assert.match(robotsText, /Sitemap: https:\/\/vii\.spaplus\.co\/sitemap\.xml/);
  assert.match(robotsText, /Disallow: \/favorites\//);

  const feed = await render("/feed.xml", { headers: { accept: "application/rss+xml" } });
  const feedText = await feed.text();
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type") ?? "", /application\/rss\+xml/);
  const feedItemCount = (feedText.match(/<item>/g) || []).length;
  const feedGuids = [...feedText.matchAll(/<guid[^>]*>(.*?)<\/guid>/g)].map((match) => match[1]);
  assert.ok(feedItemCount >= 46, `expected at least 46 RSS items, received ${feedItemCount}`);
  assert.equal(new Set(feedGuids).size, feedItemCount, "every RSS item must have a unique guid");

  const [llms, llmsFull, seo, sitemapSource, questions, key] = await Promise.all([
    readFile(new URL("../public/llms.txt", import.meta.url), "utf8"),
    readFile(new URL("../public/llms-full.txt", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/seo.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/sitemap-inventory.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/questions/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../public/e7daf03f62b014067d8e10bb84098faa444d71d61f0d851d32013a07fe2502d3.txt", import.meta.url), "utf8"),
  ]);
  assert.match(llms, /https:\/\/vii\.spaplus\.co\/questions\//);
  assert.match(llmsFull, /מידע שלא מופיע בפרטי המקום אינו נחשב מאומת/);
  assert.match(seo, /"@type": "BreadcrumbList"/);
  assert.match(seo, /"@type": "FAQPage"/);
  assert.match(seo, /"@type": "LodgingBusiness"/);
  assert.match(seo, /"@type": "EventVenue"/);
  assert.match(seo, /"@type": "TouristTrip"/);
  assert.doesNotMatch(seo, /numberOfAccommodationUnits/);
  assert.match(sitemapSource, /place\.indexable !== false/);
  assert.match(questions, /faqSchema\(allQuestions\)/);
  assert.equal(key.trim(), "e7daf03f62b014067d8e10bb84098faa444d71d61f0d851d32013a07fe2502d3");
});

test("the sitemap inventory is unique and a bounded sample from every family has complete crawlable HTML", async () => {
  const { documents } = await readSitemapDocuments();
  const urls = documents.flatMap(({ xml }) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].replaceAll("&amp;", "&")));
  assert.ok(urls.length >= 132);
  assert.equal(urls.some((url) => url.includes("party-time")), false);
  assert.equal(new Set(urls).size, urls.length);

  const sampled = documents.flatMap(({ xml }) => {
    const familyUrls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].replaceAll("&amp;", "&"));
    const step = Math.max(1, Math.ceil(familyUrls.length / 24));
    return familyUrls.filter((_, index) => index % step === 0 || index === familyUrls.length - 1);
  });
  for (const absolute of [...new Set(sampled)]) {
    const target = new URL(absolute);
    const response = await render(`${target.pathname}${target.search}`);
    const html = await withDeadline(response.text(), absolute);
    assert.equal(response.status, 200, absolute);
    assert.match(html, /<title>[^<]+<\/title>/, absolute);
    assert.match(html, /<meta name="description" content="[^"]+"\s*\/?>/, absolute);
    assert.match(html, /<link rel="canonical" href="https:\/\/vii\.spaplus\.co\/[^"]*"\s*\/?>/, absolute);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, absolute);
    assert.doesNotMatch(html, /<meta name="robots" content="noindex/, absolute);
    for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.doesNotThrow(() => JSON.parse(match[1]), absolute);
    }
  }
});

test("sitemap exposes reciprocal language alternatives without synthetic update dates", async () => {
  const { documents } = await readSitemapDocuments();
  const xml = documents.map((document) => document.xml).join("\n");
  assert.match(xml, /hreflang="he-IL" href="https:\/\/vii\.spaplus\.co\//);
  assert.match(xml, /hreflang="en" href="https:\/\/vii\.spaplus\.co\/en/);
  assert.match(xml, /hreflang="ru" href="https:\/\/vii\.spaplus\.co\/ru/);
  assert.match(xml, /hreflang="fr" href="https:\/\/vii\.spaplus\.co\/fr/);
  assert.match(xml, /hreflang="x-default" href="https:\/\/vii\.spaplus\.co\//);
  const core = documents.find((document) => document.path.includes("/sitemaps/core/"));
  assert.ok(core);
  assert.doesNotMatch(core.xml, /<lastmod>/);
});

test("key page types emit matching structured data and private pages stay out of the index", async () => {
  for (const [pathname, expectedTypes] of [
    ["/", ["Organization", "WebSite", "SearchAction"]],
    ["/search", ["CollectionPage", "ItemList", "BreadcrumbList"]],
    ["/spas", ["CollectionPage", "ItemList", "BreadcrumbList"]],
    ["/hourly", ["CollectionPage", "ItemList", "BreadcrumbList"]],
    ["/business?id=vacation-1", ["LodgingBusiness", "BreadcrumbList", "FAQPage"]],
    ["/events/place/event-2", ["EventVenue", "BreadcrumbList"]],
    ["/guides/private-event-checklist", ["Article", "BreadcrumbList"]],
    ["/trails/snir-hatzbani", ["Article", "TouristTrip", "BreadcrumbList"]],
    ["/questions", ["FAQPage", "BreadcrumbList"]],
  ]) {
    const response = await render(pathname);
    const html = await response.text();
    for (const expected of expectedTypes) assert.match(html, new RegExp(`\\"@type\\":\\"${expected}\\"`), `${pathname}: ${expected}`);
  }

  for (const pathname of ["/favorites", "/providers", "/handoff", "/booking"]) {
    const response = await render(pathname);
    assert.match(await response.text(), /<meta (?:name="robots" content="noindex|content="noindex" name="robots")/);
  }

  const notFound = await render("/release-qa-missing-page");
  const notFoundHtml = await notFound.text();
  assert.equal(notFound.status, 404);
  assert.equal((notFoundHtml.match(/<meta (?:name="robots" content="noindex|content="noindex" name="robots")/g) || []).length, 1);
  assert.doesNotMatch(notFoundHtml, /<meta (?:name="robots" content="index, follow|content="index, follow" name="robots")/);
});

test("every discovery card has stable media and every new world has a full detail page", async () => {
  const worldData = await Promise.resolve(readWorldDataSource());
  const itemLines = worldData.split("\n").filter((line) => line.includes("world:") && line.includes(" id: "));
  assert.equal(itemLines.length, 31);
  const spaCatalog = JSON.parse(await readFile(new URL("../app/data/spaplus-catalog.json", import.meta.url), "utf8"));
  assert.equal(spaCatalog.sites.length, 154);
  for (const line of itemLines) {
    assert.match(line, /image: "\/media\//);
    assert.doesNotMatch(line, /demo: true/);
  }

  for (const [pathname, expected, hasFaq = true] of [
    ["/discover/place/hourly-1915", /החדרים והמחירים/],
    ["/discover/place/spa-365", /חבילות הספא/, false],
    ["/discover/place/amit-mitrani-magic-man", /שירותים וחבילות להזמנה/],
    ["/discover/place/hagit-designed-events", /שירותים וחבילות להזמנה/],
    ["/discover/place/aae-event-design", /שירותים וחבילות להזמנה/],
    ["/discover/place/argaman-events", /שירותים וחבילות להזמנה/],
  ]) {
    const response = await render(pathname);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, expected);
    if (hasFaq) assert.match(html, /שאלות נפוצות/);
    assert.doesNotMatch(html, /פרופיל הדגמה/);
  }
});

test("attraction result cards use only approved photographic cover media", async () => {
  const [response, worldData, styles] = await Promise.all([
    render("/attractions"),
    Promise.resolve(readWorldDataSource()),
    readEffectiveWorldCss(),
  ]);
  const html = await response.text();
  assert.equal(response.status, 307);
  assert.equal(html, "");
  const approved = [
    "kfar-blum-kayaks-3.jpg",
    "hamat-gader-3.jpg",
    "luna-park-tel-aviv-3.jpg",
    "superland-3.webp",
    "tel-aviv-museum-4.jpg",
    "timna-park-2.jpg",
  ];
  for (const image of approved) {
    assert.match(worldData, new RegExp(image.replaceAll(".", "\\.")));
  }
  assert.match(styles, /\.attraction-grid/);
});

test("activities hub separates trails from paid attractions and every main trail area has six routes", async () => {
  const [hubResponse, trailsResponse, attractionsResponse, trailSource] = await Promise.all([
    render("/activities"),
    render("/trails"),
    render("/attractions"),
    readFile(new URL("../app/data/trail-data.ts", import.meta.url), "utf8"),
  ]);
  const [hubHtml, trailsHtml, attractionsHtml] = await Promise.all([hubResponse.text(), trailsResponse.text(), attractionsResponse.text()]);

  assert.equal(hubResponse.status, 307);
  assert.equal(attractionsResponse.status, 307);
  assert.equal(hubHtml, "");
  assert.equal(attractionsHtml, "");

  assert.equal(hubResponse.headers.get("location"), "http://localhost/trails");
  assert.match(trailsHtml, /"numberOfItems":56/);

  for (const area of ["צפון", "כנרת", "חיפה", "מרכז", "תל אביב", "דרום ונגב", "ירושלים", "אילת והסביבה"]) {
    const directCount = [...trailSource.matchAll(new RegExp(`mainArea: "${area}"`, "g"))].length;
    const mappedCount = [...trailSource.matchAll(new RegExp(`^\\s+"[^"]+": "${area}",$`, "gm"))].length;
    const count = directCount + mappedCount;
    assert.ok(count >= 6, `${area} source coverage`);
  }
});

test("world selection stays in the header and no longer competes with floating actions", async () => {
  const [css, worldSwitcher] = await Promise.all([
    readEffectiveWorldCss(),
    readFile(new URL("../app/components/world-switcher.tsx", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(css, /\.world-dock__backdrop/);
  assert.doesNotMatch(worldSwitcher, /className="world-dock__backdrop"/);
  assert.match(worldSwitcher, /document\.addEventListener\("click", closeOnOutsideClick\)/);
  assert.match(worldSwitcher, /rootRef\.current\?\.open && !rootRef\.current\.contains\(event\.target as Node\)/);
  assert.match(worldSwitcher, /event\.key !== "Escape"/);
  assert.match(css, /\/\* Compact world selector in the global header zone \*\/[\s\S]*\.header-actions \.world-dock \{[\s\S]*position: relative;[\s\S]*inset: auto !important;/);
  assert.match(css, /@media \(max-width: 960px\) \{[\s\S]*\.world-dock > summary \{[\s\S]*width: 44px;[\s\S]*border-radius: 50%;/);
});

test("every business depth template exposes an internal gallery", async () => {
  for (const [pathname, name] of [
    ["/business?id=vacation-1", "אחוזת דוריאל"],
    ["/events/place/event-2", "סטאר לופט"],
    ["/discover/place/spa-6", "ספא במלון דיוויד אינטרקונטיננטל תל אביב - THE SPA"],
    ["/discover/place/hourly-1915", "אסקייפ לאב"],
    ["/discover/place/masu-home-wellness", "מאסו"],
  ]) {
    const response = await render(pathname);
    const html = await response.text();
    assert.equal(response.status, 200, pathname);
    assert.match(html, new RegExp(`aria-label="פתיחת (?:גלריית|הגלריה של|תמונה \\d+ של) ${name}`), pathname);
  }

  const discoveryClient = await readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8");
  const [business, eventPlace] = await Promise.all([
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(discoveryClient, /<GalleryExperience/);
  assert.match(discoveryClient, /discovery-detail__gallery-launch/);
  assert.match(discoveryClient, /useGalleryDeepLink/);
  assert.match(business, /useGalleryDeepLink/);
  assert.match(eventPlace, /useGalleryDeepLink/);
});

test("gallery sharing uses a fragment and every meaningful gallery image has text", async () => {
  const [hook, business, eventPlace, discoveryPlace] = await Promise.all([
    readFile(new URL("../app/components/use-gallery-deep-link.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(hook, /#gallery=all&photo=2/);
  assert.match(hook, /window\.history\.replaceState/);
  assert.match(hook, /new URLSearchParams\(\{ gallery: tab, photo:/);
  assert.match(hook, /if \(topic\) params\.set\("topic", topic\)/);
  assert.match(hook, /url\.hash = params\.toString\(\)/);
  assert.match(hook, /url\.hash = ""/);
  assert.match(hook, /\[data-gallery-trigger\]/);
  const propertyGallery = await readFile(new URL("../app/components/property-gallery.tsx", import.meta.url), "utf8");
  assert.match(business, /<PropertyGallery/);
  assert.match(eventPlace, /<PropertyGallery/);
  for (const source of [business + propertyGallery, eventPlace + propertyGallery, discoveryPlace]) {
    assert.match(source, /title=\{/);
    assert.match(source, /openGallery(?:\(|\})/);
    assert.match(source, /data-gallery-trigger/);
  }
});

test("all authored image elements declare an intentional alt value", async () => {
  const { readdir, readFile: read } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  async function imageSources(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return imageSources(path);
      return entry.name.endsWith(".tsx") ? [path] : [];
    }));
    return nested.flat();
  }
  const sourceFiles = await imageSources(fileURLToPath(new URL("../app/", import.meta.url)));
  for (const sourceFile of sourceFiles) {
    const source = await read(sourceFile, "utf8");
    for (const image of source.matchAll(/<img\b[\s\S]*?>/g)) {
      assert.match(image[0], /\balt\s*=/, `missing alt in ${sourceFile.pathname}`);
    }
  }
});

test("indexable place schemas expose page-bound image metadata without invented dates", async () => {
  const seo = await readFile(new URL("../app/lib/seo.ts", import.meta.url), "utf8");

  assert.match(seo, /const MAX_PLACE_SCHEMA_IMAGES = 5/);
  assert.match(seo, /function imageObjects\(images: string\[\], subject: string, description: string\)/);
  assert.match(seo, /new Set\(images\.filter\(Boolean\)\)/);
  assert.match(seo, /\.slice\(0, MAX_PLACE_SCHEMA_IMAGES\)/);
  assert.match(seo, /"@type": "ImageObject"/);
  assert.match(seo, /contentUrl: absoluteUrl\(src\)/);
  assert.match(seo, /caption: name/);
  assert.match(seo, /image: imageObjects\(\[listing\.image, \.\.\.listing\.images\], listing\.name, listing\.description\)/);
  assert.match(seo, /image: imageObjects\(\[place\.image, \.\.\.place\.images\], place\.name, place\.description\)/);
  assert.match(seo, /image: imageObject\(item\.image, item\.name, item\.description\)/);
  assert.doesNotMatch(seo, /uploadDate: "2026-08-05"/);
  assert.doesNotMatch(seo, /dateModified: "2026-08-05"/);
});

test("content card images pair descriptive alt text with matching title metadata", async () => {
  const [propertyCard, business, discoveryCard, eventsSearch, previewGallery, eventResultCard] = await Promise.all([
    readFile(new URL("../app/components/property-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/discovery-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/preview-card-gallery.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/event-result-card.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(propertyCard, /alt=\{`\$\{localizedName\}, \$\{interfaceCopy\.image\} \$\{imageIndex \+ 1\}\/\$\{galleryImages\.length\}`\} title=\{`\$\{localizedName\}, \$\{interfaceCopy\.image\} \$\{imageIndex \+ 1\}\/\$\{galleryImages\.length\}`\}/);
  assert.match(business, /alt=\{`\$\{localizedRoomName\}, \$\{localizedPropertyName\}`\} title=\{`\$\{localizedRoomName\}, \$\{localizedPropertyName\}`\}/);
  assert.match(discoveryCard, /imageLabel=\{localizedName\}/);
  assert.doesNotMatch(discoveryCard, /image-context-label|Illustrative image|תמונת המחשה/);
  assert.match(eventsSearch, /EventResultCard/);
  assert.match(eventResultCard, /PreviewCardGallery/);
  assert.match(previewGallery, /alt=\{`\$\{name\}, \$\{copy\.image\} \$\{imageIndex \+ 1\}\/\$\{galleryImages\.length\}`\} title=\{imageLabel \|\| `\$\{name\}, \$\{copy\.image\} \$\{imageIndex \+ 1\}\/\$\{galleryImages\.length\}`\}/);
});

test("discovery depth pages expose only their visible verified FAQs as FAQPage data", async () => {
  const [spaResponse, hourlyResponse, discoveryPage] = await Promise.all([
    render("/discover/place/spa-6"),
    render("/discover/place/hourly-1915"),
    readFile(new URL("../app/discover/place/[id]/page.tsx", import.meta.url), "utf8"),
  ]);
  const [spaHtml, hourlyHtml] = await Promise.all([spaResponse.text(), hourlyResponse.text()]);

  assert.match(discoveryPage, /function itemFaq/);
  assert.match(discoveryPage, /getSpaDetails/);
  assert.match(discoveryPage, /getHourlyDetails/);
  assert.match(discoveryPage, /<StructuredData data=\{faqSchema\(itemFaq\(item, spaSite, hourlyPlace\)\)\}/);
  assert.doesNotMatch(spaHtml, /"@type":"FAQPage"/);
  assert.match(hourlyHtml, /"@type":"FAQPage"/);
});

test("translated structured data keeps entity URLs on the matching locale without relabeling media", async () => {
  const worker = await readFile(new URL("../worker/localized-html.ts", import.meta.url), "utf8");

  assert.match(worker, /function localizeStructuredUrl/);
  assert.match(worker, /url\.pathname = `\/\$\{locale\}\$\{basePath === "\/" \? "" : basePath\}`/);
  assert.match(worker, /\["@id", "mainEntityOfPage", "item", "urlTemplate"\]/);
  assert.match(worker, /\["Organization", "WebSite", "ImageObject"\]/);
  assert.match(worker, /assets\|media/);
});

test("spa results expose working place and amenity filters before the result list", async () => {
  const response = await render("/spas?location=כל%20הארץ");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /aria-label="סינון מתקדם לספא"/);
  for (const label of ["ספא בבית מלון", "ספא בוטיק או פרטי", "בריכה", "ג׳קוזי", "סאונה", "חדר כושר", "חבילה זוגית", "יום כיף", "חבילה עם ארוחה"]) {
    assert.match(html, new RegExp(label));
  }

  const source = await readFile(new URL("../app/components/world-map-results.tsx", import.meta.url), "utf8");
  assert.match(source, /const state = spaSearchStateFromValues\(undefined, spaAudience, selectedFilters\)[\s\S]*spaItemMatchesSearch\(item, state\)/);
  assert.match(source, /pricedSpaSearchItem\(item, audience, requestedMinPrice, requestedMaxPrice,\s*selectedFilters\.includes\("day-pass"\), selectedFilters\.includes\("meal"\), services\)/);
  assert.match(source, /<DeferredDiscoveryMap(?: focusKey=\{(?:location|area)\})? items=\{resultItems\} initialItems=\{resultItems\}/);
  assert.match(source, /onVisibleCountChange=\{setVisibleMapCount\}/);
  assert.match(source, /displayed\.map\(\(item\)/);
  assert.match(source, /spa-results__advanced-features/);

  const worldData = await Promise.resolve(readWorldDataSource());
  assert.match(worldData, /const coordinates = verifiedCoordinates \|\| spaAreaCoordinates\[site\.city\]/);
  assert.match(worldData, /const spaAreaCoordinates/);
  assert.match(worldData, /"חיפה": \{ lat: 32\.794, lng: 34\.989 \}/);
  assert.match(worldData, /"טבריה": \{ lat: 32\.794, lng: 35\.532 \}/);
  assert.match(worldData, /"ירושלים": \{ lat: 31\.778, lng: 35\.223 \}/);
  assert.match(worldData, /mapPrecision: verifiedCoordinates \? "exact" : coordinates \? "area" : undefined/);
});

test("provider pages demonstrate tracked WhatsApp and full-site booking modes", async () => {
  const [whatsappResponse, fullResponse, source, leadFlow, details, styles] = await Promise.all([
    render("/discover/place/maor-natan"),
    render("/discover/place/nissan-mukhtar"),
    readFile(new URL("../app/discover/place/client-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/whatsapp-lead-button.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/provider-details.ts", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  const [whatsappHtml, fullHtml] = await Promise.all([whatsappResponse.text(), fullResponse.text()]);

  assert.match(whatsappHtml, /<strong>הזמנה קצרה בוואטסאפ<\/strong>/);
  const directPhoneAnchor = whatsappHtml.match(/<a[^>]*class="[^"]*direct-phone-link[^\"]*"[^>]*href="tel:0507867711"[^>]*>[\s\S]*?<\/a>/)?.[0];
  assert.ok(directPhoneAnchor, "provider phone must be directly callable before hydration");
  assert.match(directPhoneAnchor, /<bdi dir="ltr" data-no-translate="true">050-786-7711<\/bdi>/);
  assert.doesNotMatch(whatsappHtml, /הצגת מספר/);
  assert.match(fullHtml, /התחלת הזמנה/);
  assert.match(fullHtml, /\/booking\?world=providers&amp;place=nissan-mukhtar/);
  assert.match(source, /<WhatsAppLeadButton/);
  assert.doesNotMatch(source, /https:\/\/wa\.me/);
  assert.match(leadFlow, /const destination = whatsappNumber\(businessPhone\)/);
  assert.match(leadFlow, /https:\/\/wa\.me\/\$\{destination\}\?text=/);
  assert.match(leadFlow, /role="dialog" aria-modal="true"/);
  assert.match(details, /"maor-natan":[\s\S]*bookingMode: "whatsapp"/);
  assert.match(details, /"nissan-mukhtar":[\s\S]*bookingMode: "full"/);
  assert.match(styles, /\.discovery-detail--providers \.provider-occasions \{ padding-block: 44px 40px; \}/);
  assert.match(styles, /\.discovery-detail--providers \.provider-process-section/);
});

test("all public sorting and filtering controls use the branded modern selector", async () => {
  const sourcePaths = [
    "../app/search/page.tsx",
    "../app/events/search/page.tsx",
    "../app/components/hourly-results.tsx",
    "../app/components/world-map-results.tsx",
    "../app/attractions/attractions-explorer.tsx",
    "../app/trails/trails-explorer.tsx",
    "../app/components/lead-intake-form.tsx",
    "../app/business/client-page.tsx",
    "../app/events/place/client-page.tsx",
  ];
  const sources = await Promise.all(sourcePaths.map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  for (const [index, source] of sources.entries()) {
    assert.doesNotMatch(source, /<select\b/, sourcePaths[index]);
  }

  const [component, styles] = await Promise.all([
    readFile(new URL("../app/components/modern-select.tsx", import.meta.url), "utf8"),
    readEffectiveWorldCss(),
  ]);
  assert.match(component, /aria-haspopup="listbox"/);
  assert.match(component, /role="option"/);
  assert.match(component, /event\.key === "Escape"/);
  assert.match(styles, /\.modern-select__menu/);
  assert.match(styles, /\.filter-panel input\[type="checkbox"\]:checked/);
});

test("mobile result filtering and sorting keep a compact entry and visible sort control", async () => {
  const [styles, vacationSearch, eventSearch] = await Promise.all([
    readEffectiveWorldCss(),
    readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(styles, /Mobile results use one compact app-style entry/);
  assert.match(styles, /\.results-toolbar\s*\{[^}]*display:\s*flex;[^}]*justify-content:\s*flex-start;[^}]*min-height:\s*52px;[^}]*height:\s*auto/s);
  assert.match(vacationSearch, /className="search-quick-filters"/);
  assert.match(vacationSearch, /className=\{activeFilters\.length \? "primary-filter active" : "primary-filter"\}/);
  assert.doesNotMatch(vacationSearch, /mobile-filter--compact/);
  assert.doesNotMatch(eventSearch, /mobile-filter--compact/);
  assert.match(styles, /\.results-toolbar__actions\s*\{[^}]*width:\s*auto;[^}]*min-width:\s*0;/s);
  assert.match(styles, /\.results-toolbar > \.results-toolbar__sort\s*\{[^}]*display:\s*grid;[^}]*width:\s*min\(100%, 420px\);/s);
  assert.match(styles, /\.filter-panel__mobile-sort\s*\{[^}]*display:\s*block;/s);
});

test("favorites span every world and bookings continue into the personal account", async () => {
  const favoriteButton = await readFile(new URL("../app/components/favorite-button.tsx", import.meta.url), "utf8");
  const savedItems = await readFile(new URL("../app/lib/saved-items.ts", import.meta.url), "utf8");
  const favoritesPage = await readFile(new URL("../app/favorites/page.tsx", import.meta.url), "utf8");
  const accountPage = await readFile(new URL("../app/account/page.tsx", import.meta.url), "utf8");
  const bookingPage = await readFile(new URL("../app/booking/client-page.tsx", import.meta.url), "utf8");
  const discoveryCard = await readFile(new URL("../app/components/discovery-card.tsx", import.meta.url), "utf8");
  const trailCard = await readFile(new URL("../app/components/trail-card.tsx", import.meta.url), "utf8");
  const eventSearch = `${await readFile(new URL("../app/events/search/page.tsx", import.meta.url), "utf8")}\n${await readFile(new URL("../app/components/event-result-card.tsx", import.meta.url), "utf8")}`;
  const corporatePage = await readFile(new URL("../app/corporate/page.tsx", import.meta.url), "utf8");

  for (const world of ["vacation", "events", "corporate", "spa", "hourly", "providers", "activities", "trails"]) assert.match(favoritesPage, new RegExp(`${world}:`));
  assert.match(savedItems, /vii-saved-items-v2/);
  assert.match(favoriteButton, /readSavedItems/);
  assert.match(discoveryCard, /FavoriteButton/);
  assert.match(trailCard, /FavoriteButton/);
  assert.match(eventSearch, /FavoriteButton/);
  assert.match(corporatePage, /world="corporate"/);
  assert.match(corporatePage, /href="\/corporate"/);
  assert.match(accountPage, /ההזמנות שלי/);
  assert.match(accountPage, /פריטים שאהבתי/);
  assert.match(bookingPage, /saveBooking/);
  assert.match(bookingPage, /לצפייה בהזמנות שלי/);
});

test("favorites empty-state navigation uses encoding-safe symbols", async () => {
  const styles = await readEffectiveWorldCss();
  const favoritesPage = await readFile(new URL("../app/favorites/page.tsx", import.meta.url), "utf8");
  assert.match(styles, /\.favorites-empty__link-arrow\s*\{/);
  assert.doesNotMatch(styles, /\.favorites-empty__links a::after/);
  assert.match(favoritesPage, /className="favorites-empty__link-arrow" aria-hidden="true"/);
  assert.match(favoritesPage, /language === "he" \? "\\u2190" : "\\u2192"/);
  for (const broken of ["ג†", "ג“", "גˆ’", "ג™¿", "ג€÷", "ג€¹", "ֲ·"]) {
    assert.doesNotMatch(`${styles}\n${favoritesPage}`, new RegExp(broken));
  }
});

test("favorites saved-count summary stays compact on mobile", async () => {
  const styles = await readEffectiveWorldCss();
  assert.match(styles, /\.favorites-hero aside strong\s*\{[^}]*width:\s*42px;[^}]*height:\s*42px;/s);
  assert.match(styles, /@media \(max-width:\s*640px\)[\s\S]*?\.favorites-hero aside\s*\{[^}]*width:\s*100%;[^}]*min-height:\s*70px;/);
  assert.match(styles, /@media \(max-width:\s*640px\)[\s\S]*?\.favorites-hero aside strong\s*\{[^}]*width:\s*38px;[^}]*height:\s*38px;/);
  assert.doesNotMatch(styles, /\.favorites-hero aside strong\s*\{[^}]*font-size:\s*2\.6rem/);
});

test("saved favorites normalize legacy routes to canonical detail pages", async () => {
  const savedItems = await readFile(new URL("../app/lib/saved-items.ts", import.meta.url), "utf8");
  const legacyDiscoveryRoute = await readFile(new URL("../app/discover/place/legacy-place-redirect.tsx", import.meta.url), "utf8");

  assert.match(savedItems, /canonicalSavedItemHref/);
  assert.match(savedItems, /return `\/discover\/place\/\$\{encodeURIComponent\(item\.id\)\}`/);
  assert.match(savedItems, /return `\/business\?id=\$\{encodeURIComponent\(item\.id\)\}`/);
  assert.match(savedItems, /if \(item\.world === "corporate"\) return "\/corporate"/);
  assert.match(savedItems, /`\/events\/place\/\$\{encodeURIComponent\(item\.id\)\}`/);
  assert.match(savedItems, /return `\/trails\/\$\{encodeURIComponent\(item\.id\)\}`/);
  assert.match(legacyDiscoveryRoute, /router\.replace\(`\/discover\/place\/\$\{encodeURIComponent\(item\.id\)\}`\)/);
});

test("business depth pages do not fill nearby sections with unverified places", async () => {
  const response = await render("/business?id=vacation-1");
  const html = await response.text();
  const discoveryCards = html.match(/class="discovery-card discovery-card--/g) || [];
  const trailData = await readFile(new URL("../app/data/trail-data.ts", import.meta.url), "utf8");
  const businessPage = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");

  assert.ok(discoveryCards.length > 0, "other relevant discovery sections remain visible");
  assert.match(businessPage, /localTrails\.length \?/);
  assert.match(trailData, /limit = 6/);
  assert.doesNotMatch(trailData, /\.\.\.exact, \.\.\.fallback, \.\.\.trails/);
  assert.match(businessPage, /nearbyTrails\(property\.area, property\.location, 6,/);
});

test("all depth recommendation sections stay full", async () => {
  const [discoveryResponse, trailResponse] = await Promise.all([
    render("/discover/place/spa-442"),
    render("/trails/snir-hatzbani"),
  ]);
  const [discoveryHtml, trailHtml] = await Promise.all([discoveryResponse.text(), trailResponse.text()]);
  const discoveryCards = discoveryHtml.match(/class="discovery-card discovery-card--/g) || [];
  const trailCards = trailHtml.match(/class="trail-card trail-card--compact"/g) || [];

  assert.ok(discoveryCards.length >= 6, `expected at least 6 related discoveries, received ${discoveryCards.length}`);
  assert.ok(trailCards.length >= 6, `expected at least 6 related trails, received ${trailCards.length}`);
});

test("unavailable vacation places and unavailable-image cards never reach public results", async () => {
  const [searchResponse, businessResponse, sitemapResponse, siteData] = await Promise.all([
    render("/search?location=%D7%90%D7%99%D7%9C%D7%AA&guests=4"),
    render("/business?id=ar-suites"),
    render("/sitemap.xml"),
    readFile(new URL("../app/data/site-data.ts", import.meta.url), "utf8"),
  ]);
  const [searchHtml, businessHtml, sitemapXml] = await Promise.all([
    searchResponse.text(),
    businessResponse.text(),
    sitemapResponse.text(),
  ]);

  assert.match(siteData, /slug: "ar-suites",\s*active: false/);
  assert.match(siteData, /unavailablePropertyImages/);
  const catalog = JSON.parse(await readFile(new URL("../app/data/sergey-public-catalog.json", import.meta.url)));
  assert.ok(catalog.places.filter((place) => place.world === "vacations").length >= 573);
  assert.ok(catalog.places.every((place) => place.image && place.images.length >= 1));
  assert.ok(!catalog.places.some((place) => place.slug === "ar-suites"));
  for (const output of [searchHtml, businessHtml, sitemapXml]) {
    assert.doesNotMatch(output, /c3a6274bfd08091a\.jpeg/);
    assert.doesNotMatch(output, /business\?id=ar-suites/);
  }
});

test("vacation results heading stays concise without a redundant status eyebrow", async () => {
  const source = await readFile(new URL("../app/search/page.tsx", import.meta.url), "utf8");
  const redundantEyebrow = "\u05de\u05e7\u05d5\u05de\u05d5\u05ea \u05e4\u05e2\u05d9\u05dc\u05d9\u05dd \u05e9\u05e0\u05d1\u05d3\u05e7\u05d5";

  assert.doesNotMatch(source, new RegExp(redundantEyebrow));
  assert.match(source, /<section className="results-heading">/);
  assert.match(source, /<h1>/);
  assert.match(source, /<p>/);
});

test("homepage keeps factual vacation discovery before spa without unsupported offers", async () => {
  const source = await readFile(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8");
  const recommended = source.indexOf("<HomeLiveDeals deferUntilNearViewport preparedTabs={nearby}");
  const discovery = source.indexOf('className="section home-vacation-discovery"');
  const spa = source.indexOf('enabled("spa") ? spaDeals');
  assert.ok(recommended >= 0 && discovery > recommended && spa > discovery);
  assert.match(source, /יעדים מומלצים לנופש/);
  assert.match(source, /href: "\/vacations\/north"/);
  assert.doesNotMatch(source, /\/vacations\/north\?guests=/);
  assert.doesNotMatch(source, /nightlyPrice|home-vacation-card--style/);
});

test("villa discovery uses a clean landing route and delayed navigation feedback", async () => {
  const [home, showcase, liveDeals, feedback] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/home-showcase.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/home-live-deals.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/global-action-feedback.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(home, /href=\{localizedPath\("\/search", language\)\}[^>]*data-global-feedback="true"/);
  assert.match(showcase, /<HomeLiveDeals deferUntilNearViewport preparedTabs=\{nearby\}/);
  assert.match(liveDeals, /const selectedDates = mode === "holidays" \? data\?\.deals\[0\] \?\? data\?\.dates : data\?\.dates/);
  assert.match(liveDeals, /const searchDates = clock && selectedDates && eligibleDealDate\(selectedDates.from, clock.now\) \? selectedDates : undefined/);
  assert.match(liveDeals, /new URLSearchParams\(\{ from: searchDates\.from, till: searchDates\.till, guests: String\(guests\), \.\.\.\(regionLabel \? \{ location: regionLabel \} : \{\}\) \}\)/);
  assert.match(liveDeals, /<Link href=\{localizedPath\(searchHref, language\)\}[^>]*>/);
  assert.match(feedback, /showIfStillWaiting\(element\.dataset\.loadingLabel[^,]*, 320\)/);
});

test("verified accommodation taxonomy renders a canonical landing and is included in the sitemap", async () => {
  const response = await render("/villas/center");
  assert.equal(response.status, 200);
  assert.match(await response.text(), /business\?id=vacation-\d+/);
  const sitemap = await (await render("/sitemaps/vacations/1.xml")).text();
  assert.match(sitemap, /<loc>[^<]*\/villas\/center<\/loc>/);
});

test("discovery rating and favorite controls use opposite logical corners", async () => {
  const styles = await readEffectiveWorldCss();
  assert.match(styles, /\.rating-badge \{ inset-inline-start: 14px;/);
  assert.match(styles, /\.discovery-card > \.universal-favorite[^\n]+inset-inline-end: 14px;/);
  assert.doesNotMatch(styles, /\.rating-badge \{ left: 14px;/);
});

test("mobile filters reserve their actions by hiding the floating concierge", async () => {
  const styles = await readEffectiveWorldCss();
  assert.match(styles, /body:has\(\.filter-panel\.open\) \.smart-concierge \{ display: none; \}/);
});

test("mobile maps fit filtered results tightly and wait for tiles before appearing", async () => {
  const map = await readMapImplementation();

  assert.match(map, /compactViewport \? \[22, 22\] : \[56, 56\]/);
  assert.match(map, /compactViewport \? 0\.04 : 0\.12/);
  assert.match(map, /compactViewport && map\.getZoom\(\) < 7/);
  assert.match(map, /data-map-ready=\{mapReady\}/);
  assert.match(map, /ref=\{mapElement\} className="listing-map"/);
  assert.match(map, /const initialSelectedId = single \? initialPlaceIds\?\.find/);
  assert.doesNotMatch(map, /mapReady \|\| autoLoad \? "is-ready"/);
});
