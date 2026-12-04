import { ManagedHomeQuickSearches } from "./managed-home-quick-searches";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ResultsLoading } from "./results-loading";
import { SpaLandingHero } from "./national-world-heroes";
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
import { SpaCatalogCount, SpaCatalogProvider } from "./spa-catalog-context";
import { headers } from "next/headers";
import { serverLocalePath } from "../i18n/server-public-copy";
import { StructuredData } from "./structured-data";
import { readWorldAvailability } from "../lib/world-availability";
import { faqSchema } from "../lib/seo";
import { spaSearchDateMode } from "../lib/spa-deal-window";
import { readSpaSearchAvailability, type SpaSearchAvailabilitySeed } from "../lib/spa-search-availability";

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
  spaSearchDate,
  breadcrumbItems,
  collectionTitle: customCollectionTitle,
  providerCategory,
  beforeResults,
  nationalSpaSearch = false,
  hourlyBrowseRail = false,
  initialFilters,
  managedBody,
  managedFaq,
  managedTitle,
  hidePopularSearches = false,
}: {
  world: WorldId;
  title: string;
  description: string;
  items: DiscoveryItem[] | Promise<DiscoveryItem[]>;
  searchMode?: SearchMode;
  sourceNote?: string;
  activeSpaFilter?: string;
  initialSearchLocation?: string;
  initialSpaAudience?: string;
  initialSpaFilters?: string[];
  spaSearchDate?: string;
  breadcrumbItems?: BreadcrumbTrailItem[];
  collectionTitle?: string;
  providerCategory?: ProviderCategoryId;
  beforeResults?: ReactNode;
  nationalSpaSearch?: boolean;
  hourlyBrowseRail?: boolean;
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
  const spaAvailability = world === "spa" && spaSearchDate && spaSearchDateMode(spaSearchDate) === "check"
    ? readSpaSearchAvailability(spaSearchDate).then(({ seed }) => seed).catch(() => null)
    : null;
  const worldLabel = world === "spa" ? "בתי ספא" : world === "hourly" ? "חדרים לפי שעה" : world === "providers" ? "ספקים" : world === "activities" ? "אטרקציות" : "מקומות";
  const publishedItems = Promise.resolve(items);
  const immediateItems = Array.isArray(items) ? items : undefined;
  const collectionTitle = customCollectionTitle || (world === "spa"
    ? "בתי ספא לפי אזור וסוג חוויה"
    : world === "hourly"
      ? "חדרים לפי שעה בישראל"
      : world === "providers"
        ? "ספקים ושירותים"
        : immediateItems ? `${immediateItems.length} ${worldLabel}` : worldLabel);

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
  const popularSearches = <div className="shell world-popular-searches" hidden={hasTransactionalLandingState}><ManagedHomeQuickSearches world={world === "activities" ? "attractions" : world} /></div>;

  return <PageShell variant={world} searchDestination={initialSearchLocation}>
    <main id="main-content" className={`world-page world-page--${world}${crossSell ? " world-page--with-cross-sell" : ""}`}>
      {heroPresentation && (world === "hourly" || world === "providers") ? <DiscoveryWorldHero
        type={world}
        presentation={heroPresentation}
        breadcrumbs={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]}
        count={immediateItems?.length}
        countValue={immediateItems ? undefined : <Suspense fallback={<i className="discovery-count-space" aria-hidden="true" />}><WorldLandingCount inventory={publishedItems} /></Suspense>}
        countLabel={world === "hourly" ? "מקומות לשהייה קצרה" : "ספקים ושירותים"}
        targetId="world-results"
      >
        {searchMode ? <><SearchBox mode={searchMode} compact showWorlds worldEntrySlot={world === "hourly" && !initialSearchLocation} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} /><WorldQuickSearches mode={searchMode} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} /></> : null}
      </DiscoveryWorldHero> : world === "spa" && searchMode ? <SpaLandingHero
        breadcrumbs={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]}
        heading={<SemanticWorldHeading mode={searchMode} title={title} description={description} />}
        count={<SpaCatalogCount fallback={immediateItems?.length ?? 0} />}
        image={heroPresentation?.heroImages[0]}
      >
        <SearchBox mode={searchMode} compact showWorlds worldEntrySlot={!initialSearchLocation && !hasTransactionalLandingState} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} />
      </SpaLandingHero> : <>
        {searchMode && <section className="world-hero"><div className="shell world-hero__inner"><SearchBox mode={searchMode} compact showWorlds initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFeatures={initialSpaFilters} /></div></section>}
        <BreadcrumbTrail className="world-breadcrumbs" items={breadcrumbItems || [{ name: "ראשי", path: "/" }, { name: worldLabel }]} />
        <section className="world-page-heading shell">
          <SemanticWorldHeading mode={searchMode} title={title} description={description} />
          {searchMode && world !== "spa" && world !== "hourly" && <WorldQuickSearches mode={searchMode} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} />}
        </section>
      </>}
      {hourlyBrowseRail ? <div className="shell world-popular-searches" data-hourly-browse-rail={hasTransactionalLandingState ? "filtered" : "browse"}><ManagedHomeQuickSearches world="hourly" /></div>
        : nationalSpaSearch ? <SpaCatalogProvider nationalSlot="popular">{popularSearches}</SpaCatalogProvider> : !hasTransactionalLandingState ? popularSearches : null}
      {world === "providers" && <SpecialWorldSearch active="providers" targetId="world-results" description="שם, שירות או תחום" showPopular={false} nameSearchLabel="חיפוש ספק" nearbyHref={hidePopularSearches ? undefined : await serverLocalePath("/providers/near-me")} />}
      {nationalSpaSearch ? <SpaCatalogProvider nationalSlot="rail"><div hidden={Boolean(spaSearchDate)}>{beforeResults}</div></SpaCatalogProvider> : beforeResults}
      <Suspense fallback={<section id="world-results" className="section shell"><ResultsLoading label="טוענים תוצאות" /></section>}>
        <WorldLandingResults {...{ world, collectionTitle, sourceNote, activeSpaFilter, initialSearchLocation, initialSpaAudience, initialSpaFilters, providerCategory, initialFilters, managedBody, effectiveManagedFaq, spaAvailability, nationalSpaSearch, spaSearchDate }} hasBeforeResults={Boolean(beforeResults)} showRegionalAvailability={!hasTransactionalLandingState} inventory={items} />
      </Suspense>
      {crossSell && <section className="section section-tint world-cross-sell"><div className="shell"><h2>{crossSell.title}</h2><p>{crossSell.description}</p><div>{crossSell.links.filter(link => allowAttractions || link.href !== "/attractions").map((link, index) => <Link key={link.href} className={`button ${index === 0 ? "primary" : "secondary"}`} href={link.href}>{link.label}</Link>)}</div></div></section>}
    </main>
  </PageShell>;
}


async function WorldLandingCount({ inventory }: { inventory: Promise<DiscoveryItem[]> }) {
  return (await inventory).length;
}

type WorldLandingResultsProps = {
  world: WorldId;
  collectionTitle: string;
  sourceNote?: string;
  activeSpaFilter?: string;
  initialSearchLocation?: string;
  initialSpaAudience?: string;
  initialSpaFilters?: string[];
  providerCategory?: ProviderCategoryId;
  initialFilters?: Record<string, string | number | boolean>;
  managedBody?: string;
  effectiveManagedFaq: Array<{ question: string; answer: string }>;
  hasBeforeResults: boolean;
  nationalSpaSearch: boolean;
  spaSearchDate?: string;
  showRegionalAvailability: boolean;
  spaAvailability: SpaSearchAvailabilitySeed | Promise<SpaSearchAvailabilitySeed | null> | null;
  inventory: DiscoveryItem[] | Promise<DiscoveryItem[]>;
};

async function DeferredWorldLandingResults({ inventory, spaAvailability, ...props }: WorldLandingResultsProps) {
  const [items, seed] = await Promise.all([inventory, spaAvailability]);
  return <WorldLandingResults {...props} inventory={items} spaAvailability={seed} />;
}

function WorldLandingResults(props: WorldLandingResultsProps) {
  const { world, collectionTitle, sourceNote, activeSpaFilter, initialSearchLocation, initialSpaAudience, initialSpaFilters, providerCategory, initialFilters, managedBody, effectiveManagedFaq, hasBeforeResults, showRegionalAvailability, inventory, spaAvailability, nationalSpaSearch, spaSearchDate } = props;
  if (!Array.isArray(inventory) || spaAvailability instanceof Promise) return <DeferredWorldLandingResults {...props} />;
  const items = inventory;
  const resultContent = <>
    {world !== "providers" && (world !== "spa" && world !== "hourly" && <div className="section-head world-results-title"><div><h2>{collectionTitle}</h2></div>{sourceNote && <p className="source-note">{sourceNote}</p>}</div>)}
    {world === "hourly" ? <HourlyResults items={items} initialLocation={initialSearchLocation} initialFilters={initialFilters} /> : world === "providers" ? <ProviderResults items={items} category={providerCategory} /> : world === "spa" ? <WorldMapResults items={items} world="spa" activeSpaFilter={activeSpaFilter} initialLocation={initialSearchLocation} initialSpaAudience={initialSpaAudience} initialSpaFilters={initialSpaFilters} initialSpaAvailability={spaAvailability} /> : <div className="discovery-grid">{items.map((item) => <DiscoveryCard key={item.id} item={item} />)}</div>}
  </>;
  return <>
      {nationalSpaSearch ? <SpaCatalogProvider nationalSlot="results"><section id="world-results" className={spaSearchDate ? "section shell spa-results--after-search" : "section shell"} data-vii-spa-calendar-results tabIndex={-1}>{resultContent}</section></SpaCatalogProvider>
        : <section id="world-results" className={world === "spa" && !hasBeforeResults ? "section shell spa-results--after-search" : "section shell"}>{resultContent}</section>}
      {managedBody ? <section className="section shell managed-search-editorial" aria-labelledby="managed-search-content"><h2 id="managed-search-content">מה חשוב לדעת</h2>{managedBody.split(/\n{2,}/).filter(Boolean).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section> : null}
      {effectiveManagedFaq.length ? <><StructuredData data={faqSchema(effectiveManagedFaq)} /><section className="section shell managed-search-faq" aria-labelledby="managed-search-faq"><h2 id="managed-search-faq">שאלות נפוצות</h2>{effectiveManagedFaq.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section></> : null}
      {world === "spa" && !hasBeforeResults && showRegionalAvailability ? <RegionalAvailability world="spa" region={initialSearchLocation} /> : null}
      {(world === "hourly" || world === "spa" || world === "providers" || world === "activities") ? <SearchAfterResults hideFaq={effectiveManagedFaq.length > 0} world={world} location={initialSearchLocation} baseParams={{ ...(initialSpaAudience ? { spaFor: initialSpaAudience } : {}), ...(initialSpaFilters?.length ? { features: initialSpaFilters.join(",") } : {}) }} inventory={items.map(item => ({ location: item.location, area: world === "activities" ? activityRegion(item) || "" : item.area, type: world === "activities" ? activityType(item) || undefined : undefined, serviceAreas: item.serviceAreas }))} reviewHighlights={items.filter((item) => typeof item.rating === "number").sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 3).map((item) => ({ name: item.name, href: `/discover/place/${item.id}`, rating: item.rating || 0, context: item.sourceName ? `דירוג מתוך ${item.sourceName}` : undefined }))} /> : null}
  </>;
}
