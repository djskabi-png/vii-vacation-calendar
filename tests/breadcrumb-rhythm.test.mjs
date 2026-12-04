import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("world landing breadcrumbs follow the search rail and precede the page heading", () => {
  for (const path of ["app/components/world-landing.tsx", "app/attractions/page.tsx", "app/trails/page.tsx"]) {
    const source = read(path);
    const search = Math.min(...["world-hero", "events-hero", "special-search-rail", "<SpecialWorldSearch"].map((token) => source.indexOf(token)).filter((index) => index >= 0));
    const breadcrumb = source.indexOf("<BreadcrumbTrail className=\"world-breadcrumbs\"");
    const heading = Math.min(...["world-page-heading", "attractions-hero", "trails-hero"].map((token) => source.indexOf(token)).filter((index) => index >= 0));
    assert.ok(search >= 0 && breadcrumb > search && heading > breadcrumb, `${path} must place search, breadcrumbs, then heading`);
  }
});

test("events keeps breadcrumbs, heading and complete search inside its unique hero", () => {
  const source = read("app/events/page.tsx") + read("app/components/national-world-heroes.tsx");
  const markup = source.slice(source.indexOf('export function EventsLandingHero'));
  assert.match(source, /<EventsLandingHero[\s\S]*?<SearchBox mode="events" compact showWorlds[\s\S]*?<\/EventsLandingHero>/);
  const hero = source.indexOf('className="events-hero"');
  const breadcrumb = source.indexOf('className="events-hero__breadcrumbs"');
  const heading = source.indexOf("<h1>{presentation.title}</h1>");
  const search = source.indexOf('className="events-hero__search"');
  assert.match(markup, /className="events-hero__search">\{children\}/);
  assert.ok(hero >= 0 && breadcrumb > hero && heading > breadcrumb && search > heading);
});

test("result pages keep search, breadcrumbs, then filters and results", () => {
  for (const path of ["app/search/page.tsx", "app/events/search/page.tsx"]) {
    const source = read(path);
    const search = source.indexOf("results-search shell");
    const breadcrumb = source.indexOf("<BreadcrumbTrail", search);
    const layout = source.indexOf("results-layout", breadcrumb);
    assert.ok(search >= 0 && breadcrumb > search && layout > breadcrumb, `${path} has an inconsistent result-page order`);
  }
});

test("world breadcrumb bands use the shared compact spacing token", () => {
  const css = readEffectiveWorldCss();
  assert.match(css, /\.world-breadcrumbs \{[^}]*padding-block: 12px;[^}]*background: #fff;/);
  assert.match(css, /\.world-page > \.world-breadcrumbs \+ \.section \{ padding-top: 20px; \}/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*?\.world-breadcrumbs \{ padding-block: 8px; \}/);
});

test("desktop map controls use the shared branded pill instead of the legacy grey button", () => {
  const css = readEffectiveWorldCss();
  assert.match(css, /\.map-button \{[^}]*min-height: 46px;[^}]*border-radius: 999px;[^}]*background: linear-gradient\(135deg,#087d89,#075f69\);[^}]*color: #fff;/);
  assert.match(css, /\.map-button:focus-visible \{[^}]*outline: 3px solid/);
});

test("spa and hourly expose one concise live results heading", () => {
  const landing = read("app/components/world-landing.tsx");
  const spa = read("app/components/world-map-results.tsx");
  const hourly = read("app/components/hourly-results.tsx");
  assert.match(landing, /world !== "spa" && world !== "hourly" && <div className="section-head world-results-title"/);
  assert.match(spa, /<h2 className="discovery-results-count" aria-live="polite">\{resultLabel\}<\/h2>/);
  assert.match(hourly, /resultItems\.length === 1 \? translate\("נמצא מקום אחד"\)/);
  assert.match(hourly, /<h2 className="discovery-results-count" aria-live="polite">\{resultLabel\}<\/h2>/);
});

test("dynamic spa and hourly result counts are localized in every public language", () => {
  const localeProvider = read("app/i18n/locale-provider.tsx");
  assert.match(localeProvider, /hourlyResultsMatch = value\.match/);
  assert.match(localeProvider, /spaResultsMatch = value\.match/);
  assert.match(localeProvider, /spaMapResultsMatch = value\.match/);
  for (const language of ["en", "fr", "ru"]) assert.match(localeProvider, new RegExp(`language === "${language}"`));
});
