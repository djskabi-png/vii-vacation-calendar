import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sitemapSection } from "../app/lib/sitemap-inventory.ts";
import { publicSearchOpportunityAllowed, publishedOpportunityByPath } from "../app/lib/search-opportunities.ts";
import { legacyLandingSources, promotedLegacyTarget } from "../app/lib/legacy-landing-editorial.ts";
import { legacyVacationSearchPages } from "../app/lib/legacy-vacation-publication-copy.ts";
import { curatedVacationSearchPages } from "../app/data/curated-vacation-search-pages.ts";
import { curatedEventSearchPages } from "../app/data/curated-event-search-pages.ts";
import { legacyMissingSearchPages } from "../app/data/legacy-missing-search-pages.ts";
import legacyEventSearchPages from "../app/data/legacy-event-search-pages.json" with { type: "json" };
import launchReconciliation from "../app/data/legacy-launch-reconciliation.json" with { type: "json" };

const exported = JSON.parse(readFileSync(new URL("../project_knowledge/launch/legacy-search-pages-complete-merged-20261022.json", import.meta.url), "utf8"));
const publications = JSON.parse(readFileSync(new URL("../app/data/legacy-search-page-publications.json", import.meta.url), "utf8"));
const redirects = JSON.parse(readFileSync(new URL("../app/data/legacy-redirect-inventory.json", import.meta.url), "utf8"));
const opportunitySource = readFileSync(new URL("../app/lib/search-opportunities.ts", import.meta.url), "utf8");

test("migrated FAQ wrappers are removed from the public text and the editable copy", async () => {
  const slug = "israel-140303-c5ecf73b";
  const original = publications.pages.find(page => page.slug === slug);
  assert.ok(original.faq.some(({ answer }) => answer.includes("<span")));
  const page = await publishedOpportunityByPath("vacation", slug, "he");
  const editor = legacyLandingSources().find(source => source.key === `search.vacations.${slug}`);
  assert.equal(page.faq.length, original.faq.length);
  assert.equal(page.faq.some(({ answer }) => /<\/?(?:p|span)\b/i.test(answer)), false);
  assert.deepEqual(page.faq, JSON.parse(editor.attributes.legacyFaq));
});

test("every legacy sitemap search page has one unique published replacement", () => {
  assert.ok(exported.legacySearchUrlCount >= 2313);
  assert.equal(exported.rows.length, exported.legacySearchUrlCount);
  assert.ok(publications.count >= exported.legacySearchUrlCount - 2);
  assert.equal(publications.count, publications.pages.length);
  assert.equal(publications.aliases.length, 2);
  assert.ok(publications.count + publications.aliases.length >= exported.legacySearchUrlCount);
  assert.equal(new Set(publications.pages.map((page) => page.id)).size, publications.count);
  assert.equal(new Set(publications.pages.map((page) => page.canonicalPath)).size, publications.count);
});

test("every migrated search source has a direct 301 target and is no longer gone", () => {
  const promotedCategoryLandings = new Map([
    ["/s/israel/16094", "/wood-cabins"],
    ["/s/israel/16095", "/villas"],
    ["/s/israel/16096", "/zimmers"],
    ["/s/israel/16097", "/vacation-caves"],
    ["/s/israel/16101", "/suite-complexes"],
    ["/s/israel/20158", "/stone-zimmers"],
    ["/s/israel/55578", "/vacation-apartments"],
  ]);
  const gone = new Set(redirects.gone);
  const bySource = new Map(publications.pages.map((page) => [page.legacySourcePath, page]));
  for (const source of exported.rows.map((row) => row.sourcePath)) {
    const page = bySource.get(source);
    if (!page) continue;
    assert.equal(redirects.redirects[source], promotedCategoryLandings.get(source) || page.canonicalPath, source);
    assert.equal(gone.has(source), false, source);
  }
  for (const alias of publications.aliases) {
    const target = bySource.get(alias.targetSourcePath)?.canonicalPath;
    assert.ok(target, alias.targetSourcePath);
    assert.equal(redirects.redirects[alias.sourcePath], target, alias.sourcePath);
    assert.equal(gone.has(alias.sourcePath), false, alias.sourcePath);
  }
  assert.equal(redirects.stats.managedSearchRedirects, publications.count + publications.aliases.length);
  assert.deepEqual(redirects.gone.filter((source) => /^\/s(?:\/|\?|$)/.test(source)), []);
  assert.equal(redirects.stats.total, Object.keys(redirects.redirects).length + redirects.gone.length);
  const yavneel = bySource.get("/s/yavneel/13690");
  assert.ok(yavneel, "new live legacy Yavneel search page must be preserved");
  assert.equal(yavneel.canonicalPath, "/search/vacations/yavneel-13690-ca826506");
  assert.equal(redirects.redirects["/s/yavneel/13690"], yavneel.canonicalPath);
});

test("migrated pages satisfy publication content and URL requirements", () => {
  for (const page of publications.pages) {
    assert.match(page.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.match(page.canonicalPath, /^\/search\/vacations\/[a-z0-9-]+$/);
    assert.ok(page.title.length >= 8 && page.title.length <= 90, page.legacySourcePath);
    assert.ok(page.metaTitle.length >= 8 && page.metaTitle.length <= 70, page.legacySourcePath);
    // Preserve the one short legacy description verbatim; editors can enrich it later.
    assert.ok(page.metaDescription.length >= 8 && page.metaDescription.length <= 180, page.legacySourcePath);
    assert.ok(page.h1.length >= 8 && page.h1.length <= 100, page.legacySourcePath);
    assert.ok(page.summary.length >= 8 && page.summary.length <= 420, page.legacySourcePath);
    // A handful of legacy pages intentionally contain a short source paragraph.
    // Preserve it exactly instead of padding it with invented copy.
    assert.ok(page.body.length >= 8 && page.body.length <= 100000, page.legacySourcePath);
    assert.doesNotMatch(page.canonicalPath, /[\u0590-\u05ff]/, page.canonicalPath);
  }
  assert.ok(publications.pages.filter((page) => page.faq.length > 0).length >= 1200);
  for (const target of Object.values(redirects.redirects)) assert.doesNotMatch(target, /[\u0590-\u05ff]/, target);
  assert.equal(redirects.redirects["/%d7%a6%d7%95%d7%a8_%d7%a7%d7%a9%d7%a8"], "/join");
  assert.match(opportunitySource, /status: "published"/);
  assert.match(opportunitySource, /robotsIndex: true/);
  assert.match(opportunitySource, /function legacyBody/);
});

test("only publication-quality migrated pages are included in the managed search sitemap family", async () => {
  const [entries, vacationEntries] = await Promise.all([sitemapSection("search-pages"), sitemapSection("vacations")]);
  const eligible = [...legacyVacationSearchPages, ...legacyMissingSearchPages, ...launchReconciliation.pages, ...curatedVacationSearchPages, ...legacyEventSearchPages.map(page => ({ ...page, fallbackMode: "nearby" })), ...curatedEventSearchPages]
    .filter((page) => publicSearchOpportunityAllowed({ ...page, body: page.body || page.metaDescription }));
  const urls = new Set(entries.map((entry) => new URL(entry.url).pathname));
  const vacationUrls = new Set(vacationEntries.map((entry) => new URL(entry.url).pathname));
  const expected = new Set();
  for (const { canonicalPath } of eligible) {
    const promoted = promotedLegacyTarget(canonicalPath);
    if (!promoted) {
      expected.add(canonicalPath);
      continue;
    }
    assert.ok(!urls.has(canonicalPath), canonicalPath);
    assert.ok(vacationUrls.has(promoted), promoted);
  }
  assert.equal(entries.length, urls.size, "each managed URL occurs once");
  assert.deepEqual(urls, expected);
});

test("migrated event redirects retain their editorial landing when the old catalog recorded zero matches", async () => {
  const emptyMigratedEvents = legacyEventSearchPages.filter(page => page.latestResultCount === 0);
  assert.ok(emptyMigratedEvents.length > 0);
  for (const source of emptyMigratedEvents) {
    const page = await publishedOpportunityByPath("events", source.slug, "he");
    assert.ok(page, source.canonicalPath);
    assert.equal(page.h1, source.h1);
    assert.equal(page.latestResultCount, 0);
    assert.deepEqual(page.filters, source.filters || {});
  }
});

test("legacy vacation destinations blocked by boilerplate resolve with shared public and editorial content", async () => {
  const rejected = legacyVacationSearchPages.filter(page => !publicSearchOpportunityAllowed(page));
  assert.deepEqual(rejected.map(page => page.canonicalPath), []);
  const editor = new Map(legacyLandingSources().map(page => [page.key, page]));
  for (const slug of ["11306-bb0d3546", "liman-14310-7165d986", "zuriel-47247-0f907967"]) {
    const original = publications.pages.find(page => page.slug === slug);
    const page = await publishedOpportunityByPath("vacation", slug, "he");
    const editable = editor.get(`search.vacations.${slug}`);
    assert.ok(page && editable, slug);
    assert.equal(page.body, original.body);
    assert.deepEqual(page.faq, original.faq);
    assert.equal(page.metaDescription, editable.metaDescription);
    assert.equal(page.metaDescription, JSON.parse(editable.attributes.legacyMetadata)["og:description"]);
    assert.doesNotMatch(page.metaDescription, /מיזם V|הזמנה מיידית/);
  }
});
