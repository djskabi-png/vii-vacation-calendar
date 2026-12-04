import { ManagedHomeQuickSearches } from "./managed-home-quick-searches";
import Link from "next/link";
import type { ReactNode } from "react";
import { WorldTopicImage } from "./world-topic-image";
import { BreadcrumbTrail } from "./breadcrumb-trail";
import { PageShell } from "./page-shell";
import { DiscoveryCard } from "./discovery-card";
import { SearchBox } from "./search-box";
import { SpecialWorldSearch } from "./special-world-search";
import type { SearchMode } from "../data/search-taxonomy";
import type { DiscoveryItem, WorldId } from "../data/world-data";
import { HourlyResults } from "./hourly-results";
import { ProviderResults } from "./provider-results";
import { WorldMapResults } from "./world-map-results";
import type { BreadcrumbTrailItem } from "./breadcrumb-trail";
import { WorldQuickSearches } from "./world-quick-searches";
import { SemanticWorldHeading } from "./semantic-world-heading";
import { SearchAfterResults } from "./search-after-results";
import type { ProviderCategoryId } from "../data/provider-categories";
import { DiscoveryWorldHero } from "./discovery-world-hero";
import { readWorldLandingPresentation } from "../lib/world-landing-presentation";
import { activityRegion, activityType } from "../lib/activity-discovery-taxonomy";
import { RegionalAvailability } from "./regional-availability";
import { SpaCatalogCount } from "./spa-catalog-context";
import { headers } from "next/headers";
import { serverLocalePath } from "../i18n/server-public-copy";
import { StructuredData } from "./structured-data";
import { readWorldAvailability } from "../lib/world-availability";
import { faqSchema } from "../lib/seo";

const crossSellByWorld = {
  hourly: {
    eyebrow: "רוצים להמשיך מכאן?",
    title: "משהייה קצרה לחופשה או ליום של פינוק",
    description: "אם אתם מחפשים יותר מכמה שעות, אפשר לעבור למקומות לינה ללילה שלם או לבחור חבילת ספא שמתאימה לזוג וליחיד.",
    links: [
      { href: "/", label: "למקומות נופש" },
      { href: "/spas", label: "לחבילות ספא" },
    ],
  },
  spa: {
    eyebrow: "משלימים את החוויה",
    title: "הופכים את הטיפול ליום שלם",
    description: "אפשר לשלב את הספא עם מקום לינה, מסעדה, מסלול או פעילות קרובה ולבנות יום שמתאים בדיוק לכם.",
    links: [
      { href: "/", label: "למקומות נופש" },
      { href: "/trails", label: "למסלולי טיול" },
      { href: "/attractions", label: "לאטרקציות" },
    ],
  },
  providers: {
    eyebrow: "מתכננים את האירוע השלם",
    title: "מוצאים מקום שמתאים לספק שבחרתם",
    description: "עברו למתחמי האירועים, התאימו מקום לכמות המשתתפים והשלימו את כל השירותים בלי לצאת מהאתר.",
    links: [
      { href: "/events", label: "למקומות לאירועים" },
      { href: "/corporate", label: "לאירועי חברה" },
    ],
  },
} as const;

export async function WorldLanding({
  world,
  title,
  description,
  items,
  searchMode,
  sourceNote,
  activeSpaFilter,
  initialSearchLocation,
  initialSpaAudience,
  initialSpaFilters,
  breadcrumbItems,
  collectionTitle: customCollectionTitle,
  providerCategory,
  beforeResults,
  initialFilters,
  managedBody,
  managedFaq,
  managedTitle,
  hidePopularSearches = false,
}: {
  world: WorldId;
  title: string;
  description: string;
  items: DiscoveryItem[];
  searchMode?: SearchMode;
  sourceNote?: string;
  activeSpaFilter?: string;
  initialSearchLocation?: string;
  initialSpaAudience?: string;
  initialSpaFilters?: string[];
  breadcrumbItems?: BreadcrumbTrailItem[];
  collectionTitle?: string;
  providerCategory?: ProviderCategoryId;
  beforeResults?: ReactNode;
  initialFilters?: Record<string, string | number | boolean>;
  managedBody?: string;
  managedFaq?: Array<{ question: string; answer: string }>;
  managedTitle?: string;
  hidePopularSearches?: boolean;
}) {
  const crossSell = world === "hourly" || world === "spa" || world === "providers"
    ? crossSellByWorld[world]
    : null;
  const attractionsAvailability = world === "spa" ? readWorldAvailability() : null;
  const worldLabel = world === "spa" ? "בתי ספא" : world === "hourly" ? "חדרים לפי שעה" : world === "providers" ? "ספקים" : world === "activities" ? "אטרקציות" : "מקומות";
  const collectionTitle = customCollectionTitle || (world === "spa"
    ? "בתי ספא לפי אזור וסוג חוויה"
    : world === "hourly"
      ? "חדרים לפי שעה בישראל"
      : world === "providers"
        ? `${items.length} ספקים ושירותים`
        : `${items.length} ${worldLabel}`);

  const requestedLocale = (await headers()).get("x-vii-locale");
  const presentationLocale = requestedLocale === "en" || requestedLocale === "fr" || requestedLocale === "ru" ? requestedLocale : "he";
  const [managedPresentation, availability] = await Promise.all([
    world === "spa" || world === "hourly" || world === "providers" ? readWorldLandingPresentation(world, presentationLocale) : null,
    attractionsAvailability,
  ]);
  const allowAttractions = availability?.attractions ?? true;
  const effectiveManagedFaq = managedFaq?.length ? managedFaq : world === "hourly" ? managedPresentation?.faqs || [] : [];
  const heroPresentation = managedPresentation ? {
    ...managedPresentation,
    title: managedTitle || (world === "hourly" && initialSearchLocation ? title : managedPresentation.title),
    description: managedTitle ? description : (world === "hourly" && initialSearchLocation ? description : managedPresentation.description),
  } : null;
  const hasTransactionalLandingState = hidePopularSearches
    || Boolean(initialSpaAudience)
    || Boolean(initialSpaFilters?.length)
    || Object.entries(initialFilters || {}).some(([key, value]) => key !== "location" && key !== "area" && key !== "region" && value !== "" && value !== false && value !== 0);

  return <PageShell variant={world} searchDestination={initialSearchLocation}>
    <main id="main-content" className={`world-page world-page--${world}${crossSell ? " world-page--with-cross-sell" : ""}`}>
      {heroPresentation && (world === "hourly" || world === "providers") ? <DiscoveryWorldHero
        type={world}
        presentation={heroPresentation}
        breadcrumbs={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]}
        count={items.length}
        countLabel={world === "hourly" ? "מקומות לשהייה קצרה" : "ספקים ושירותים"}
        targetId="world-results"
      >
        {searchMode ? <><SearchBox mode={searchMode} compact showWorlds worldEntrySlot={world === "hourly" && !initialSearchLocation} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} /><WorldQuickSearches mode={searchMode} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} /></> : null}
      </DiscoveryWorldHero> : world === "spa" && searchMode ? <section className="spa-discovery-hero">
        <div className="shell spa-discovery-hero__layout">
          <div className="spa-discovery-hero__content">
            <BreadcrumbTrail className="spa-discovery-hero__breadcrumbs" items={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]} />
            <SemanticWorldHeading mode={searchMode} title={title} description={description} />
            <div className="spa-discovery-hero__proof" aria-label="יתרונות החיפוש" tabIndex={0}>
              <span><b><SpaCatalogCount fallback={items.length} /></b> בתי ספא</span>
              <span>מחירים וחבילות במקום אחד</span>
              <span>חיפוש לפי אזור וחוויה</span>
            </div>
          </div>
          <div className="spa-discovery-hero__visual">
            {heroPresentation ? <WorldTopicImage image={heroPresentation.heroImages[0]} /> : null}
          </div>
          <div className="spa-discovery-hero__search"><SearchBox mode={searchMode} compact showWorlds worldEntrySlot={!initialSearchLocation && !hasTransactionalLandingState} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} /></div>
        </div>
      </section> : <>
        {searchMode && <section className="world-hero"><div className="shell world-hero__inner"><SearchBox mode={searchMode} compact showWorlds initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} /></div></section>}
        <BreadcrumbTrail className="world-breadcrumbs" items={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]} />
        <section className="world-page-heading shell">
          <SemanticWorldHeading mode={searchMode} title={title} description={description} />
          {searchMode && world !== "spa" && world !== "hourly" && <WorldQuickSearches mode={searchMode} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} />}
        </section>
      </>}
      {!hasTransactionalLandingState ? <div className="shell world-popular-searches"><ManagedHomeQuickSearches world={world === "activities" ? "attractions" : world} /></div> : null}
      {world === "providers" && <SpecialWorldSearch active="providers" targetId="world-results" description="שם, שירות או תחום" showPopular={false} nameSearchLabel="חיפוש ספק" nearbyHref={hidePopularSearches ? undefined : await serverLocalePath("/providers/near-me")} />}
      {beforeResults}
      <section id="world-results" className={world === "spa" && !beforeResults ? "section shell spa-results--after-search" : "section shell"}>
        {world !== "providers" && (world !== "spa" && world !== "hourly" && <div className="section-head world-results-title"><div><h2>{collectionTitle}</h2></div>{sourceNote && <p className="source-note">{sourceNote}</p>}</div>)}
        {world === "hourly" ? <HourlyResults items={items} initialLocation={initialSearchLocation} initialFilters={initialFilters} /> : world === "providers" ? <ProviderResults items={items} category={providerCategory} /> : world === "spa" ? <WorldMapResults items={items} world="spa" activeSpaFilter={activeSpaFilter} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFilters={initialSpaFilters} /> : <div className="discovery-grid">{items.map((item) => <DiscoveryCard key={item.id} item={item} />)}</div>}
      </section>
      {managedBody ? <section className="section shell managed-search-editorial" aria-labelledby="managed-search-content"><h2 id="managed-search-content">מה חשוב לדעת</h2>{managedBody.split(/\n{2,}/).filter(Boolean).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section> : null}
      {effectiveManagedFaq.length ? <><StructuredData data={faqSchema(effectiveManagedFaq)} /><section className="section shell managed-search-faq" aria-labelledby="managed-search-faq"><h2 id="managed-search-faq">שאלות נפוצות</h2>{effectiveManagedFaq.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section></> : null}
      {world === "spa" && !beforeResults && !initialSpaAudience && !initialSpaFilters?.length ? <RegionalAvailability world="spa" region={initialSearchLocation} /> : null}
      {(world === "hourly" || world === "spa" || world === "providers" || world === "activities") ? <SearchAfterResults hideFaq={effectiveManagedFaq.length > 0} world={world} location={initialSearchLocation} baseParams={{ ...(initialSpaAudience ? { spaFor: initialSpaAudience } : {}), ...(initialSpaFilters?.length ? { features: initialSpaFilters.join(",") } : {}) }} inventory={items.map(item => ({ location: item.location, area: world === "activities" ? activityRegion(item) || "" : item.area, type: world === "activities" ? activityType(item) || undefined : undefined, serviceAreas: item.serviceAreas }))} reviewHighlights={items.filter((item) => typeof item.rating === "number").sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 3).map((item) => ({ name: item.name, href: `/discover/place/${item.id}`, rating: item.rating || 0, context: item.sourceName ? `דירוג מתוך ${item.sourceName}` : undefined }))} /> : null}
      {crossSell && <section className="section section-tint world-cross-sell"><div className="shell"><h2>{crossSell.title}</h2><p>{crossSell.description}</p><div>{crossSell.links.filter(link => allowAttractions || link.href !== "/attractions").map((link, index) => <Link key={link.href} className={`button ${index === 0 ? "primary" : "secondary"}`} href={link.href}>{link.label}</Link>)}</div></div></section>}
    </main>
  </PageShell>;
}
