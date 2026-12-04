import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageShell } from "../components/page-shell";
import { findFictionalProperty, type EventPlace, type Property } from "../data/site-data";
import { hourlyPlacesFromCatalog, spaPlacesFromSites, discoveryItems } from "../data/world-data";
import { getSpaDetails } from "../data/spa-details";
import type { SpaPlusSite } from "../data/spaplus";
import hourlyCatalog from "../data/sergey-hourly-catalog.json";
import { getProviderDetails } from "../data/provider-details";
import BookingPageClient from "./client-page";
import { supplierLegacySlug, unavailableLegacySearchHref } from "../data/supplier-legacy-links";
import { liveSupplierPlaceDetail, supplierPlaceDetail, type SupplierPlaceDetail } from "../data/supplier-place-detail";
import { publicCatalogCheckoutSummary, publicCatalogDetail, publicCatalogSummaries } from "../lib/public-catalog-read.ts";
import spaLegacyAliases from "../data/spaplus-legacy-aliases.json";
import { serverPublicCopy } from "../i18n/server-public-copy";
import { localizedPath } from "../i18n/locale-routing";

export const metadata: Metadata = {
  title: "הזמנה אונליין",
  description: "בחירת מועד ושליחת הזמנה למקומות, חבילות ושירותים באתר וי פור ויקיישן.",
  alternates: { canonical: "/booking" },
  robots: { index: false, follow: true },
};

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    world?: string;
    place?: string;
    package?: string;
    service?: string;
    offer?: string;
    action?: string;
    from?: string;
    till?: string;
    guests?: string;
    rooms?: string;
    children?: string;
    infants?: string;
    price?: string;
    unitIndex?: string;
    roomID?: string;
    illustrative?: string;
  }>;
};

function countNights(from?: string, till?: string) {
  if (!from || !till) return 0;
  const arrival = Date.parse(`${from}T00:00:00Z`);
  const departure = Date.parse(`${till}T00:00:00Z`);
  if (!Number.isFinite(arrival) || !Number.isFinite(departure) || departure <= arrival) return 0;
  return Math.round((departure - arrival) / 86_400_000);
}

async function resolveBooking(params: Awaited<Props["searchParams"]>) {
  const locale = (await headers()).get("x-vii-locale");
  const prefix = locale && locale !== "he" ? `/${locale}` : "";
  const unavailable = unavailableLegacySearchHref(params.place, params.world === "events" ? "events" : "vacations");
  if (unavailable) redirect(`${prefix}${unavailable}`);
  const mappedSlug = supplierLegacySlug(params.place, params.world === "events" ? "events" : "vacations");
  if (mappedSlug) {
    const query = new URLSearchParams({ place: mappedSlug });
    for (const key of ["world", "from", "till", "guests", "rooms", "children", "infants", "roomID"] as const) if (params[key]) query.set(key, params[key]!);
    redirect(`${prefix}/booking?${query}`);
  }
  const offerId = params.package || params.service || params.offer || "";
  // The public supplier catalog deliberately omits fictional inventory. Its
  // dedicated checkout can still render the existing no-write demonstration.
  const demoProperty = params.world === "vacation"
    ? findFictionalProperty(params.place)
    : undefined;
  const vacationId = /^vacation-([1-9]\d*)$/.exec(params.place || "")?.[1];
  const property = demoProperty || (vacationId
    ? await publicCatalogCheckoutSummary<Property>("vacations", Number(vacationId))
    : params.place?.startsWith("vacation-") || params.world === "vacation"
      ? (await publicCatalogSummaries<Property>("vacations")).find(item => item.slug === params.place)
      : undefined);
  if (property) {
    const selectedUnitIndex = Math.max(0, Number(params.unitIndex || "0") - 1);
    const supplierRoomID = /^vacation-\d+$/.test(property.slug) && Number.isSafeInteger(Number(params.roomID)) && Number(params.roomID) > 0 ? Number(params.roomID) : undefined;
    const staticSupplierDetail = supplierPlaceDetail(property.slug);
    const [currentSupplierDetail, acceptedDetail] = supplierRoomID ? await Promise.all([
      liveSupplierPlaceDetail(property.slug, { forBooking: true }),
      publicCatalogDetail<SupplierPlaceDetail>("vacations", Number(property.slug.slice(9))),
    ]) : [undefined, null];
    const selectedUnit = supplierRoomID
      ? (currentSupplierDetail || acceptedDetail)?.rooms.find((room) => room.id === supplierRoomID)
      : params.unitIndex ? property.roomOptions?.[selectedUnitIndex] : undefined;
    // Catalog records do not authorize prices supplied in a URL.
    const nightlyPrice = property.capacityScope === "unit" || /^vacation-\d+$/.test(property.slug) ? 0 : Number(params.price) || 0;
    const nights = countNights(params.from, params.till);
    const totalPrice = nightlyPrice > 0 && nights > 0 ? nightlyPrice * nights : 0;
    return {
    world: "vacation",
    placeId: property.slug,
    placeName: property.name,
    offerId: supplierRoomID ? `room-${supplierRoomID}` : selectedUnit ? `unit-${selectedUnitIndex + 1}` : offerId,
    offerName: selectedUnit ? `בקשת הזמנה ל${selectedUnit.name}` : "בקשת הזמנה למקום",
    price: totalPrice ? `₪ ${totalPrice.toLocaleString("he-IL")} לכל השהייה` : "מחיר סופי לאחר בחירת תאריך",
    vacationPrice: nightlyPrice > 0 && nights > 0 ? {
      nightlyPrice,
      nights,
      totalPrice,
      guests: Math.max(1, Number(params.guests) || 1),
      wholeProperty: property.scenario === "single" && !selectedUnit,
      taxesIncluded: property.demoOperations?.taxesIncluded === true,
    } : undefined,
    onlineReady: property.capacityScope !== "unit" && Boolean(params.from && params.till && nightlyPrice > 0),
    supplierRoomID,
    supplierRoomVerified: Boolean(supplierRoomID && selectedUnit),
    phone: property.contact?.phone,
    illustrative: property.capacityScope !== "unit" && (params.illustrative === "1" || property.demoOperations?.fictional === true),
    demoProperty: property.demoOperations?.fictional === true,
    placeImage: property.image,
    includedGuests: selectedUnit?.basisGuests || selectedUnit?.guests || property.guests,
    vacationProperty: demoProperty ? undefined : property,
    cancellationTerms: currentSupplierDetail?.policy.cancellationTerms || acceptedDetail?.policy.cancellationTerms || staticSupplierDetail?.policy.cancellationTerms,
    };
  }

  const eventId = /^event-([1-9]\d*)$/.exec(params.place || "")?.[1];
  const eventPlace = eventId ? await publicCatalogCheckoutSummary<EventPlace>("events", Number(eventId))
    : params.place?.startsWith("event-") || params.world === "events"
      ? (await publicCatalogSummaries<EventPlace>("events")).find(item => item.slug === params.place)
      : undefined;
  if (eventPlace) return { world: "events", placeId: eventPlace.slug, placeName: eventPlace.name, offerId, offerName: "הזמנת אירוע", price: "מחיר לפי תאריך והרכב" };

  const spaSites = params.place?.startsWith("spa-") || params.world === "spa"
    ? await publicCatalogSummaries<SpaPlusSite>("spa") : [];
  const hourlyPlaces = params.place?.startsWith("hourly-") || params.world === "hourly"
    ? await publicCatalogSummaries<(typeof hourlyCatalog.places)[number]>("rooms") : [];
  const item = [...spaPlacesFromSites(spaSites), ...hourlyPlacesFromCatalog(hourlyPlaces),
    ...discoveryItems.filter((entry) => entry.world !== "spa" && entry.world !== "hourly")]
    .find((entry) => entry.id === params.place);
  if (!item) notFound();

  if (item.world === "spa") {
    const site = spaSites.find((entry) => `spa-${entry.id}` === item.id);
    const pack = getSpaDetails(item.id, site)?.packages?.find((entry) => entry.id === offerId);
    return {
      world: item.world,
      placeId: item.id,
      placeName: item.name,
      offerId,
      offerName: pack?.title || "חבילת ספא",
      offerAudience: pack?.audience,
      offerDuration: pack?.duration,
      offerIncludes: pack?.includes || [],
      price: pack?.price || item.priceLabel || "מחיר יוצג לפני אישור",
      placeImage: item.image,
    };
  }

  if (item.world === "providers") {
    const service = getProviderDetails(item.id)?.services.find((entry) => entry.id === offerId);
    return { world: item.world, placeId: item.id, placeName: item.name, offerId, offerName: service?.title || "שירות לבחירה", price: item.priceLabel || "מחיר יוצג לפני אישור", placeImage: item.image };
  }

  return { world: item.world, placeId: item.id, placeName: item.name, offerId, offerName: item.world === "hourly" ? "שהייה לפי שעה" : "הזמנת הפעילות", price: item.priceLabel || "מחיר יוצג לפני אישור", placeImage: item.image };
}

export default async function BookingPage({ searchParams }: Props) {
  const params = await searchParams;
  if (!params.place) {
    const { language, translate } = await serverPublicCopy();
    const destinations = [
      ["/search", "נופש"],
      ["/spas", "ספא"],
      ["/hourly", "חדרים לפי שעה"],
      ["/events/search", "אירועים"],
      ["/providers", "ספקים לאירועים"],
    ] as const;
    return <PageShell><main id="main-content" className="shell"><section className="empty-state"><h1>{translate("מתחילים בבחירת מקום")}</h1><p>{translate("בחרו את סוג החוויה, ואנחנו נציג את האפשרויות המתאימות להזמנה.")}</p><div className="favorites-empty__links">{destinations.map(([href, label]) => <Link key={href} href={localizedPath(href, language)}>{translate(label)}</Link>)}</div></section></main></PageShell>;
  }
  if (params.place?.startsWith("spa-") || params.world === "spa") {
    const placeId = (spaLegacyAliases as Record<string, string>)[params.place || ""] || params.place || "";
    const supplierId = /^spa-([1-9]\d*)$/.exec(placeId)?.[1];
    const site = supplierId ? await publicCatalogCheckoutSummary<SpaPlusSite>("spa", Number(supplierId)) : undefined;
    if (!site) notFound();
    const details = getSpaDetails(placeId, site);
    if (!details) notFound();
    const pack = details.packages.find((entry) => entry.id === params.package);
    redirect(`/discover/place/${encodeURIComponent(placeId)}?booking=${encodeURIComponent(pack?.id || "site")}`);
  }
  const booking = await resolveBooking(params);
  return <PageShell variant={booking.world as "vacation" | "events" | "spa" | "hourly" | "providers" | "activities"}>
    <BookingPageClient {...booking} action={params.action || "new"} initialFrom={params.from} initialTill={params.till} initialGuests={params.guests} initialRooms={params.rooms} initialChildren={params.children} initialInfants={params.infants} />
  </PageShell>;
}
