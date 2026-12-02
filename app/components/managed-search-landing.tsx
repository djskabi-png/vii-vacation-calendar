/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "./page-shell";
import { BreadcrumbTrail } from "./breadcrumb-trail";
import { StructuredData } from "./structured-data";
import { SearchExperience } from "../search/page";
import { PreviewCardGallery } from "./preview-card-gallery";
import type { EventPlace, Property } from "../data/site-data";
import { hourlyPlacesFromCatalog, spaPlacesFromSites, type DiscoveryItem } from "../data/world-data";
import type { SpaPlusSite } from "../data/spaplus";
import hourlyCatalog from "../data/sergey-hourly-catalog.json";
import { matchesSearchLocation } from "../data/search-taxonomy";
import { matchesVacationAccommodationType, matchesVacationSearchFilter } from "../lib/vacation-search-filter-index";
import { completePlaceSearchResults, nearbySearchRecommendations, PLACE_SEARCH_MINIMUM_RESULTS } from "../lib/nearby-recommendations";
import { publicCatalogSummaries } from "../lib/public-catalog-read.ts";
import { serverPublicSearchCatalog } from "../lib/server-public-search-catalog.ts";
import type { SearchOpportunity } from "../lib/search-opportunities.ts";
import { breadcrumbSchema, collectionSchema, faqSchema } from "../lib/seo";
import { WorldLanding } from "./world-landing";
import EventSearchPage from "../events/search/page";
import { eventHasNoNoiseLimit, matchesEventOccasion, matchesEventVenueType } from "../lib/event-search-taxonomy";
import { matchesEventAttendance } from "../lib/event-discovery-contract";
import styles from "../find/[slug]/search-landing.module.css";
import { PublishedCatalogSeed } from "../lib/published-catalog-seed";

type Result = { id: string; name: string; location: string; area: string; description: string; image?: string; images: string[]; href: string };

function filterEvent(place: EventPlace, location: string, filters: Record<string, string | number | boolean>) {
  return matchesSearchLocation(place, location) && (typeof filters.type !== "string" || matchesEventVenueType(place, filters.type)) &&
    (typeof filters.eventType !== "string" || matchesEventOccasion(place, filters.eventType)) &&
    (typeof filters.guests !== "number" || matchesEventAttendance(place, filters.guests)) &&
    (filters.noise !== true || eventHasNoNoiseLimit(place));
}

async function resultsFor(world: string, location: string, filters: Record<string, string | number | boolean>, fallbackMode?: "nearby"): Promise<{ items: Result[]; expanded: boolean }> {
  if (world === "events") return { items: (await serverPublicSearchCatalog<EventPlace>("events")).filter((place) => filterEvent(place, location, filters)).map((place) => ({ id: place.slug, name: place.name, location: place.location, area: place.area, description: place.description, image: place.image, images: place.images.slice(0, 10), href: `/events/place/${place.slug}` })), expanded: false };
  if (world === "vacation") {
    const catalog = await publicCatalogSummaries<Property>("vacations");
    const featureIds = typeof filters.features === "string" ? filters.features.split(",").filter(Boolean) : [];
    const eligible = catalog.filter((place) => (typeof filters.type !== "string" || matchesVacationAccommodationType(place, filters.type)) &&
      (typeof filters.guests !== "number" || place.guests >= filters.guests) && featureIds.every((id) => matchesVacationSearchFilter(place, id)));
    const exact = eligible.filter((place) => matchesSearchLocation(place, location));
    const nearby = fallbackMode === "nearby" && exact.length < PLACE_SEARCH_MINIMUM_RESULTS
      ? nearbySearchRecommendations(eligible, location, [], {
        key: (place) => place.slug,
      }) : [];
    const selected = fallbackMode === "nearby" ? completePlaceSearchResults(exact, nearby, (place) => place.slug) : exact;
    return { items: selected.map((place) => ({ id: place.slug, name: place.name, location: place.location, area: place.area, description: place.description, image: place.image, images: place.images.slice(0, 10), href: `/business?id=${encodeURIComponent(place.slug)}` })), expanded: selected.some((place) => !exact.includes(place)) };
  }
  let places: DiscoveryItem[] = [];
  if (world === "spa") places = spaPlacesFromSites(await publicCatalogSummaries<SpaPlusSite>("spa"));
  if (world === "hourly") places = hourlyPlacesFromCatalog(await publicCatalogSummaries<(typeof hourlyCatalog.places)[number]>("rooms"));
  return { items: places.filter((place) => matchesSearchLocation(place, location)).map((place) => ({ id: place.id, name: place.name, location: place.location, area: place.area, description: place.description, image: place.image, images: (place.images || []).slice(0, 10), href: `/discover/place/${place.id}` })), expanded: false };
}

export function managedSearchPageMetadata(page: SearchOpportunity): Metadata {
  return { title: page.metaTitle, description: page.metaDescription, alternates: { canonical: page.canonicalPath }, robots: { index: true, follow: true }, openGraph: { type: "website", url: page.canonicalPath, title: page.metaTitle, description: page.metaDescription } };
}

export async function ManagedSearchLanding({ page }: { page: SearchOpportunity }) {
  const worldLabel = page.world === "events" ? "אירועים" : page.world === "vacation" ? "נופש" : page.world === "spa" ? "ספא" : "חדרים לפי שעה";
  const variant = page.world === "vacation" ? "vacation" : page.world === "events" ? "events" : page.world === "hourly" ? "hourly" : "spa";
  if (page.world === "vacation") {
    return <>
      <StructuredData data={breadcrumbSchema([{ name: "ראשי", path: "/" }, { name: worldLabel, path: page.sourcePath.split("?")[0] }, { name: page.h1, path: page.canonicalPath }])} />
      {page.faq.length ? <StructuredData data={faqSchema(page.faq)} /> : null}
      <SearchExperience landing={{
        path: page.canonicalPath,
        title: page.h1,
        description: page.metaDescription,
        breadcrumb: page.h1,
        type: typeof page.filters.type === "string" ? page.filters.type : "",
        area: page.location,
        initialFilters: page.filters,
        guideTitle: page.h1,
        guideParagraphs: page.body.split(/\n{2,}/).filter(Boolean),
        faqs: page.faq,
        relatedLinks: [],
      }} />
    </>;
  }
  if (page.world === "events") {
    const eventEntries = await serverPublicSearchCatalog<EventPlace>("events");
    return <PublishedCatalogSeed world="events" entries={eventEntries} complete>
      <EventSearchPage initialArea={page.location} landingTitle={page.h1} landingDescription={page.metaDescription}
        initialSearchParams={Object.fromEntries(Object.entries(page.filters).map(([key, value]) => [key, value === true ? "1" : String(value)]))}
        managedPath={page.canonicalPath} managedBody={page.body} managedFaq={page.faq} />
    </PublishedCatalogSeed>;
  }
  if (page.world === "spa" || page.world === "hourly") {
    const discoveryItems = page.world === "spa"
      ? spaPlacesFromSites(await publicCatalogSummaries<SpaPlusSite>("spa"))
      : hourlyPlacesFromCatalog(await publicCatalogSummaries<(typeof hourlyCatalog.places)[number]>("rooms"));
    return <WorldLanding world={page.world} title={page.h1} description={page.metaDescription} items={discoveryItems}
      searchMode={page.world === "spa" ? "spa" : "hourly"} initialSearchLocation={page.location}
      initialSpaAudience={page.world === "spa" && typeof page.filters.spaFor === "string" ? page.filters.spaFor : undefined}
      initialSpaFilters={page.world === "spa" && typeof page.filters.features === "string" ? page.filters.features.split(",").filter(Boolean) : undefined}
      initialFilters={page.filters} managedBody={page.body} managedFaq={page.faq} managedTitle={page.h1}
      breadcrumbItems={[{ name: "ראשי", path: "/" }, { name: page.world === "spa" ? "בתי ספא" : "חדרים לפי שעה", path: page.sourcePath.split("?")[0] }, { name: page.h1 }]}
      collectionTitle={page.h1} />;
  }
  const resolved = await resultsFor(page.world, page.location, page.filters, page.fallbackMode);
  const results = resolved.items;
  return <PageShell variant={variant}><main id="main-content" className={styles.page} dir="rtl">
    <StructuredData data={breadcrumbSchema([{ name: "ראשי", path: "/" }, { name: worldLabel, path: page.sourcePath.split("?")[0] }, { name: page.h1, path: page.canonicalPath }])} />
    <StructuredData data={collectionSchema(page.h1, page.metaDescription, page.canonicalPath, results.map((result) => ({ name: result.name, path: result.href, image: result.image })))} />
    <div className={styles.shell}><BreadcrumbTrail items={[{ name: "ראשי", path: "/" }, { name: worldLabel, path: page.sourcePath.split("?")[0] }, { name: page.h1 }]} />
      <header className={styles.hero}><div><span>{worldLabel} · {page.location}</span><h1>{page.h1}</h1><p>{page.summary}</p></div><a href={page.editPath || page.sourcePath} className={styles.editSearch}>שינוי החיפוש</a></header>
      <section className={styles.results} aria-labelledby="managed-results-title"><div className={styles.resultsHead}><div><h2 id="managed-results-title">מקומות שמתאימים לחיפוש</h2><p>{results.length.toLocaleString("he-IL")} תוצאות</p></div></div>{resolved.expanded ? <p role="status">לא נמצאו מספיק מקומות בהתאמה המדויקת, ולכן הוספנו אפשרויות קרובות שעומדות בשאר הסינונים.</p> : null}{results.length ? <div className={`${styles.grid} managed-place-results`}>{results.map((result) => <article key={result.id}>
        {result.image || result.images.length ? <PreviewCardGallery className={styles.resultMedia} name={result.name} images={[result.image || "", ...result.images]} href={result.href} /> : <span className={styles.imageFallback} aria-hidden="true">V</span>}
        <Link className={styles.resultBody} href={result.href} target="_blank" rel="noopener noreferrer"><small>{result.location} · {result.area}</small><h3>{result.name}</h3><p>{result.description}</p><strong>לפרטי המקום</strong></Link>
      </article>)}</div> : <div className={styles.empty}><h3>עדיין אין תוצאות שמתאימות לכל הבחירות</h3><p>אפשר לפתוח את החיפוש ולשנות אזור או מסנן.</p><a href={page.editPath || page.sourcePath}>שינוי החיפוש</a></div>}</section>
      <section className={styles.editorial} aria-labelledby="managed-content-title"><h2 id="managed-content-title">מה חשוב לדעת</h2>{page.body.split(/\n{2,}/).filter(Boolean).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>
      {page.faq.length ? <section className={styles.faq} aria-labelledby="managed-faq-title"><h2 id="managed-faq-title">שאלות נפוצות</h2>{page.faq.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section> : null}
    </div>
  </main></PageShell>;
}
