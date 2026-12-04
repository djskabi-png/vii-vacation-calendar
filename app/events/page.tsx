import { ManagedHomeQuickSearches } from "../components/managed-home-quick-searches";
/* eslint-disable @next/next/no-img-element */

import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageShell } from "../components/page-shell";
import { SearchBox } from "../components/search-box";
import { eventPlaceHref, type EventPlace } from "../data/site-data";
import { bundledPublicCatalogSummaries } from "../lib/public-catalog-read.ts";
import { PinIcon } from "../site-header";
import { StructuredData } from "../components/structured-data";
import { BreadcrumbTrail } from "../components/breadcrumb-trail";
import { breadcrumbSchema, collectionSchema } from "../lib/seo";
import { EventRegionCarousel, type EventRegionCarouselItem } from "../components/event-region-carousel";
import { EventRail } from "../components/event-rail";
import { EventLastMinute } from "../components/event-last-minute";
import { eventLastMinuteProps } from "../lib/event-last-minute-props";
import { DiscoveryCard } from "../components/discovery-card";
import { PlacePreviewCard } from "../components/place-preview-card";
import { discoveryItems } from "../data/world-data";
import { EventQuickSearches } from "../components/event-quick-searches";
import { readEventLandingPresentation } from "../lib/event-landing-presentation";
import { WorldTopicImage } from "../components/world-topic-image";
import { SearchAfterResults } from "../components/search-after-results";
import { serverPublicCopy } from "../i18n/server-public-copy";
import { localizedPath, type SiteLanguage } from "../i18n/locale-routing";
import { latinBusinessAlias, localizedBusinessText } from "../i18n/localized-business-content";
import { eventCombinationHref, eventSearchHref } from "../data/world-search-landings";
import { approvedEventVenueTypeHref } from "../lib/approved-discovery-hrefs";
import { eventRegionInventory } from "../lib/event-search-taxonomy";
import { serverPublicSearchCatalog } from "../lib/server-public-search-catalog";
import { ResultsLoading } from "../components/results-loading";

export async function generateMetadata(): Promise<Metadata> {
  const [presentation, { language, translate }] = await Promise.all([readEventLandingPresentation(), serverPublicCopy()]);
  const title = translate(presentation.title);
  const description = translate(presentation.description);
  const canonical = localizedPath("/events", language);
  return { title, description, alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, description } };
}

const eventRegionLabels = ["מישור החוף והשפלה", "חיפה וחוף הכרמל", "מישור החוף הדרומי", "תל אביב", "ראשון לציון", "נשר"];

function eventRegionItems(eventPlaces: EventPlace[], searchPlaces: EventPlace[], language: SiteLanguage): EventRegionCarouselItem[] {
  const usedImages = new Set<string>();
  return eventRegionLabels.flatMap((label) => {
    const matchingPlaces = eventPlaces.filter((place) => place.area === label || place.location === label);
    const visual = matchingPlaces.find((place) => !usedImages.has(place.image)) || matchingPlaces[0];
    if (!visual) return [];
    usedImages.add(visual.image);
    return [{
      label,
      href: localizedPath(eventSearchHref(label), language),
      image: visual.image,
      initialCount: eventRegionInventory(searchPlaces, label),
    }];
  });
}

export default async function EventsPage() {
  // The published catalog is needed by the rails and region counts, not the search form.
  const searchPlaces = serverPublicSearchCatalog<EventPlace>("events");
  void searchPlaces.catch(() => undefined);
  const [sourceEventPlaces, sourcePresentation, { language, translate }] = await Promise.all([
    bundledPublicCatalogSummaries<EventPlace>("events"),
    readEventLandingPresentation(),
    serverPublicCopy(),
  ]);
  const presentation = {
    ...sourcePresentation,
    title: translate(sourcePresentation.title),
    description: translate(sourcePresentation.description),
    eyebrow: translate(sourcePresentation.eyebrow),
    proof: sourcePresentation.proof.map(translate),
    quickSearchEyebrow: translate(sourcePresentation.quickSearchEyebrow),
    quickSearchTitle: translate(sourcePresentation.quickSearchTitle),
    heroImages: sourcePresentation.heroImages.map((image) => ({ ...image, alt: translate(image.alt) })),
    quickSearches: sourcePresentation.quickSearches.map((item) => ({ ...item, label: translate(item.label), note: translate(item.note), imageAlt: translate(item.imageAlt), href: localizedPath(item.href, language) })),
  };
  return (
    <PageShell variant="events">
      <main id="main-content" className="events-page">
        <StructuredData data={breadcrumbSchema([{ name: translate("ראשי"), path: localizedPath("/", language) }, { name: translate("אירועים"), path: localizedPath("/events", language) }])} />
        <section className="events-hero">
          <div className="shell events-hero__layout">
            <div className="events-hero__content">
              <BreadcrumbTrail className="events-hero__breadcrumbs" items={[{ name: translate("ראשי"), path: localizedPath("/", language) }, { name: translate("אירועים") }]} />
              <span className="sr-only">{presentation.eyebrow}</span>
              <h1>{presentation.title}</h1>
              <p>{presentation.description}</p>
              <div className="events-hero__proof" aria-label={translate("יתרונות החיפוש")} tabIndex={0}>{presentation.proof.map((item, index) => <span key={item}>{index === 0 ? <b>{sourceEventPlaces.length}</b> : null}{item}</span>)}</div>
            </div>
            <div className="events-hero__visual">
              <WorldTopicImage image={presentation.heroImages[0]} />
            </div>
            <div className="events-hero__search"><SearchBox mode="events" compact showWorlds worldEntrySlot /></div>
          </div>
        </section>
        <Suspense fallback={<div className="shell"><ResultsLoading label={translate("טוענים מקומות שמתאימים לחיפוש...")} /></div>}>
          <EventsDiscoveryBody sourceEventPlaces={sourceEventPlaces} searchPlaces={searchPlaces} presentation={presentation} language={language} translate={translate} />
        </Suspense>
      </main>
    </PageShell>
  );
}

async function EventsDiscoveryBody({ sourceEventPlaces, searchPlaces, presentation, language, translate }: {
  sourceEventPlaces: EventPlace[];
  searchPlaces: Promise<EventPlace[]>;
  presentation: Awaited<ReturnType<typeof readEventLandingPresentation>>;
  language: SiteLanguage;
  translate: Awaited<ReturnType<typeof serverPublicCopy>>["translate"];
}) {
  const acceptedPlaces = await searchPlaces;
  // Listing rails need a short preview gallery, not every supplier image for
  // every venue. The complete gallery remains available on the place page.
  // Bounding these client props prevents cold multilingual renders from
  // exceeding the Worker resource limit while preserving every venue.
  // Read photos from the same accepted generation as search when available.
  // The bundled cards can outlive a provider's replacement of a gallery.
  const searchPlacesBySlug = new Map(acceptedPlaces.map(place => [place.slug, place]));
  const eventPlaces = sourceEventPlaces.map((place) => {
    const accepted = searchPlacesBySlug.get(place.slug);
    const media = accepted?.image ? accepted : place;
    return {
      ...place,
      image: media.image,
      images: (media.images?.length ? media.images : [media.image]).slice(0, 3),
      description: place.description?.slice(0, 260) || "",
      features: place.features?.slice(0, 6) || [],
    };
  });
  const regions = eventRegionItems(eventPlaces, acceptedPlaces, language);
  const placeFallback = { he: { name: "מקום לאירועים", location: "ישראל", type: "מתחם אירועים" }, en: { name: "Event venue", location: "Israel", type: "Event venue" }, ru: { name: "Площадка для мероприятий", location: "Израиль", type: "Площадка для мероприятий" }, fr: { name: "Lieu événementiel", location: "Israël", type: "Lieu événementiel" } }[language];
  const localizePlace = (place: EventPlace) => ({
    name: localizedBusinessText(place.name, language, translate, latinBusinessAlias(place.name) || placeFallback.name),
    location: localizedBusinessText(place.location, language, translate, latinBusinessAlias(place.location) || placeFallback.location),
    type: localizedBusinessText(place.type, language, translate, placeFallback.type),
  });
  const recommended = eventPlaces.filter((place) => place.image && (place.score || 0) > 0 && (place.reviews || 0) > 0)
    .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.reviews || 0) - (a.reviews || 0));
  const leadingScore = Math.min(9, recommended[Math.min(11, recommended.length - 1)]?.score || 9);
  const leadingEvents = recommended.filter(place => (place.score || 0) >= leadingScore);
  const eventTypes = [...new Set(eventPlaces.map((place) => place.type).filter(Boolean))].slice(0, 12);
  const eventProviders = discoveryItems.filter((item) => item.world === "providers" && item.image
    && /אירוע|קייטרינג|שף|תקליט|מוזיק|צילום|עיצוב|הפקה|בלונים/i.test(`${item.name} ${item.area} ${item.description} ${item.features.join(" ")}`));
  return <>
    <StructuredData data={collectionSchema(presentation.title, presentation.description, localizedPath("/events", language), eventPlaces.map((place) => ({ name: localizePlace(place).name, path: localizedPath(eventPlaceHref(place), language), image: place.image })))} />
    <div className="shell world-popular-searches"><ManagedHomeQuickSearches world="events" /></div>
  <EventQuickSearches eyebrow={presentation.quickSearchEyebrow} title={presentation.quickSearchTitle} items={presentation.quickSearches} />
    <EventLastMinute places={eventLastMinuteProps(eventPlaces)} />
    <section className="section shell event-region-section">
      <div className="section-head">
        <div>
          <span className="eyebrow">{translate("אזורים מבוקשים")}</span>
          <h2>{translate("איפה חוגגים?")}</h2>
        </div>
      </div>
      <EventRegionCarousel items={regions} />
    </section>
    {leadingEvents.length ? <section className="section shell event-discovery-section event-slider-section" aria-labelledby="recommended-events-title"><div className="section-head"><div><span className="eyebrow">{translate("על בסיס דירוגים שפורסמו")}</span><h2 id="recommended-events-title">{translate("מקומות עם חוות דעת מובילות")}</h2></div><div className="event-slider-section__actions"><Link href={localizedPath("/events/search", language)}>{translate("לכל המקומות")}</Link></div></div><EventRail railId="recommended-events-rail" shufflePlaces placeLimit={12} title={translate("מקומות עם חוות דעת מובילות")}>{leadingEvents.map((place) => { const labels = localizePlace(place); return <PlacePreviewCard className="event-rail-card" contact={{ placeId: place.slug, phone: place.contact?.phone, whatsapp: place.contact?.whatsapp, serviceName: place.type }} key={place.slug} name={labels.name} image={place.image} images={place.images} href={localizedPath(eventPlaceHref(place), language)}><span className="event-rail-card__body"><small>{labels.location} · {labels.type}</small><strong>{labels.name}</strong><span>{translate("ציון")} {place.score} {translate("מתוך 10")} · {place.reviews} {translate("חוות דעת")}</span></span></PlacePreviewCard>; })}</EventRail></section> : null}
    {eventTypes.length > 1 ? <section className="section shell event-discovery-section event-slider-section" aria-labelledby="event-types-title"><div className="section-head"><div><h2 id="event-types-title">{translate("מקומות לפי סוג")}</h2></div></div><EventRail railId="event-types-rail" title={translate("סוגי מקומות לאירועים")}>{eventTypes.map((type) => { const places = eventPlaces.filter((place) => place.type === type); const image = places.find((place) => place.image)?.image; const typeLabel = localizedBusinessText(type, language, translate, placeFallback.type); const href = approvedEventVenueTypeHref(type) || eventCombinationHref("כל הארץ", type); return <Link className="event-rail-card event-rail-card--type" key={type} href={localizedPath(href, language)}>{image ? <img src={image} alt="" title="" data-image-role="decorative" loading="lazy" /> : null}<span className="event-rail-card__body"><strong>{typeLabel}</strong><span>{places.length} {translate("מקומות")}</span></span></Link>; })}</EventRail></section> : null}
    {eventProviders.length ? <section className="section shell event-discovery-section event-slider-section" aria-labelledby="event-providers-title"><div className="section-head"><div><h2 id="event-providers-title">{translate("ספקים לאירוע")}</h2></div><div className="event-slider-section__actions"><Link href={localizedPath("/providers", language)}>{translate("לכל הספקים")}</Link></div></div><EventRail railId="event-providers-rail" shufflePlaces placeLimit={12} title={translate("ספקים לאירוע")}>{eventProviders.map((item) => <div className="event-rail-discovery" key={item.id}><DiscoveryCard item={item} /></div>)}</EventRail></section> : null}
    <section className="section section-tint"><div className="shell event-slider-section"><div className="section-head"><div><h2>{translate("מקומות לאירועים")}</h2></div><div className="event-slider-section__actions"><Link href={localizedPath("/events/search", language)}>{translate("לכל המקומות")}</Link></div></div><EventRail railId="event-places-rail" shufflePlaces warmAheadImages title={translate("מקומות לאירועים")}>{eventPlaces.map((place) => { const labels = localizePlace(place); return <PlacePreviewCard className="event-rail-card event-card event-world-card" contact={{ placeId: place.slug, phone: place.contact?.phone, whatsapp: place.contact?.whatsapp, serviceName: place.type }} key={place.slug} name={labels.name} image={place.image} images={place.images} href={localizedPath(eventPlaceHref(place), language)}><span className="event-rail-card__body event-card__body"><small>{labels.type}</small><h3>{labels.name}</h3><p><PinIcon />{labels.location}</p><span>{translate(`עד ${place.guests} אורחים ביחידה הגדולה`)}</span></span></PlacePreviewCard>; })}</EventRail></div></section>
    <section className="section shell event-planning"><div><span className="eyebrow">{translate("בחירה חכמה יותר")}</span><h2>{translate("שלושה דברים שסוגרים לפני שבוחרים מקום")}</h2></div><ol><li><b>01</b><span><strong>{translate("הכמות")}</strong>{translate("מספר משתתפים ריאלי, כולל טווח ביטחון.")}</span></li><li><b>02</b><span><strong>{translate("הסגנון")}</strong>{translate("מסיבה, אירוע משפחתי או מפגש עסקי.")}</span></li><li><b>03</b><span><strong>{translate("הצרכים")}</strong>{translate("מוזיקה, אוכל, חניה ונגישות.")}</span></li></ol></section>
    <SearchAfterResults world="events" discoveryOnly inventory={eventPlaces.map(item => ({ location: item.location, area: item.area, type: item.type, eventTypes: item.eventTypes }))} />
  </>;
}
