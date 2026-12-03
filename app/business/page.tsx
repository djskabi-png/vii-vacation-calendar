import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import BusinessPage, { BusinessComplementarySections } from "./client-page";
import { getListingOfferings, properties as bundledProperties, propertyFaq, type BusinessWorld, type Property } from "../data/site-data";
import { bundledPublicCatalogSummaries } from "../lib/public-catalog-read.ts";
import { StructuredData } from "../components/structured-data";
import { breadcrumbSchema, faqSchema, lodgingSchema } from "../lib/seo";
import { vacationBreadcrumbTrailForProperty } from "../data/vacation-landings";
import { eventBreadcrumbsForLocation, hourlyBreadcrumbsForLocation } from "../data/world-search-landings";
import { spaBreadcrumbsForLocation } from "../data/spa-search-landings";
import { galleryHeroQuality, galleryHeroSizes, heroImageWidths, responsiveCardMedia } from "../lib/responsive-media";
import { ViewedItemBootstrap } from "../components/viewed-item-bootstrap";
import { currentPeriodOffer } from "../data/last-minute-deals";
import { supplierLegacySlug, unavailableLegacySearchHref } from "../data/supplier-legacy-links";
import { nearbyTrails, trails } from "../data/trail-data";
import { discoveryItems, spaPlacesFromSites } from "../data/world-data";
import type { SpaPlusSite } from "../data/spaplus";
import { managedTrails, managedDiscoveryItems } from "../lib/managed-public-content";
import { readWorldAvailability } from "../lib/world-availability";
import { nearbyRecommendations } from "../lib/nearby-recommendations";
import { serverPublicCopy } from "../i18n/server-public-copy";
import { localizedPath } from "../i18n/locale-routing";
import { attachVerifiedSupplierVideo } from "../lib/verified-supplier-videos";
import InactiveBusinessPage, { inactiveBusinessMetadata } from "../components/inactive-business-page";
import { resolveInactiveVacationProperty, resolveVacationProperty as resolveProperty } from "../lib/vacation-business-route.ts";
import { archivedVacationEditorialPath, decodeLegacyFaq, legacyLandingEditorial, legacySocialMetadata } from "../lib/legacy-landing-editorial.ts";
import { verifiedFacilitiesSlot } from "./verified-property-facilities-slot";

type QueryValue = string | string[] | undefined;
type BusinessParams = { id?: QueryValue; mode?: QueryValue; dates?: QueryValue; from?: QueryValue; till?: QueryValue; guests?: QueryValue; rooms?: QueryValue; adults?: QueryValue; children?: QueryValue; infants?: QueryValue; roomID?: QueryValue; price?: QueryValue; illustrative?: QueryValue; source?: QueryValue; period?: QueryValue };
type Props = { searchParams: Promise<BusinessParams> };

function queryValue(value: QueryValue) {
  return Array.isArray(value) ? value.at(-1) : value;
}

function normalizedParams(params: BusinessParams) {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, queryValue(value)])) as Record<keyof BusinessParams, string | undefined>;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const id = queryValue((await searchParams).id);
  const property = await resolveProperty(id);
  if (!property) {
    const archived = await resolveInactiveVacationProperty(id);
    if (!archived) return { title: "המקום אינו זמין", robots: { index: false, follow: false } };
    const basic = inactiveBusinessMetadata(archived);
    const editorial = await legacyLandingEditorial(archivedVacationEditorialPath(archived.supplierId));
    if (!editorial?.content) return basic;
    const { metaTitle: title, metaDescription: description, indexable } = editorial.content;
    return { ...basic, title, description, robots: { index: indexable, follow: true },
      ...legacySocialMetadata(editorial.tags, archived.canonicalPath, title, description) };
  }
  const { language, translate } = await serverPublicCopy();
  const name = translate(property.name);
  const description = translate(property.description);
  const canonical = localizedPath(`/business?id=${property.slug}`, language);
  return {
    title: name,
    description,
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title: name, description, images: [{ url: property.image, alt: name }] },
    twitter: { card: "summary_large_image", title: name, description, images: [property.image] },
    robots: property.demoOperations?.fictional ? { index: false, follow: false } : undefined,
  };
}

async function BusinessComplementaryContent({ property }: { property: Property }) {
  const attractionsInventory = readWorldAvailability().then(({ attractions }) => {
    if (!attractions) return [];
    const fallback = discoveryItems.filter((item) => item.world === "activities");
    return managedDiscoveryItems(fallback, "attractions").catch(() => fallback);
  });
  const [trailInventory, spaSites, attractions] = await Promise.all([
    managedTrails(trails).catch(() => trails),
    bundledPublicCatalogSummaries<SpaPlusSite>("spa").catch(() => [] as SpaPlusSite[]),
    attractionsInventory,
  ]);
  const complementaryInventory = nearbyRecommendations([...spaPlacesFromSites(spaSites), ...attractions], property, { key: (item) => `${item.world}:${item.id}`, limit: 6 }).items;
  const localTrails = nearbyTrails(property.area, property.location, 6, { inventory: trailInventory, lat: property.lat, lng: property.lng });
  const providers = discoveryItems.filter((item) => item.world === "providers" && item.image);
  const providerInventory = providers;
  return <BusinessComplementarySections property={{ name: property.name, area: property.area, location: property.location, lat: property.lat, lng: property.lng }} trailInventory={localTrails} complementaryInventory={complementaryInventory} providerInventory={providerInventory} />;
}

export default async function Page({ searchParams }: Props) {
  const params = normalizedParams(await searchParams);
  const mappedSlug = supplierLegacySlug(params.id, "vacations");
  if (mappedSlug) {
    const query = new URLSearchParams({ id: mappedSlug });
    for (const key of ["from", "till", "guests", "roomID"] as const) if (params[key]) query.set(key, params[key]!);
    const locale = (await headers()).get("x-vii-locale");
    redirect(`${locale && locale !== "he" ? `/${locale}` : ""}/business?${query}`);
  }
  const unavailable = unavailableLegacySearchHref(params.id, "vacations");
  if (unavailable) {
    const url = new URL(unavailable, "https://vii.spaplus.co");
    for (const key of ["from", "till", "guests", "roomID"] as const) if (params[key]) url.searchParams.set(key, params[key]!);
    const locale = (await headers()).get("x-vii-locale");
    redirect(`${locale && locale !== "he" ? `/${locale}` : ""}${url.pathname}${url.search}`);
  }
  const supplierId = /^vacation-(\d+)$/.exec(params.id || "")?.[1];
  const property = await resolveProperty(params.id);
  if (!property) {
    const archived = await resolveInactiveVacationProperty(params.id);
    if (archived) {
      const editorial = (await legacyLandingEditorial(archivedVacationEditorialPath(archived.supplierId)))?.content;
      return <InactiveBusinessPage place={editorial ? { ...archived, name: editorial.title, description: editorial.body } : archived}
        faq={editorial ? decodeLegacyFaq(editorial.attributes.legacyFaq) || [] : []} />;
    }
    notFound();
  }
  const properties = bundledProperties.map((entry) => entry.slug === property.slug ? property : entry);
  // Public pages render from the accepted platform snapshot. Supplier refreshes
  // belong to the ingestion pipeline and must never sit on the visitor's
  // critical path or turn a slow upstream API into a slow business page.
  // HTML and Flight may be served independently. Pick the same nearby pool for
  // both; the rail rotates that eligible pool once the document is mounted.
  const relatedProperties = nearbyRecommendations(properties, property, { key: (item) => item.slug, exclude: property.slug, limit: 9 }).items;
  const propertyWithVerifiedVideo = attachVerifiedSupplierVideo(property);
  const initialProperty = propertyWithVerifiedVideo;
  const supplierDetailUrl = supplierId ? `/api/vii/place-detail?world=vacations&id=${supplierId}` : undefined;
  const currentOffer = property.capacityScope === "unit" ? undefined : currentPeriodOffer(property.slug, params.period);
  const selectedDatesHaveLivePrice = Boolean(params.from && params.till && Number(params.price) > 0);
  const resolvedPropertyFaq = propertyFaq.map((item, index) => index === 0 && selectedDatesHaveLivePrice
    ? { question: item.question, answer: "הזמינות והמחיר נבדקו לתאריכים ולהרכב שבחרתם, אך המקום אינו נשמר עד להשלמת ההזמנה וקבלת האישור שמוצג בסיום התהליך." }
    : item);
  if (currentOffer && (params.from !== currentOffer.from || params.till !== currentOffer.till || Number(params.price) !== currentOffer.nightlyPrice)) {
    const locale = (await headers()).get("x-vii-locale");
    const prefix = locale && locale !== "he" ? `/${locale}` : "";
    const canonical = new URLSearchParams({
      id: property.slug,
      period: params.period!,
      from: currentOffer.from,
      till: currentOffer.till,
      guests: String(Math.max(1, Number(params.guests) || 2)),
      price: String(currentOffer.nightlyPrice),
      source: params.source || "last-minute",
    });
    redirect(`${prefix}/business?${canonical.toString()}`);
  }
  const requestedWorld = params.mode as BusinessWorld | undefined;
  const initialWorld: BusinessWorld = getListingOfferings(property).some((offering) => offering.world === requestedWorld)
    ? requestedWorld as BusinessWorld
    : getListingOfferings(property)[0].world;
  const primaryWorld = getListingOfferings(property)[0].world;
  const vacationTrail = vacationBreadcrumbTrailForProperty(property, properties);
  const hierarchy = primaryWorld === "events"
    ? [{ name: "ראשי", path: "/" }, { name: "אירועים", path: "/events" }, ...eventBreadcrumbsForLocation(property.area, property.location)]
    : primaryWorld === "spa"
      ? [{ name: "ראשי", path: "/" }, { name: "בתי ספא", path: "/spas" }, ...spaBreadcrumbsForLocation(property.area, property.location)]
      : primaryWorld === "hourly"
        ? [{ name: "ראשי", path: "/" }, { name: "חדרים לפי שעה", path: "/hourly" }, ...hourlyBreadcrumbsForLocation(property.area, property.location)]
        : [...vacationTrail, { name: property.name, path: `/business?id=${property.slug}` }];
  const gallery = property.images.filter(Boolean);
  const firstPhoto = gallery[0] ? responsiveCardMedia(gallery[0], galleryHeroQuality, heroImageWidths) : null;
  return <>
    {firstPhoto ? <link rel="preload" as="image" href={firstPhoto.srcSet ? undefined : firstPhoto.src} imageSrcSet={firstPhoto.srcSet} imageSizes={firstPhoto.srcSet ? galleryHeroSizes(gallery.length) : undefined} fetchPriority="high" /> : null}
    <ViewedItemBootstrap id={property.slug} world={initialWorld} name={property.name} location={`${property.location}, ${property.area}`} image={property.image} href={`/business?id=${property.slug}${initialWorld === primaryWorld ? "" : `&mode=${initialWorld}`}`} meta={property.guests > 0 ? `${property.type} · עד ${property.guests} אורחים${property.capacityScope === "unit" ? " ביחידה הגדולה" : ""}` : property.type} />
    {!property.demoOperations?.fictional ? <StructuredData data={lodgingSchema(property)} /> : null}
    <StructuredData data={breadcrumbSchema([
      ...hierarchy,
      { name: property.name, path: `/business?id=${property.slug}` },
    ])} />
    <StructuredData data={faqSchema(resolvedPropertyFaq)} />
    <BusinessPage initialSlug={property.slug} initialProperty={initialProperty} relatedProperties={relatedProperties} verifiedFacilities={verifiedFacilitiesSlot(property.slug)} complementaryContent={<Suspense fallback={<section className="section property-complements" aria-busy="true" />}><BusinessComplementaryContent property={property} /></Suspense>} faqItems={resolvedPropertyFaq} supplierDetailUrl={supplierDetailUrl} initialWorld={initialWorld} initialDates={params.dates} initialFrom={params.from} initialTill={params.till} initialGuests={params.guests} initialRooms={params.rooms} initialChildren={params.children} initialInfants={params.infants} initialRoomID={params.roomID} initialPrice={params.price} initialIllustrative={params.illustrative === "1"} initialSource={params.source} initialPeriod={params.period} />
  </>;
}
