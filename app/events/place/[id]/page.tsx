import type { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import EventPlacePage from "../client-page";
import { eventPlaceHref, eventPlaces as bundledEventPlaces, type EventPlace } from "../../../data/site-data";
import { bundledPublicCatalogSelectedSummaries, publicCatalogSelectedSummaries } from "../../../lib/public-catalog-read.ts";
import { StructuredData } from "../../../components/structured-data";
import { breadcrumbSchema, eventVenueSchema } from "../../../lib/seo";
import { ViewedItemBootstrap } from "../../../components/viewed-item-bootstrap";
import { supplierLegacySlug, unavailableLegacySearchHref } from "../../../data/supplier-legacy-links";
import { validDate } from "../../../lib/vii-live-search";
import { eventBreadcrumbsForLocation } from "../../../data/world-search-landings";
import { providerProfiles } from "../../../data/world-data";
import { serverLocalePath, serverPublicCopy } from "../../../i18n/server-public-copy";
import { localizedEventPlace } from "../../../i18n/localized-event-place";
import { Suspense } from "react";
import { EventRelatedSlot } from "../related-slot";
import InactiveBusinessPage, { inactiveBusinessMetadata } from "../../../components/inactive-business-page";
import { inactiveBusiness } from "../../../lib/inactive-business-archive.ts";
import { eventPlaceWithPublicGallery } from "../share-cover";
import { verifiedFacilitiesSlot } from "../../../business/verified-property-facilities-slot";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; guests?: string }> };

const resolvePlace = cache(async (id: string) => {
  const mappedSlug = supplierLegacySlug(id, "events");
  const locale = (await headers()).get("x-vii-locale");
  const prefix = locale && locale !== "he" ? `/${locale}` : "";
  if (mappedSlug) redirect(`${prefix}/events/place/${mappedSlug}`);
  const unavailable = unavailableLegacySearchHref(id, "events");
  if (unavailable) redirect(`${prefix}${unavailable}`);
  const supplierId = /^event-(\d+)$/.exec(id)?.[1];
  let [selected] = supplierId
    ? await bundledPublicCatalogSelectedSummaries<EventPlace>("events", [Number(supplierId)])
    : [];
  if (supplierId && !selected) [selected] = await publicCatalogSelectedSummaries<EventPlace>("events", [Number(supplierId)]);
  const place = supplierId ? selected : bundledEventPlaces.find((item) => item.slug === id);
  return place;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = (await params).id;
  const place = await resolvePlace(id);
  if (!place) {
    const supplierId = Number(/^event-(\d+)$/.exec(id)?.[1]);
    const archived = supplierId ? await inactiveBusiness("events", supplierId) : null;
    return archived ? inactiveBusinessMetadata(archived) : { title: "המקום אינו זמין", robots: { index: false, follow: false } };
  }
  const canonical = await serverLocalePath(eventPlaceHref(place));
  const { language, translate } = await serverPublicCopy();
  const localized = localizedEventPlace(place, language, translate);
  const title = localized.name;
  const description = localized.description;
  const shareCover = (await eventPlaceWithPublicGallery(place)).image;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, description, images: shareCover ? [{ url: shareCover, alt: title }] : undefined },
    twitter: { card: "summary_large_image", title, description, images: shareCover ? [shareCover] : undefined },
  };
}

export default async function Page({ params, searchParams }: Props) {
  const id = (await params).id;
  const supplierId = /^event-(\d+)$/.exec(id)?.[1];
  const place = await resolvePlace(id);
  if (!place) {
    const archived = supplierId ? await inactiveBusiness("events", Number(supplierId)) : null;
    if (archived) return <InactiveBusinessPage place={archived} />;
    notFound();
  }
  const selection = await searchParams;
  const datedEvent = validDate(selection.from) && /^\d+$/.test(selection.guests || "")
    && Number(selection.guests) > 0 && Number(selection.guests) <= 1000;
  // Preserve the existing canonical business redirect for undated visits.
  // Dated event visits must recheck the event supplier, not a vacation quote.
  if (place.sourcePropertySlug && !datedEvent) redirect(eventPlaceHref(place));
  const { language, translate } = await serverPublicCopy();
  const publicPlace = await eventPlaceWithPublicGallery(place);
  const localized = localizedEventPlace(publicPlace, language, translate);
  const relatedContent = <Suspense fallback={null}><EventRelatedSlotAsync place={place} /></Suspense>;
  return <>
    <ViewedItemBootstrap id={place.slug} world="events" name={place.name} location={`${place.location}, ${place.area}`} image={publicPlace.image} href={eventPlaceHref(place)} meta={`${place.type} · עד ${place.guests} אורחים${place.capacityScope === "unit" ? " ביחידה הגדולה" : ""}`} />
    <StructuredData data={eventVenueSchema(localized)} />
    <StructuredData data={breadcrumbSchema([
      { name: "ראשי", path: "/" },
      { name: "אירועים", path: "/events/" },
      ...eventBreadcrumbsForLocation(place.area, place.location),
      { name: localized.name, path: eventPlaceHref(place) },
    ])} />
    <EventPlacePage initialSlug={place.slug} initialPlace={publicPlace} relatedContent={relatedContent} providerInventory={providerProfiles}
      verifiedFacilities={verifiedFacilitiesSlot(place.slug)}
      supplierDetailUrl={supplierId ? `/api/vii/place-detail?world=events&id=${supplierId}` : undefined} />
  </>;
}

async function EventRelatedSlotAsync({ place }: { place: EventPlace }) {
  const places = bundledEventPlaces.map((entry) => entry.slug === place.slug ? place : entry);
  return <EventRelatedSlot place={place} places={places} />;
}
