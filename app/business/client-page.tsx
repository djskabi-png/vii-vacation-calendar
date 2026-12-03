"use client";
import { useContactVisibility, useWorldAvailability } from "../components/world-availability-provider";

/* eslint-disable @next/next/no-img-element */

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ModernDateInput } from "../components/modern-date-input";
import { Info, Play } from "lucide-react";
import { GalleryActionContent } from "../components/gallery-action-content";
import Link from "next/link";
import { UnifiedAmenityList } from "../components/unified-amenity-list";
import { resolvedBusinessFeatureGroups, propertyAmenityGroupsForDisplay, preserveVerifiedPlaceFacilities, withWholePropertyFacilities } from "../lib/live-business-amenities";
import { BreadcrumbTrail } from "../components/breadcrumb-trail";
import { vacationBreadcrumbForLocation, vacationBreadcrumbTrailForProperty } from "../data/vacation-landings";
import { eventBreadcrumbsForLocation, hourlyBreadcrumbsForLocation } from "../data/world-search-landings";
import { spaBreadcrumbsForLocation } from "../data/spa-search-landings";
import { CalendarDemo, currentSiteDay } from "../calendar-demo";
import { DeferredListingMap } from "../components/deferred-listing-map";
import { PageShell } from "../components/page-shell";
import { PropertyCard, resolveAvailabilityForStay, type ResolvedAvailability } from "../components/property-card";
import { DiscoveryCard } from "../components/discovery-card";
import { ListingAccessibility } from "../components/listing-accessibility";
import { SleepingArrangements } from "../components/sleeping-arrangements";
import { VerifiedSleepingDetails } from "../components/verified-sleeping-details";
import { totalBedroomCountFromRooms, verifiedSleepingRoomsFromProperty } from "../lib/verified-sleeping-rooms";
import type { BusinessWorld, ListingFeatureGroup, Property } from "../data/site-data";
import type { DiscoveryItem } from "../data/world-data";
import { getListingOfferings } from "../lib/listing-offerings";
import { vacationGuestCapacity } from "../lib/vacation-inventory";
import { nearbyTrails, type Trail } from "../data/trail-data";
import { nearbyRecommendations, nearbyRecommendationCopy } from "../lib/nearby-recommendations";
import { HomeMobileRail } from "../components/home-mobile-rail";
import { TrailCard } from "../components/trail-card";
import { GalleryExperience } from "../components/gallery-experience";
import { generalPlaceGallery, unitGalleryTopicKey } from "../components/gallery-selection";
import { orderedVacationSupplierRooms } from "../data/verified-vacation-room-order";
import { useGalleryDeepLink } from "../components/use-gallery-deep-link";
import { GuestReviewStudio } from "../components/guest-review-studio";
import { WhatsAppLeadButton } from "../components/whatsapp-lead-button";
import { ListingContactPreview, SampleListingDisclosure } from "../components/listing-contact-preview";
import { DetailReviewSummary, DetailStickyDock, type DetailSectionLink } from "../components/detail-sticky-dock";
import { ModernSelect } from "../components/modern-select";
import { FavoriteButton } from "../components/favorite-button";
import { ShareButton } from "../components/share-dialog";
import { CalendarIcon, PinIcon } from "../site-header";
import { VacationBookingHub } from "../components/vacation-booking-hub";
import { normalizeReviewSummary } from "../lib/review-summary";
import { useLegacyAvailability } from "../components/use-legacy-availability";
import { useViiStayQuote } from "../components/use-vii-stay-quote";
import { useViiUnitQuotes } from "../components/use-vii-unit-quotes";
import { useViiStayCalendar } from "../components/use-vii-stay-calendar";
import { assessCalendarStay } from "../lib/vii-stay-calendar";
import { resolveSupplierAvailability } from "../lib/resolve-supplier-availability";
import { collapseVacationPartyRooms, isWholePropertySupplierUnit, vacationPartyForGuestCount } from "../lib/vacation-party";
import { legacyAvailabilitySourceFor } from "../lib/legacy-availability-sources";
import { ViewedItemTracker } from "../components/viewed-item-tracker";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";
import { latinBusinessAlias, localizedBusinessList, localizedBusinessText } from "../i18n/localized-business-content";
import { publishedLastMinuteDeal } from "../data/last-minute-deals";
import { UnitDetailsDialog } from "../components/unit-details-dialog";
import { PropertyGallery } from "../components/property-gallery";
import { FloatingContactActions } from "../components/floating-contact-actions";
import { SearchAfterResults } from "../components/search-after-results";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail";
import { useDeferredSupplierDetail } from "../components/use-deferred-supplier-detail";
import { trackBusinessEvent } from "../lib/analytics";
import { DirectPhoneLink } from "../components/direct-phone-link";
import { FeatureIcon } from "../components/feature-icon";
import { legacyPlaceFeatureGroups } from "../data/legacy-place-feature-groups";
import { RoomSleepingPreview } from "../components/room-sleeping-preview";
import { ViewportResilientImage } from "../components/viewport-resilient-image";
import { UnitPreviewGallery } from "../components/unit-preview-gallery";
import { useSectionActivation } from "../components/use-section-activation";
import "./property-performance.css";

function bedroomLabel(count: number) {
  return count === 1 ? "חדר שינה אחד" : `${count} חדרי שינה`;
}

const worldLabels: Record<BusinessWorld, string> = {
  vacation: "נופש ולינה",
  events: "אירועים",
  hourly: "שהייה לפי שעה",
  spa: "ספא",
};

function formatInitialStay(from: string | undefined, till: string | undefined, language: SiteLanguage) {
  if (!from || !till) return "בחרו תאריכים";
  const arrival = new Date(`${from}T12:00:00`);
  const departure = new Date(`${till}T12:00:00`);
  if (Number.isNaN(arrival.getTime()) || Number.isNaN(departure.getTime())) return "בחרו תאריכים";
  const locale: Record<SiteLanguage, string> = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" };
  const separator: Record<SiteLanguage, string> = { he: " עד ", en: " to ", ru: " – ", fr: " au " };
  const format = new Intl.DateTimeFormat(locale[language], { day: "numeric", month: "numeric" });
  return `${format.format(arrival)}${separator[language]}${format.format(departure)}`;
}

function demoAvailabilityForDate(date: Date) {
  const today = currentSiteDay();
  if (date < today) return { kind: "past" as const, units: 0, label: "תאריך שעבר" };
  const epochDay = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  const open = Math.floor(epochDay / 2) % 2 === 0;
  return open
    ? { kind: "open" as const, units: 1, label: "פנוי" }
    : { kind: "busy" as const, units: 0, label: "תפוס" };
}

function demoNightlyPrice(from: string, weekday: number, weekend: number) {
  const date = new Date(`${from}T12:00:00`);
  return date.getDay() === 4 || date.getDay() === 5 ? weekend : weekday;
}

function roomBookingHref(bookingQuery: string, index: number, nightlyPrice: number) {
  const params = new URLSearchParams(bookingQuery);
  params.set("unitIndex", String(index + 1));
  params.set("price", String(nightlyPrice));
  return `/booking?${params.toString()}`;
}

export default function BusinessPage({ initialProperty, relatedProperties, verifiedFacilities, complementaryContent, trailInventory = [], complementaryInventory = [], providerInventory = [], faqItems, supplierDetail: initialSupplierDetail, supplierDetailUrl, initialWorld = "vacation", initialDates, initialFrom, initialTill, initialGuests = "2", initialRooms, initialChildren, initialInfants, initialRoomID, initialPrice, initialIllustrative = false, initialSource, initialPeriod }: { initialSlug: string; initialProperty: Property; relatedProperties: Property[]; verifiedFacilities?: ReactNode; complementaryContent?: ReactNode; trailInventory?: Trail[]; complementaryInventory?: DiscoveryItem[]; providerInventory?: DiscoveryItem[]; faqItems: Array<{ question: string; answer: string }>; supplierDetail?: SupplierPlaceDetail; supplierDetailUrl?: string; initialWorld?: BusinessWorld; initialDates?: string; initialFrom?: string; initialTill?: string; initialGuests?: string; initialRooms?: string; initialChildren?: string; initialInfants?: string; initialRoomID?: string; initialPrice?: string; initialIllustrative?: boolean; initialSource?: string; initialPeriod?: string }) {
  const supplierDetail = useDeferredSupplierDetail(supplierDetailUrl, initialSupplierDetail);
  const { language, translate } = useSiteLanguage();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const revealBookingOnClose = useRef(false);
  useEffect(() => {
    if (calendarOpen || !revealBookingOnClose.current) return;
    const frame = window.requestAnimationFrame(() => {
      revealBookingOnClose.current = false;
      const summary = document.getElementById("booking-summary");
      summary?.scrollIntoView({ block: "start", behavior: "instant" });
      summary?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [calendarOpen]);
  const openStayCalendar = useCallback(() => {
    delete (window as Window & { __viiEarlyCalendarIntent?: { url: string; at: number } }).__viiEarlyCalendarIntent;
    setCalendarOpen(true);
  }, []);
  const [dates, setDates] = useState(initialDates || "");
  const displayDates = dates || formatInitialStay(initialFrom, initialTill, language);
  const [dateRange, setDateRange] = useState({ from: initialFrom || "", till: initialTill || "" });
  const [guests, setGuests] = useState(Math.max(1, Number(initialGuests) || 2));
  const [selectedPrice, setSelectedPrice] = useState(initialPrice || "");
  const { galleryOpen, galleryStart, galleryTab, galleryTopic, openGallery, closeGallery, updateGallerySelection } = useGalleryDeepLink();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [aboutCanExpand, setAboutCanExpand] = useState(false);
  const aboutDescriptionRef = useRef<HTMLParagraphElement>(null);
  const [failedRoomImages, setFailedRoomImages] = useState<Set<string>>(() => new Set());
  const markRoomImageFailed = useCallback((src: string) => setFailedRoomImages((current) => {
    if (current.has(src)) return current;
    const next = new Set(current);
    next.add(src);
    return next;
  }), []);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedRoomIndex, setSelectedRoomIndex] = useState<number | null>(null);
  const [mapActivated, setMapActivated] = useState(false);
  const locationMapVisible = useSectionActivation("location", !mapActivated);
  const closeUnitDetails = useCallback(() => setSelectedRoomIndex(null), []);
  const supplierProperty = useMemo<Property>(() => {
    const base = initialProperty;
    if (!supplierDetail) {
      const featureGroups = base.featureGroups?.length ? base.featureGroups : legacyPlaceFeatureGroups(base.slug);
      return featureGroups?.length ? { ...base, featureGroups } : base;
    }
    const supplierBedrooms = supplierDetail ? totalBedroomCountFromRooms(supplierDetail.rooms) : 0;
    const supplierFeatureGroups = (supplierDetail.featureGroups || []).filter((group) => group.title.trim() && group.items.length);
    const supplierFeatures = [...new Set([...(supplierDetail.features || []), ...supplierFeatureGroups.flatMap((group) => group.items)])];
    const hasSupplierPropertyAmenities = supplierFeatureGroups.length > 0 || supplierFeatures.length > 0;
    return { ...base, name: supplierDetail.name || base.name, image: supplierDetail.images[0] || base.image,
      images: supplierDetail.images.length ? supplierDetail.images : base.images, location: supplierDetail.location || base.location, area: supplierDetail.area || base.area,
      lat: supplierDetail.lat ?? base.lat, lng: supplierDetail.lng ?? base.lng, guests: supplierDetail.guests || base.guests,
      units: supplierDetail.units || base.units, bedrooms: supplierBedrooms || base.bedrooms, contact: { ...base.contact, ...(supplierDetail.phone ? { phone: supplierDetail.phone } : {}), ...(supplierDetail.whatsapp ? { whatsapp: supplierDetail.whatsapp } : {}) },
      galleryGroups: supplierDetail.galleryGroups?.length ? supplierDetail.galleryGroups : base.galleryGroups,
      description: supplierDetail.summary || base.description,
      roomOptions: supplierDetail.rooms.length ? orderedVacationSupplierRooms(base.slug, supplierDetail.rooms).map((room) => ({ name: room.name, quantity: room.quantity, guests: room.guests,
        maxAdults: room.maxAdults, maxKids: room.maxKids, showKidsAndAdults: room.showKidsAndAdults, basisGuests: room.basisGuests, roomType: room.roomType,
        bedrooms: room.bedrooms, builtArea: room.builtArea, totalArea: room.totalArea, area: room.area, image: room.images?.[0] || "", images: room.images || [], features: room.features,
        featureGroups: room.featureGroups,
        ...(room.id ? { supplierRoomID: room.id } : {}) })) : base.roomOptions,
      featureGroups: hasSupplierPropertyAmenities ? supplierFeatureGroups : legacyPlaceFeatureGroups(base.slug) || base.featureGroups,
      features: hasSupplierPropertyAmenities ? supplierFeatures : base.features,
      highlights: supplierDetail.highlights?.length ? supplierDetail.highlights.map((label) => ({ label, icon: "default" as const })) : base.highlights };
  }, [initialProperty, supplierDetail]);
  const property = useMemo(() => ({ ...supplierProperty, ...generalPlaceGallery(supplierProperty) }), [supplierProperty]);
  const visibleReviewSummary = useMemo(() => normalizeReviewSummary({
    count: supplierDetail?.reviewCount ?? property.reviews,
    score: supplierDetail?.reviewScore ?? property.score,
    list: supplierDetail?.reviews?.length ? supplierDetail.reviews : property.reviewHighlights,
  }), [property.reviewHighlights, property.reviews, property.score, supplierDetail]);
  const businessCopy = {
    he: { name: "מקום אירוח מאומת", location: "ישראל", description: (name: string, location: string) => `${name} הוא מקום אירוח ב${location}. בעמוד תוכלו לראות תמונות, מתקנים, יחידות, זמינות ודרכי הזמנה.`, unit: "יחידת אירוח", feature: "מתקן במקום", faqQuestion: "מידע חשוב על המקום", faqAnswer: "הפרטים העדכניים, הזמינות ותנאי ההזמנה מאושרים מול המקום.", policy: "תנאי הביטול והשינויים נמסרים לפני אישור ההזמנה והתשלום.", cancellationTitle: (name: string) => `מדיניות הביטול של ${name}`, originalPolicy: "המדיניות המקורית של המקום", checkIn: "כניסה", checkOut: "עזיבה", checkOutSat: "עזיבה בשבת", confirmHours: "יש לאשר את השעות מול המקום.", locationTitle: (name: string, location: string, area: string) => `המיקום של ${name} ב${location}, ${area}`, endcap: "אפשר להשוות מקומות נוספים באזור, לבחור מסלול לטיול או למצוא שירות שמגיע עד מקום האירוח.", moreArea: "עוד מקומות באזור" },
    en: { name: "Verified stay", location: "Israel", description: (name: string, location: string) => `${name} is a verified stay in ${location}. Explore its photos, amenities, units, availability and booking options on this page.`, unit: "Accommodation unit", feature: "Property amenity", faqQuestion: "Important property information", faqAnswer: "Current details, availability and booking terms are confirmed directly with the property.", policy: "Cancellation and change terms are provided before the booking and payment are confirmed.", cancellationTitle: (name: string) => `${name} cancellation policy`, originalPolicy: "The property policy is shown below in its original Hebrew", checkIn: "Check-in", checkOut: "Check-out", checkOutSat: "Saturday check-out", confirmHours: "Please confirm the hours with the property.", locationTitle: (name: string, location: string, area: string) => `Location of ${name} in ${location}, ${area}`, endcap: "Compare more stays nearby, choose a walking route or find a service that comes directly to your accommodation.", moreArea: "More stays in" },
    ru: { name: "Проверенное размещение", location: "Израиль", description: (name: string, location: string) => `${name} — проверенный вариант размещения в регионе ${location}. Здесь собраны фотографии, удобства, варианты проживания, наличие и способы бронирования.`, unit: "Вариант размещения", feature: "Удобство объекта", faqQuestion: "Важная информация об объекте", faqAnswer: "Актуальные сведения, наличие и условия бронирования подтверждаются непосредственно объектом.", policy: "Условия отмены и изменений сообщаются до подтверждения бронирования и оплаты.", cancellationTitle: (name: string) => `Правила отмены для ${name}`, originalPolicy: "Ниже приведены правила объекта в оригинале на иврите", checkIn: "Заезд", checkOut: "Выезд", checkOutSat: "Выезд в субботу", confirmHours: "Подтвердите время непосредственно у объекта.", locationTitle: (name: string, location: string, area: string) => `Расположение ${name}: ${location}, ${area}`, endcap: "Сравните другие варианты поблизости, выберите маршрут для прогулки или найдите услугу с выездом к месту проживания.", moreArea: "Другие варианты в регионе" },
    fr: { name: "Hébergement vérifié", location: "Israël", description: (name: string, location: string) => `${name} est un hébergement vérifié situé en ${location}. Consultez les photos, les équipements, les unités, les disponibilités et les options de réservation.`, unit: "Unité d’hébergement", feature: "Équipement sur place", faqQuestion: "Informations importantes sur l’établissement", faqAnswer: "Les informations, les disponibilités et les conditions de réservation sont confirmées directement avec l’établissement.", policy: "Les conditions d’annulation et de modification sont communiquées avant la confirmation et le paiement.", cancellationTitle: (name: string) => `Politique d’annulation de ${name}`, originalPolicy: "La politique de l’établissement est affichée ci-dessous dans sa version originale en hébreu", checkIn: "Arrivée", checkOut: "Départ", checkOutSat: "Départ le samedi", confirmHours: "Veuillez confirmer les horaires auprès de l’établissement.", locationTitle: (name: string, location: string, area: string) => `Emplacement de ${name} à ${location}, ${area}`, endcap: "Comparez d’autres hébergements à proximité, choisissez un itinéraire de promenade ou trouvez un service qui se déplace jusqu’à votre hébergement.", moreArea: "Autres hébergements dans la région" },
  }[language];
  const safeBusinessText = (value: string | undefined | null, fallback: string) => localizedBusinessText(value, language, translate, fallback);
  const localizedPropertyName = safeBusinessText(property.name, latinBusinessAlias(property.name) || businessCopy.name);
  const localizedArea = safeBusinessText(property.area, businessCopy.location);
  const localizedLocation = safeBusinessText(property.location, localizedArea);
  const localizedDescription = safeBusinessText(property.description, businessCopy.description(localizedPropertyName, localizedLocation));
  useLayoutEffect(() => {
    const description = aboutDescriptionRef.current;
    if (!description) return;
    const measureOverflow = () => {
      const probe = description.cloneNode(true) as HTMLParagraphElement;
      Object.assign(probe.style, {
        position: "fixed",
        insetInlineStart: "-10000px",
        top: "0",
        width: `${description.clientWidth}px`,
        height: "auto",
        maxHeight: "none",
        margin: "0",
        visibility: "hidden",
        pointerEvents: "none",
        display: "block",
        overflow: "visible",
        webkitLineClamp: "unset",
        webkitBoxOrient: "unset",
      });
      document.body.appendChild(probe);
      const fullHeight = probe.scrollHeight;
      Object.assign(probe.style, { display: "-webkit-box", overflow: "hidden", webkitLineClamp: "3", webkitBoxOrient: "vertical" });
      const collapsedHeight = probe.clientHeight;
      probe.remove();
      const canExpand = fullHeight > collapsedHeight + 1;
      setAboutCanExpand(canExpand);
      if (!canExpand) setAboutExpanded(false);
    };
    measureOverflow();
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(description);
    return () => observer.disconnect();
  }, [localizedDescription]);
  const breadcrumbPrefixes = {
    he: { events: "מקומות לאירועים ב", spa: "ספא ב", hourly: "חדרים לפי שעה ב", vacation: "נופש ב" },
    en: { events: "Event venues in ", spa: "Spas in ", hourly: "Hourly rooms in ", vacation: "Stays in " },
    ru: { events: "Площадки для мероприятий в ", spa: "Спа в ", hourly: "Почасовые номера в ", vacation: "Отдых в " },
    fr: { events: "Lieux événementiels à ", spa: "Spas à ", hourly: "Chambres à l’heure à ", vacation: "Séjours à " },
  }[language];
  const localizedLocationBreadcrumbs = (items: Array<{ name: string; path?: string }>, prefix: string) => items.map((item) => {
    const rawLocation = item.path ? new URL(item.path, "https://vii.local").searchParams.get("location") : null;
    const localized = rawLocation ? safeBusinessText(rawLocation, latinBusinessAlias(rawLocation) || businessCopy.location) : businessCopy.location;
    return { ...item, name: `${prefix}${localized}` };
  });
  const localizedMapProperty: Property = { ...property, name: localizedPropertyName, location: localizedLocation, area: localizedArea, description: localizedDescription };
  const localizedGalleryProperty: Property = {
    ...localizedMapProperty,
    roomOptions: property.roomOptions?.map((room, index) => ({ ...room, name: safeBusinessText(room.name, `${businessCopy.unit} ${index + 1}`) })),
    sleepingArrangements: property.sleepingArrangements?.map((room, index) => ({ ...room, name: safeBusinessText(room.name, `${businessCopy.unit} ${index + 1}`) })),
  };
  const localizeRelatedProperty = (item: Property): Property => ({
    ...item,
    name: safeBusinessText(item.name, latinBusinessAlias(item.name) || businessCopy.name),
    location: safeBusinessText(item.location, businessCopy.location),
    area: safeBusinessText(item.area, businessCopy.location),
    description: safeBusinessText(item.description, businessCopy.description(latinBusinessAlias(item.name) || businessCopy.name, businessCopy.location)),
    type: safeBusinessText(item.type, businessCopy.name),
    features: localizedBusinessList(item.features, language, translate),
    highlights: item.highlights?.map((highlight) => ({ ...highlight, label: safeBusinessText(highlight.label, businessCopy.feature) })),
  });
  useEffect(() => { trackBusinessEvent("page_view", { placeId: property.slug, placeName: property.name, world: initialWorld }); }, [initialWorld, property.name, property.slug]);
  const offerings = useMemo(() => getListingOfferings(property), [property]);
  const [worldSelection, setWorldSelection] = useState<{ slug: string; world: BusinessWorld } | null>(null);
  const initialActiveWorld = offerings.some((offering) => offering.world === initialWorld) ? initialWorld : offerings[0].world;
  const activeWorld = worldSelection?.slug === property.slug
    && offerings.some((offering) => offering.world === worldSelection.world)
    ? worldSelection.world
    : initialActiveWorld;
  const activeOffering = offerings.find((offering) => offering.world === activeWorld) || offerings[0];
  const vacationMaxGuests = vacationGuestCapacity(property);
  const hasSelectedDates = Boolean(dateRange.from && dateRange.till);
  const selectedStay = hasSelectedDates ? { from: dateRange.from, till: dateRange.till, guests } : null;
  const supplierSiteID = /^vacation-(\d+)$/.exec(property.slug)?.[1];
  const [amenityState, setAmenityState] = useState<{ supplierSiteID?: string; groups: ListingFeatureGroup[] | null; settled: boolean }>(() => ({
    supplierSiteID,
    groups: null,
    settled: !supplierSiteID,
  }));
  const liveFeatureGroups = amenityState.supplierSiteID === supplierSiteID ? amenityState.groups : null;
  const featureGroupsSettled = amenityState.supplierSiteID === supplierSiteID ? amenityState.settled : !supplierSiteID;
  useEffect(() => {
    let active = true;
    if (!supplierSiteID) return;
    const controller = new AbortController();
    fetch(`/api/vii/business-amenities?id=${encodeURIComponent(supplierSiteID)}&v=3`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("amenities_unavailable");
        const payload = await response.json() as { groups?: ListingFeatureGroup[] };
        if (!Array.isArray(payload.groups)) throw new Error("invalid_amenities");
        if (active) setAmenityState({
          supplierSiteID,
          groups: payload.groups.filter((group) => group && typeof group.title === "string" && Array.isArray(group.items) && group.items.length),
          settled: true,
        });
      })
      .catch(() => { if (active) setAmenityState({ supplierSiteID, groups: null, settled: true }); });
    return () => { active = false; controller.abort(); };
  }, [supplierSiteID]);
  const siteToday = currentSiteDay();
  const calendarFrom = `${siteToday.getFullYear()}-${String(siteToday.getMonth() + 1).padStart(2, "0")}-${String(siteToday.getDate()).padStart(2, "0")}`;
  const supplierRooms = useMemo(() => {
    const party = vacationPartyForGuestCount(guests, Number(initialChildren) || 0, Number(initialInfants) || 0, Number(initialRooms) || 1);
    return isWholePropertySupplierUnit(property) ? collapseVacationPartyRooms(party) : party;
  }, [guests, initialChildren, initialInfants, initialRooms, property.scenario, property.units]);
  const highlightedSupplierRoomID = Number.isSafeInteger(Number(initialRoomID)) && Number(initialRoomID) > 0
    && property.roomOptions?.some((room) => room.supplierRoomID === Number(initialRoomID)) ? Number(initialRoomID) : undefined;
  // A deal card may identify the room that produced its snapshot, but the
  // property page must re-evaluate the whole complex. The authoritative
  // search chooses the current bookable room; the calendar evaluates every
  // other unit for the same dates without assigning that room's price to it.
  const supplierQuote = useViiStayQuote(supplierSiteID ? Number(supplierSiteID) : null, dateRange.from, dateRange.till, guests, supplierRooms);
  const hasVerifiedSupplierQuote = Boolean(supplierSiteID && supplierQuote.status === "ready" && supplierQuote.quote?.availability === "available" && (supplierQuote.quote.nightlyPrice ?? 0) > 0);
  // An explicit contact-only listing stays in that mode while a retained date
  // is checked. Only an actual priced and available quote can override it.
  const canQuerySupplierDates = property.onlineAvailability !== false || hasVerifiedSupplierQuote;
  const supplierCalendar = useViiStayCalendar(supplierSiteID && canQuerySupplierDates ? Number(supplierSiteID) : null, (calendarOpen || hasSelectedDates) && activeWorld === "vacation", calendarFrom, guests);
  const calendarMatchesQuoteParty = supplierRooms.length === 1 && !supplierRooms[0].children && !supplierRooms[0].infants;
  const calendarForEditor = useMemo(() => {
    const calendar = supplierCalendar.calendar;
    // The calendar price API accepts only an adult count. It cannot quote
    // a mixed or split party. The exact quote can still price that selection.
    return calendar && !calendarMatchesQuoteParty ? { ...calendar, prices: [] } : calendar;
  }, [calendarMatchesQuoteParty, supplierCalendar.calendar]);
  const supplierUnitRoomIDs = useMemo(() => [...new Set((property.roomOptions || [])
    .filter((room) => room.supplierRoomID && guests <= room.guests)
    .map((room) => room.supplierRoomID!))], [guests, property.roomOptions]);
  const supplierUnitQuotes = useViiUnitQuotes(supplierSiteID && canQuerySupplierDates ? Number(supplierSiteID) : null, dateRange.from, dateRange.till, guests, supplierRooms, supplierUnitRoomIDs);
  const supplierCalendarStay = useMemo(() => supplierCalendar.calendar && hasSelectedDates
    ? assessCalendarStay(supplierCalendar.calendar, dateRange.from, dateRange.till)
    : null, [dateRange.from, dateRange.till, hasSelectedDates, supplierCalendar.calendar]);
  // The calendar is room inventory, independent of party or price. Only use
  // it as fallback evidence when one known available room fits the adults.
  const calendarConfirmsParty = calendarMatchesQuoteParty
    && supplierCalendarStay?.allowed
    && supplierCalendarStay.roomIDs.some((roomID) => supplierUnitRoomIDs.includes(roomID));
  const supplierAvailableRoomIDs = supplierCalendarStay?.allowed ? supplierCalendarStay.roomIDs : supplierQuote.roomIDs;
  const liveLegacyAvailability = useLegacyAvailability(property, selectedStay);
  const verifiedLastMinuteDeal = activeWorld === "vacation" && selectedStay
    ? publishedLastMinuteDeal({ slug: property.slug, period: initialPeriod, from: selectedStay.from, till: selectedStay.till, guests, nightlyPrice: Number(selectedPrice) || 0 })
    : null;
  const resolvedAvailability = supplierSiteID
    ? resolveSupplierAvailability(supplierQuote.quote, calendarConfirmsParty ? supplierCalendarStay : null, dateRange.from, dateRange.till)
    : verifiedLastMinuteDeal || liveLegacyAvailability.quote || resolveAvailabilityForStay(property, selectedStay, "/business", null);
  const usesLiveLegacyAvailability = Boolean(legacyAvailabilitySourceFor(property.slug));
  const vacationAvailabilityMode: "live" | "demo" | "inquiry" = supplierCalendar.status === "phone_only" && !hasVerifiedSupplierQuote ? "inquiry"
    : ((supplierSiteID && canQuerySupplierDates) || usesLiveLegacyAvailability) ? "live" : property.demoOperations?.fictional ? "demo" : "inquiry";
  const canCheckVacationDates = activeWorld === "vacation" && vacationAvailabilityMode !== "inquiry" && property.guests > 0;
  useLayoutEffect(() => {
    const intent = (window as Window & { __viiEarlyCalendarIntent?: { url: string; at: number } }).__viiEarlyCalendarIntent;
    if (canCheckVacationDates && intent?.url === location.pathname + location.search && Date.now() - intent.at < 10_000) openStayCalendar();
  }, [canCheckVacationDates, openStayCalendar, property.slug]);
  const effectiveVacationAvailability = vacationAvailabilityMode !== "inquiry" ? resolvedAvailability : null;
  // A quote supplied in a link is useful only for properties without a live source.
  // For migrated listings the source response always wins, so an old shared link
  // cannot display a stale or manipulated amount as a current price.
  const resolvedSelectedPrice = effectiveVacationAvailability?.nightlyPrice
    ? String(effectiveVacationAvailability.nightlyPrice)
    : vacationAvailabilityMode === "demo" ? selectedPrice : "";
  const hasSelectedPrice = Boolean(resolvedSelectedPrice && Number(resolvedSelectedPrice) > 0);
  const verifiedSupplierRoomID = supplierQuote.roomIDs.length === 1 && property.roomOptions?.some((room) => room.supplierRoomID === supplierQuote.roomIDs[0]) ? supplierQuote.roomIDs[0] : undefined;
  const vacationOnlineReady = activeWorld === "vacation" && vacationAvailabilityMode !== "inquiry" && hasSelectedDates && effectiveVacationAvailability?.availability === "available" && hasSelectedPrice && (!supplierSiteID || supplierQuote.onlineBooking && supplierQuote.roomIDs.length === 1 && Boolean(verifiedSupplierRoomID));
  const vacationPhoneFallback = activeWorld === "vacation" && !vacationOnlineReady;
  const vacationRequest = activeWorld === "vacation" && !vacationOnlineReady;
  const onlineBooking = activeWorld === "vacation" ? vacationOnlineReady : activeOffering.bookingMode !== "call-only";
  const phoneBooking = activeOffering.bookingMode === "call-only" || activeOffering.bookingMode === "online-or-call";
  const contactVisibility = useContactVisibility(activeWorld, property.slug);
  const phoneHref = contactVisibility.phone && property.contact?.phone ? `tel:${property.contact.phone.replace(/[^\d+]/g, "")}` : undefined;
  const bookingQuery = new URLSearchParams({ world: activeWorld, place: property.slug, ...(dateRange.from ? { from: dateRange.from } : {}), ...(dateRange.till ? { till: dateRange.till } : {}), guests: String(guests), ...(initialRooms ? { rooms: initialRooms } : {}), ...(initialChildren ? { children: initialChildren } : {}), ...(initialInfants ? { infants: initialInfants } : {}), ...(resolvedSelectedPrice ? { price: resolvedSelectedPrice } : {}), ...(supplierSiteID && supplierQuote.roomIDs.length === 1 ? { roomID: String(supplierQuote.roomIDs[0]) } : {}), ...(verifiedLastMinuteDeal ? { period: initialPeriod || "last-minute", source: initialSource || "last-minute" } : {}), ...(initialIllustrative || property.demoOperations?.fictional || effectiveVacationAvailability?.illustrative ? { illustrative: "1" } : {}) }).toString();
  const ownerWhatsapp = contactVisibility.whatsapp ? property.contact?.whatsapp : undefined;
  const bookingActionHref = vacationPhoneFallback ? "#booking-summary" : `/booking?${bookingQuery}`;
  const verifiedSleepingRooms = useMemo(() => verifiedSleepingRoomsFromProperty({
    rooms: property.roomOptions || [],
    galleryGroups: supplierProperty.galleryGroups,
    scenario: property.scenario,
    availableUnitCounts: supplierCalendarStay?.allowed ? supplierCalendarStay.availableUnitCounts : undefined,
  }), [supplierProperty.galleryGroups, property.roomOptions, property.scenario, supplierCalendarStay]);
  const sectionLinks = useMemo<DetailSectionLink[]>(() => [
    { href: "#about", label: translate("על המקום") },
    ...(property.roomOptions?.length ? [{ href: "#rooms" as const, label: translate(property.scenario === "multi" ? "סוויטות ויחידות" : "מבנה המקום") }] : []),
    ...(verifiedSleepingRooms.length || property.bedrooms ? [{ href: "#sleeping" as const, label: translate("איפה ישנים") }] : []),
    { href: "#features", label: translate("מאפיינים") },
    { href: "#location", label: translate("מיקום") },
    { href: "#faq", label: translate("שאלות ותשובות") },
    { href: "#reviews", label: translate("חוות דעת") },
    { href: "#policies", label: translate("חשוב לדעת") },
  ], [property.bedrooms, property.features, property.roomOptions?.length, property.scenario, translate, verifiedSleepingRooms.length]);
  const roomQuantity = property.roomOptions?.reduce((total, room) => total + room.quantity, 0) || 0;
  const areaHighlights = (property.roomOptions || []).flatMap((room) => {
    const builtArea = room.builtArea || room.area;
    const totalArea = room.totalArea;
    return [
      totalArea ? { label: `גודל המתחם ${totalArea} מ״ר` } : null,
      builtArea && builtArea !== totalArea ? { label: `שטח בנוי ${builtArea} מ״ר` } : null,
    ].filter((item): item is { label: string } => Boolean(item));
  }).filter((highlight, index, items) => items.findIndex((item) => item.label === highlight.label) === index);
  const highlights = [...areaHighlights, ...(property.highlights?.length ? property.highlights : property.features.map((label) => ({ label })))]
    .filter((highlight, index, items) => items.findIndex((item) => item.label === highlight.label) === index)
    .slice(0, 5);
  const featureGroups = preserveVerifiedPlaceFacilities(
    withWholePropertyFacilities(resolvedBusinessFeatureGroups(liveFeatureGroups, property.featureGroups), property, supplierDetail?.rooms),
    legacyPlaceFeatureGroups(property.slug),
    property.slug,
  );
  // Place cards can carry unit previews. Before the supplier detail settles,
  // use accepted shared groups and never use a card preview as shared facts.
  const flatSharedFeatures = supplierSiteID ? supplierDetail?.features || [] : property.features;
  const displayFeatureGroups = propertyAmenityGroupsForDisplay(
    featureGroups,
    flatSharedFeatures,
    [...(property.highlights || []).map((highlight) => highlight.label), ...(property.roomOptions || []).flatMap((room) => room.features || [])],
    language,
  );
  const propertyAmenityGroups = displayFeatureGroups.map((group) => ({
    title: localizedBusinessList([group.title], language, translate)[0] || translate("מאפיינים נוספים"),
    items: localizedBusinessList(group.items, language, translate),
  }));
  const placeGalleryImages = property.images;
  const regionalVacationLanding = useMemo(() => vacationBreadcrumbForLocation(property.area), [property.area]);
  const unitCopy = {
    he: { available: "פנויה בתאריכים שבחרתם", unavailable: "לא פנויה בתאריכים שבחרתם", inquiry: "זמינות ומחיר באישור המקום", error: "לא הצלחנו לבדוק כרגע", combination: "פנויה כחלק מהשילוב המומלץ", tooSmall: "אינה מספיקה לבדה להרכב", quick: "הזמנה מהירה של", otherDate: "בדיקת תאריך אחר", enquire: "פנייה לבירור זמינות", retry: "בדיקה חוזרת", check: "בדיקת זמינות", dates: "בדיקת תאריכים ל", perNight: "ללילה", total: "לכל השהייה" },
    en: { available: "Available for your selected dates", unavailable: "Unavailable for your selected dates", inquiry: "Availability and price confirmed by the property", error: "We could not check right now", combination: "Available in the recommended combination", tooSmall: "Cannot host the whole party alone", quick: "Quick book", otherDate: "Check another date", enquire: "Enquire about availability", retry: "Try again", check: "Check availability for", dates: "Check dates for", perNight: "per night", total: "for the entire stay" },
    ru: { available: "Доступна на выбранные даты", unavailable: "Недоступна на выбранные даты", inquiry: "Наличие и цену подтвердит объект", error: "Не удалось проверить сейчас", combination: "Доступна в рекомендуемой комбинации", tooSmall: "Не вмещает всю группу", quick: "Быстро забронировать", otherDate: "Проверить другую дату", enquire: "Уточнить наличие", retry: "Повторить проверку", check: "Проверить доступность", dates: "Проверить даты для", perNight: "за ночь", total: "за всё проживание" },
    fr: { available: "Disponible aux dates choisies", unavailable: "Indisponible aux dates choisies", inquiry: "Disponibilité et prix confirmés par l’établissement", error: "Vérification impossible pour le moment", combination: "Disponible dans la combinaison recommandée", tooSmall: "Ne suffit pas seule pour le groupe", quick: "Réservation rapide", otherDate: "Vérifier une autre date", enquire: "Demander la disponibilité", retry: "Réessayer", check: "Vérifier la disponibilité de", dates: "Vérifier les dates pour", perNight: "par nuit", total: "pour tout le séjour" },
  }[language];
  const unitActionLabel = (prefix: string, unitName: string) => language === "he" ? `${prefix}${unitName}` : `${prefix} ${unitName}`;
  const numberLocale = language === "he" ? "he-IL" : language === "en" ? "en-GB" : language === "ru" ? "ru-RU" : "fr-FR";

  function chooseWorld(world: BusinessWorld) {
    setWorldSelection({ slug: property.slug, world });
    const url = new URL(window.location.href);
    if (world === offerings[0].world) url.searchParams.delete("mode");
    else url.searchParams.set("mode", world);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function openLocationMap() {
    setMapActivated(true);
    window.requestAnimationFrame(() => document.getElementById("location")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <PageShell variant={activeWorld} searchPlace={{ name: localizedPropertyName, location: localizedLocation }}>
      <main id="main-content" className="property-page">
        <ViewedItemTracker id={property.slug} world={activeWorld} name={property.name} location={`${property.location}, ${property.area}`} image={property.image} href={`/business?id=${property.slug}${activeWorld === offerings[0].world ? "" : `&mode=${activeWorld}`}`} meta={property.guests > 0 ? `${property.type} · עד ${property.guests} אורחים${property.capacityScope === "unit" ? " ביחידה הגדולה" : ""}` : property.type} />
        <BreadcrumbTrail items={activeWorld === "events"
          ? [{ name: "ראשי", path: "/" }, { name: "אירועים", path: "/events" }, ...localizedLocationBreadcrumbs(eventBreadcrumbsForLocation(property.area, property.location), breadcrumbPrefixes.events), { name: localizedPropertyName }]
          : activeWorld === "spa"
            ? [{ name: "ראשי", path: "/" }, { name: "בתי ספא", path: "/spas" }, ...localizedLocationBreadcrumbs(spaBreadcrumbsForLocation(property.area, property.location), breadcrumbPrefixes.spa), { name: localizedPropertyName }]
            : activeWorld === "hourly"
              ? [{ name: "ראשי", path: "/" }, { name: "חדרים לפי שעה", path: "/hourly" }, ...localizedLocationBreadcrumbs(hourlyBreadcrumbsForLocation(property.area, property.location), breadcrumbPrefixes.hourly), { name: localizedPropertyName }]
              : [...vacationBreadcrumbTrailForProperty(property, [property, ...(relatedProperties || [])]), { name: localizedPropertyName }]} />

        <section className="shell property-title">
          <div><span className="eyebrow">{safeBusinessText(property.type, businessCopy.name)} · {safeBusinessText(activeOffering.label, translate(worldLabels[activeWorld]))}</span><h1>{localizedPropertyName}</h1>{typeof property.lat === "number" && typeof property.lng === "number" ? <button className="property-location-action" type="button" onClick={openLocationMap} aria-label={`${translate("פתיחת מפת המקום")}: ${localizedLocation}, ${localizedArea}`}><PinIcon />{localizedLocation}, {localizedArea}</button> : <p><PinIcon />{localizedLocation}, {localizedArea}</p>}{property.demoOperations?.fictional ? <SampleListingDisclosure /> : null}</div>
          <div className="property-title__side">
            <div className="property-title__actions property-title__actions--contact">
              {property.demoOperations?.fictional && !vacationOnlineReady ? <ListingContactPreview placeName={property.name} className="listing-contact-preview--title" /> : null}
              {phoneHref ? <DirectPhoneLink phone={contactVisibility.phone ? property.contact?.phone : undefined} placeName={localizedPropertyName} className="property-phone-action" tracking={{ placeId: property.slug, placeName: property.name, world: activeWorld, placement: "property_detail" }} /> : null}
              {ownerWhatsapp ? <WhatsAppLeadButton world={activeWorld} placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={activeOffering.label} includeServiceInMessage={false} initialDate={dateRange.from} initialTill={dateRange.till} initialGuests={guests} buttonClassName="property-whatsapp-action" /> : null}
              <ShareButton title={property.name} image={property.image} />
            </div>
            {activeWorld === "vacation" ? null : onlineBooking ? <Link className="button primary" href={bookingActionHref}>הזמנה אונליין</Link> : property.contact?.phone ? <Link className="button primary" href="#booking-summary">טלפון להזמנה</Link> : null}
          </div>
        </section>

        {offerings.length > 1 ? <section className="shell multiworld-offerings" aria-labelledby="multiworld-title">
          <div><h2 id="multiworld-title">מה תרצו לעשות במקום?</h2><p>המידע על המקום נשאר זהה. הזמינות, המחיר ותהליך ההזמנה משתנים לפי הבחירה.</p></div>
          <div className="multiworld-offerings__options" role="group" aria-label="בחירת סוג הזמנה">
            {offerings.map((offering) => <button key={offering.world} type="button" aria-pressed={activeWorld === offering.world} className={activeWorld === offering.world ? "active" : ""} onClick={() => chooseWorld(offering.world)}><span>{translate(worldLabels[offering.world])}</span><strong>{translate(offering.label)}</strong><small>{translate(offering.summary)}</small></button>)}
          </div>
        </section> : null}

        <div className="shell property-gallery-wrap">
          <PropertyGallery images={placeGalleryImages} name={localizedPropertyName} onOpen={(index) => openGallery("all", index)} />
          <FavoriteButton compact className="property-gallery__favorite" id={property.slug} world={activeWorld} name={localizedPropertyName} location={`${localizedLocation}, ${localizedArea}`} image={property.image} href={`/business?id=${property.slug}${activeWorld === offerings[0].world ? "" : `&mode=${activeWorld}`}`} meta={safeBusinessText(property.type, businessCopy.name)} />
        </div>
        {property.videos?.some(video => video.embedUrl) ? <div className="shell property-video-action">
          <button type="button" className="button secondary" onClick={() => openGallery("videos", 0)}><Play size={17} aria-hidden="true" />{translate("סרטונים")}</button>
        </div> : null}
        <DetailReviewSummary
          className="shell detail-mobile-review-summary"
          rating={visibleReviewSummary.score}
          reviewCount={visibleReviewSummary.count}
          outOfTenLabel={translate("מתוך 10")}
          reviewsLabel={translate("חוות דעת")}
          numberLocale={numberLocale}
        />

        {property.demoOperations?.fictional && property.videos?.[0] ? <section className="shell palumbo-media-story" aria-labelledby="palumbo-media-title">
          <header><div><h2 id="palumbo-media-title">רואים את הווילה לפני שבוחרים</h2><p>סיור מלא, חדרים, חללים ותמונות אורחים במקום אחד.</p></div><button type="button" data-gallery-trigger className="button secondary gallery-action-button" onClick={() => openGallery("all", 0)} aria-label="פתיחת הגלריה המלאה" title="פתיחת הגלריה המלאה"><GalleryActionContent label="פתיחת הגלריה המלאה" /></button></header>
          <div className="palumbo-media-story__grid">
            <article className="palumbo-media-story__video"><video controls playsInline preload="metadata" poster={property.videos[0].poster} aria-label={property.videos[0].title}><source src={property.videos[0].src} type="video/mp4" /></video><div><span>סיור בווידאו</span><h3>{property.videos[0].title}</h3><p>עוברים בין החללים ומכירים את מבנה הווילה לפני הבחירה.</p></div></article>
            <aside className="palumbo-media-story__guests"><div className="palumbo-media-story__guests-heading"><span className="eyebrow">גלריית אורחים</span><h3>רגעים מהאירוח</h3><p>תמונות אורחים מוצגות לאחר אימות ואישור לפרסום.</p></div><div>{property.guestPhotos?.map((photo, index) => <button type="button" data-gallery-trigger key={`guest:${index}:${photo.author}:${photo.src}`} onClick={() => openGallery("guests", 0)}><img src={photo.src} alt={photo.alt} title={photo.alt} /><span>{photo.author}</span></button>)}</div></aside>
          </div>
        </section> : null}

        <DetailStickyDock
          name={localizedPropertyName}
          sections={sectionLinks}
          onlineHref={activeWorld === "vacation" ? (canCheckVacationDates ? "#booking-summary" : undefined) : onlineBooking || vacationPhoneFallback ? bookingActionHref : undefined}
          onOnlineAction={canCheckVacationDates ? openStayCalendar : undefined}
          calendarLaunch={canCheckVacationDates}
          onlineLabel={activeWorld === "events" ? "בדיקת תאריך לאירוע" : activeWorld === "vacation" ? "בדיקת תאריך והזמנה" : "הזמנה אונליין"}
          phone={phoneBooking || (activeWorld === "vacation" && !canCheckVacationDates) ? property.contact?.phone : undefined}
          rating={visibleReviewSummary.score}
          reviewCount={visibleReviewSummary.count}
          outOfTenLabel={translate("מתוך 10")}
          reviewsLabel={translate("חוות דעת")}
          numberLocale={numberLocale}
        />

        <div className={`shell property-layout ${activeWorld === "vacation" ? "property-layout--vacation" : ""}`}>
          <div className="property-content">
            <section id="about" className={`property-about${aboutExpanded ? " is-expanded" : ""}`}><h2>{translate("על המקום")}</h2><p ref={aboutDescriptionRef} id="property-about-description" className="property-about__description">{localizedDescription}</p>{aboutCanExpand ? <button className="property-about__toggle" type="button" aria-controls="property-about-description" aria-expanded={aboutExpanded} onClick={() => setAboutExpanded((value) => !value)}>{translate(aboutExpanded ? "סגור" : "פתח עוד")}</button> : null}<div className="feature-chips audience-chips">{localizedBusinessList(property.audiences, language, translate).map((audience) => <span key={audience}>{translate("מתאים ל")} {audience}</span>)}</div>{highlights.length ? <div className="property-highlights" aria-label={translate("הדברים הבולטים במקום")}>{highlights.flatMap((highlight) => { const label = safeBusinessText(highlight.label, ""); return label ? [<article key={highlight.label}><FeatureIcon label={highlight.label} className="property-highlight-icon" /><strong>{label}</strong></article>] : []; })}</div> : null}</section>

            {activeWorld === "vacation" && property.guests > 0 ? <VacationBookingHub
              property={property}
              dates={displayDates}
              from={dateRange.from}
              till={dateRange.till}
              guests={guests}
              maxGuests={vacationMaxGuests}
              selectedPrice={resolvedSelectedPrice}
              availability={effectiveVacationAvailability}
              availabilityStatus={supplierSiteID ? supplierQuote.status : vacationAvailabilityMode === "live" ? liveLegacyAvailability.status : vacationAvailabilityMode === "demo" ? "ready" : "idle"}
              availabilityMode={vacationAvailabilityMode}
              bookingEnabled={!supplierSiteID || supplierQuote.onlineBooking && Boolean(verifiedSupplierRoomID)}
              bookingHref={`/booking?${bookingQuery}`}
              ownerWhatsapp={ownerWhatsapp}
              phone={property.contact?.phone}
              phoneHref={phoneHref}
              illustrative={initialIllustrative || vacationAvailabilityMode === "demo" || Boolean(effectiveVacationAvailability?.illustrative)}
              onOpenCalendar={openStayCalendar}
              onGuestsChange={setGuests}
              onRetryAvailability={supplierSiteID ? supplierQuote.retry : liveLegacyAvailability.retry}
            /> : activeWorld === "vacation" ? <section id="booking-summary" className="property-about"><h2>בירור אירוח</h2><p>פרטי היחידות והקיבולת עדיין לא נמסרו. אפשר לפנות למקום לבירור.</p>{phoneHref ? <a className="button primary" href={phoneHref}>שיחה עם המקום</a> : null}</section> : null}

            {property.roomOptions?.length ? <section id="rooms" className="units-section" aria-labelledby="units-heading-title">
              <div className={`units-heading${property.scenario === "multi" ? " units-heading--overview" : ""}`}>
                <div>
                  <span className="eyebrow">פרטי הלינה במקום</span>
                  <h2 id="units-heading-title">{translate(property.scenario === "multi" ? "הסוויטות והיחידות" : "מבנה המקום")}</h2>
                </div>
                {property.scenario === "multi" ? <span className="units-total">{roomQuantity === 1 ? "יחידת אירוח אחת" : `${roomQuantity} יחידות אירוח`}</span> : null}
              </div>
              {property.scenario === "single" ? <p className="units-total units-total--single">המקום כולו עומד לרשותכם</p> : null}
              <div className="room-card-list">
                {property.roomOptions.map((room, roomIndex) => {
                  // A place sold as one whole property has one live quote. Its
                  // editorial room entry is descriptive, not a separately priced
                  // inventory unit, so it must reuse that quote.
                  const supplierUnitQuote = room.supplierRoomID ? supplierUnitQuotes.quotes[room.supplierRoomID] : undefined;
                  const roomAvailability = supplierSiteID
                    ? supplierUnitQuote?.quote || undefined
                    : property.scenario === "single" && usesLiveLegacyAvailability
                    ? effectiveVacationAvailability
                    : effectiveVacationAvailability?.units?.find((unit) => unit.index === roomIndex);
                  const availableIdenticalUnits = room.supplierRoomID && supplierCalendarStay?.allowed
                    ? Math.min(room.quantity, supplierCalendarStay.availableUnitCounts[room.supplierRoomID] || 0)
                    : undefined;
                  // The property-level quote is the authoritative answer for the
                  // selected stay. Unit metadata must never claim availability
                  // when that current quote is explicitly unavailable.
                  const overallStayUnavailable = hasSelectedDates && effectiveVacationAvailability?.availability === "unavailable";
                  const roomAvailable = vacationAvailabilityMode !== "inquiry" && !overallStayUnavailable && (availableIdenticalUnits !== undefined
                    ? availableIdenticalUnits > 0
                    : roomAvailability?.availability === "available" || supplierAvailableRoomIDs.includes(room.supplierRoomID || 0));
                  const roomUnavailable = vacationAvailabilityMode !== "inquiry" && (overallStayUnavailable || (availableIdenticalUnits !== undefined
                    ? availableIdenticalUnits === 0
                    : roomAvailability?.availability === "unavailable"));
                  const roomCapacity = roomAvailability && "maxGuests" in roomAvailability ? roomAvailability.maxGuests || room.guests : room.guests;
                  const roomFitsParty = guests <= roomCapacity;
                  const roomInRecommendation = Boolean(effectiveVacationAvailability?.recommendation?.items.some((item) => item.index === roomIndex));
                  const roomNightlyPrice = roomAvailability?.nightlyPrice || 0;
                  const roomTotalPrice = (roomAvailability && "totalPrice" in roomAvailability ? roomAvailability.totalPrice : undefined) || (roomNightlyPrice && dateRange.from && dateRange.till ? roomNightlyPrice * Math.max(1, Math.round((Date.parse(`${dateRange.till}T12:00:00`) - Date.parse(`${dateRange.from}T12:00:00`)) / 86_400_000)) : 0);
                  const minimumStayRestriction = roomAvailability && "unavailableReason" in roomAvailability && roomAvailability.unavailableReason === "min_nights" && roomAvailability.minimumNights
                    ? `נדרשים לפחות ${roomAvailability.minimumNights} לילות. בחרו תאריך עזיבה מאוחר יותר`
                    : "";
                  const unitTopic = unitGalleryTopicKey(property.roomOptions!, roomIndex);
                  const roomStatus = vacationAvailabilityMode === "inquiry"
                    ? unitCopy.inquiry
                    : overallStayUnavailable
                    ? unitCopy.unavailable
                    : availableIdenticalUnits !== undefined && availableIdenticalUnits > 0
                    ? "יש זמינות בתאריכים שבחרתם"
                    : supplierSiteID && supplierUnitQuotes.status === "loading" && roomFitsParty
                      ? "מעדכנים זמינות ומחיר"
                    : supplierSiteID && supplierUnitQuote?.status === "ready" && minimumStayRestriction
                      ? minimumStayRestriction
                    : supplierSiteID && supplierUnitQuote?.status === "error"
                      ? unitCopy.error
                      : roomAvailable && roomFitsParty
                        ? unitCopy.available
                        : roomAvailable && roomInRecommendation
                          ? unitCopy.combination
                          : roomAvailable
                            ? unitCopy.tooSmall
                            : roomUnavailable ? unitCopy.unavailable : unitCopy.error;
                  const canBookRoom = vacationAvailabilityMode === "live" && (supplierSiteID ? supplierUnitQuote?.status : liveLegacyAvailability.status) === "ready" && roomAvailable && roomFitsParty && roomNightlyPrice > 0 && (!supplierSiteID || supplierUnitQuote?.onlineBooking === true);
                  const unitBookingQuery = new URLSearchParams(bookingQuery);
                  if (supplierSiteID && room.supplierRoomID) {
                    unitBookingQuery.set("roomID", String(room.supplierRoomID));
                    unitBookingQuery.set("price", String(roomNightlyPrice));
                  }
                  const localizedRoomName = safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`);
                  const sleepingPreviewGroups = verifiedSleepingRoomsFromProperty({ rooms: [room], scenario: "single" })
                    .filter(group => group.details.length)
                    .map(group => ({ title: group.name, items: group.details }));
                  const highlightedFromDeal = room.supplierRoomID === highlightedSupplierRoomID;
                  return <article className={`room-card${roomAvailable ? " room-card--available" : roomUnavailable ? " room-card--unavailable" : ""}${highlightedFromDeal ? " room-card--highlighted" : ""}${vacationAvailabilityMode === "inquiry" ? " room-card--inquiry" : ""}`} key={unitTopic}>
                  <div className="room-card__identity"><span>{highlightedFromDeal ? "היחידה שממנה הגעתם · כל יחידות המתחם נבדקות" : safeBusinessText(property.type, businessCopy.name)}</span><h3>{localizedRoomName}</h3></div>
                  {room.images?.length ? <UnitPreviewGallery key={`${property.slug}:${room.supplierRoomID || roomIndex}`} images={room.images} roomName={localizedRoomName} propertyName={localizedPropertyName} onOpen={(index) => openGallery("units", index, unitTopic)} /> : room.image && !failedRoomImages.has(room.image) ? <button className="room-card__image" type="button" data-gallery-trigger onClick={() => openGallery("units", 0, unitTopic)} aria-label={`${translate("פתיחת גלריית")} ${localizedRoomName}`}><ViewportResilientImage src={room.image} alt={`${localizedRoomName}, ${localizedPropertyName}`} title={`${localizedRoomName}, ${localizedPropertyName}`} width="960" height="640" loading="lazy" decoding="async" onFailure={() => markRoomImageFailed(room.image)} /><span>{translate("תמונת היחידה")}</span></button> : <div className="room-card__image room-card__image--missing room-card__image--unavailable" role="img" aria-label={`${translate("אין תמונה זמינה עבור")} ${localizedRoomName}`}><span>{translate("תמונה לא זמינה")}</span></div>}
                  <div className="room-card__body">
                    <div className="room-card__facts"><span>{translate(`עד ${room.guests} אורחים`)}</span>{room.roomType ? <span>{translate(room.roomType)}</span> : null}{room.quantity > 1 ? <span>{room.quantity} יחידות זהות מסוג זה</span> : null}{room.bedrooms > 0 ? <span>{translate(bedroomLabel(room.bedrooms))}</span> : null}<button className="room-card__more" type="button" onClick={() => setSelectedRoomIndex(roomIndex)}><Info aria-hidden="true" size={18} />{translate("כל פרטי היחידה")}</button></div>
                    {sleepingPreviewGroups.length ? <RoomSleepingPreview roomName={localizedRoomName} groups={sleepingPreviewGroups} bedroomCount={room.bedrooms} /> : null}
                    {room.builtArea || room.area || room.totalArea ? <div className="room-card__area" aria-label={translate(property.scenario === "single" ? "גודל המתחם" : "גודל היחידה")}><strong>{translate(property.scenario === "single" ? "גודל המתחם" : "גודל היחידה")}</strong><div>{room.builtArea || room.area ? <span>{translate("שטח בנוי")} <b>{room.builtArea || room.area} {translate("מ״ר")}</b></span> : null}{room.totalArea ? <span>{translate("שטח כללי")} <b>{room.totalArea} {translate("מ״ר")}</b></span> : null}</div></div> : null}
                    {activeWorld === "vacation" && (hasSelectedDates || vacationAvailabilityMode === "inquiry") ? <div className="room-card__availability" role="status"><strong>{vacationAvailabilityMode === "inquiry" ? "הזמינות ביחידה זו נבדקת בטלפון" : roomStatus}</strong>{room.quantity > 1 && availableIdenticalUnits !== undefined ? <small>{availableIdenticalUnits} מתוך {room.quantity} יחידות זהות פנויות בתאריכים שנבחרו</small> : room.quantity > 1 ? <small>{room.quantity} יחידות זהות מסוג זה</small> : null}{vacationAvailabilityMode === "live" && roomNightlyPrice ? <span><bdi dir="ltr">₪&nbsp;{roomNightlyPrice.toLocaleString(numberLocale)}</bdi> {unitCopy.perNight}{room.basisGuests ? ` ${translate("עד")} ${room.basisGuests} ${translate("אורחים")}` : ""}{roomTotalPrice ? <> · <bdi dir="ltr">₪&nbsp;{roomTotalPrice.toLocaleString(numberLocale)}</bdi> {unitCopy.total}</> : null}</span> : null}</div> : null}
                    <div className="room-card__actions">{activeWorld === "vacation"
                      ? canCheckVacationDates && supplierSiteID && !overallStayUnavailable && (supplierQuote.status === "loading" || supplierUnitQuotes.status === "loading") ? <div className="room-card__contact-actions"><strong className="room-card__contact-title">מעדכנים זמינות ומחיר</strong></div>
                        : canBookRoom ? <Link className="button primary" href={supplierSiteID ? `/booking?${unitBookingQuery.toString()}` : roomBookingHref(bookingQuery, roomIndex, roomNightlyPrice)}>{unitCopy.quick} {safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`)}</Link>
                        : canCheckVacationDates && supplierSiteID && roomAvailable && roomFitsParty ? <div className="room-card__contact-actions"><strong className="room-card__contact-title">{translate("הזמנות בטלפון")}</strong>{phoneHref ? <a className="button primary" href={phoneHref} aria-label={`${translate("חיוג להזמנה במספר")} ${property.contact?.phone}`}>{property.contact?.phone}</a> : null}{ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={`פנייה עבור ${safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`)}`} initialDate={dateRange.from} initialTill={dateRange.till} initialGuests={guests} buttonLabel={translate("שלחו הודעה בוואטסאפ")} buttonClassName="stay-card__contact stay-card__contact--whatsapp" /> : null}</div>
                        : !canCheckVacationDates ? <div className="room-card__contact-actions"><strong className="room-card__contact-title">{translate("הזמינות נבדקת ישירות מול המקום")}</strong>{phoneHref ? <a className="button primary" href={phoneHref}>{translate("התקשרו למקום")}</a> : null}{ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={`${unitCopy.check} ${safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`)}`} initialDate={dateRange.from} initialTill={dateRange.till} initialGuests={guests} buttonLabel={translate("שלחו הודעה בוואטסאפ")} buttonClassName="stay-card__contact stay-card__contact--whatsapp" /> : null}</div>
                            : (supplierSiteID ? supplierUnitQuote?.status === "error" : liveLegacyAvailability.status === "error") ? <button className="button secondary" type="button" onClick={supplierSiteID ? supplierUnitQuotes.retry : liveLegacyAvailability.retry}>{unitCopy.retry}</button>
                              : roomUnavailable ? <button className="button secondary" type="button" data-vii-calendar-launch onClick={openStayCalendar}>{unitCopy.otherDate}</button>
                                : roomAvailable && !roomFitsParty && ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={`בדיקת שילוב יחידות עם ${safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`)}`} initialDate={dateRange.from} initialTill={dateRange.till} initialGuests={guests} buttonLabel="בדיקת שילוב יחידות" buttonClassName="button secondary" />
                                  : <button className="button secondary" type="button" data-vii-calendar-launch onClick={openStayCalendar}>{hasSelectedDates ? `${unitCopy.check} ${safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`)}` : unitActionLabel(unitCopy.dates, safeBusinessText(room.name, `${businessCopy.unit} ${roomIndex + 1}`))}</button>
                      : onlineBooking ? <Link className="button primary" href={bookingActionHref}>הזמנה אונליין</Link> : phoneHref ? <Link className="button primary" href="#booking-summary">טלפון להזמנה</Link> : null}</div>
                  </div>
                </article>;
                })}
              </div>
            </section> : null}

            <section id="features" className="feature-section">
              <h2>{translate("מתקנים ושירותים")}</h2>
              {verifiedFacilities ?? (propertyAmenityGroups.length ? <UnifiedAmenityList groups={propertyAmenityGroups} /> : <p className="feature-section__loading" aria-live="polite">{translate(featureGroupsSettled ? "פרטי המתקנים אינם זמינים כרגע." : "טוענים את מתקני המקום…")}</p>)}
            </section>

            {verifiedSleepingRooms.length ? <VerifiedSleepingDetails placeName={localizedPropertyName} rooms={verifiedSleepingRooms} /> : property.sleepingArrangements?.length ? <SleepingArrangements placeName={property.name} arrangements={property.sleepingArrangements} /> : property.bedrooms ? <section id="sleeping" className="sleeping-summary" aria-labelledby="sleeping-summary-title"><span className="eyebrow">חדרי שינה אינם יחידות אירוח</span><h2 id="sleeping-summary-title">איפה ישנים?</h2><p>{property.scenario === "multi" ? `במתחם יש ${property.units || roomQuantity} יחידות אירוח ובהן ${property.bedrooms} חדרי שינה בסך הכול. פירוט השינה מופיע בתוך כל כרטיס יחידה.` : `במקום יש ${property.bedrooms} חדרי שינה. לפרטים על סוגי המיטות, בדקו מול המקום.`}</p></section> : null}

            <GuestReviewStudio placeName={localizedPropertyName} subjectId={property.slug} rating={visibleReviewSummary.score} reviewCount={visibleReviewSummary.count} publishedReviews={property.reviewHighlights} supplierReviews={supplierDetail?.reviews} illustrative={property.reviewSource === "fictional-demo"} open={reviewOpen} onClose={() => setReviewOpen(false)} onOpenGallery={() => openGallery("guests", 0)} />

            <ListingAccessibility slug={property.slug} features={property.features} filterIds={property.searchFilterIds} featureGroups={featureGroups} />

            <section id="location" className="location-card location-card--map-only" aria-labelledby="property-location-title"><h2 id="property-location-title" className="sr-only">{businessCopy.locationTitle(localizedPropertyName, localizedLocation, localizedArea)}</h2>{typeof property.lat === "number" && typeof property.lng === "number" ? locationMapVisible ? <DeferredListingMap listings={[localizedMapProperty]} single autoLoad={mapActivated} /> : <div className="listing-map-shell single-map" aria-hidden="true"><div className="listing-map" /></div> : <p>{safeBusinessText("המיקום המדויק טרם נמסר על ידי המקום.", businessCopy.locationTitle(localizedPropertyName, localizedLocation, localizedArea))}</p>}</section>

            <section id="faq" className="faq-section"><h2>{translate("שאלות ותשובות")}</h2>{faqItems.map((item, index) => <article key={item.question} className={openFaq === index ? "open" : ""}><button type="button" aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}><span>{safeBusinessText(item.question, businessCopy.faqQuestion)}</span><b>{openFaq === index ? "−" : "+"}</b></button>{openFaq === index && <p>{safeBusinessText(item.answer, businessCopy.faqAnswer)}</p>}</article>)}</section>

            <section id="policies" className="policies-section"><h2>{translate("כללים ותנאי הזמנה")}</h2><div><article><b>{translate("צ׳ק-אין וצ׳ק-אאוט")}</b><p>{supplierDetail?.policy.checkIn ? `${businessCopy.checkIn}: ${supplierDetail.policy.checkIn.slice(0, 5)}` : translate("שעת הכניסה נקבעת באישור ההזמנה")}{supplierDetail?.policy.checkOut ? ` · ${businessCopy.checkOut}: ${supplierDetail.policy.checkOut.slice(0, 5)}` : ""}{supplierDetail?.policy.checkOutSat ? ` · ${businessCopy.checkOutSat}: ${supplierDetail.policy.checkOutSat.slice(0, 5)}` : ""}. {businessCopy.confirmHours}</p></article><article><b>{translate("מחיר ותשלום")}</b><p>{translate("המחיר הסופי תלוי בתאריכים, בהרכב וביחידה שנבחרה.")}</p></article><article><b>{translate("ביטול ושינויים")}</b>{supplierDetail?.policy.cancellationTerms ? <details className="place-cancellation-policy"><summary>{businessCopy.cancellationTitle(localizedPropertyName)}</summary><div><small>{businessCopy.originalPolicy}</small><p lang="he" dir="rtl" data-no-translate>{supplierDetail.policy.cancellationTerms}</p></div></details> : <p>{safeBusinessText(supplierDetail?.policy.remarks || "תנאי הביטול נמסרים לפני אישור ההזמנה והתשלום.", businessCopy.policy)}</p>}</article></div></section>
            {property.demoOperations?.fictional ? <section className="palumbo-practical" aria-labelledby="palumbo-practical-title"><h2 id="palumbo-practical-title">כל מה שצריך לדעת לפני ההזמנה</h2><div><article><strong>15:00</strong><span>כניסה החל משעה זו</span></article><article><strong>11:00</strong><span>עזיבה עד שעה זו</span></article><article><strong>2 לילות</strong><span>מינימום להזמנה</span></article><article><strong>8 אורחים</strong><span>תפוסה מרבית</span></article></div></section> : null}
          </div>

        {activeWorld === "vacation" ? null : !onlineBooking && phoneHref ? <aside className="booking-card booking-card--phone"><span className="eyebrow">הזמנה בטלפון</span><h2>מדברים ישירות עם המקום</h2><p>הצוות בודק את התאריך, ההרכב והמחיר בשיחה אחת.</p><a className="button primary wide" href={phoneHref}>חיוג להזמנה</a><small>ההזמנה סופית רק לאחר אישור המקום.</small></aside> : activeWorld === "events" ? <aside className="booking-card booking-card--event"><span className="eyebrow">הזמנת אירוע</span><h2>בוחרים תאריך והרכב</h2><ModernDateInput label={<>תאריך האירוע</>}  /><label>כמות משתתפים<input type="number" min="1" max={activeOffering.maxGuests} placeholder="כמה משתתפים צפויים?" /></label>{activeOffering.eventTypes?.length ? <ModernSelect label="סוג האירוע" defaultValue={activeOffering.eventTypes[0]} options={activeOffering.eventTypes.map((eventType) => ({ value: eventType, label: eventType }))} /> : null}<div className="booking-facts"><span>ההזמנה נבדקת לפי סוג האירוע</span><span>האירוח והאירוע מנוהלים בנפרד</span></div><div className="booking-card__actions"><Link className="button primary wide" href={`/booking?${bookingQuery}`}>המשך להזמנה אונליין</Link>{phoneBooking && phoneHref ? <a className="button secondary wide" href={phoneHref}>או חיוג למקום</a> : null}</div><small>הזמינות, המחיר וכללי המקום לאירוע מאושרים לפני חיוב.</small></aside> : <aside id="booking-summary" className={`booking-card ${vacationRequest ? "booking-card--request" : "booking-card--instant"}`}><span className="eyebrow">{vacationRequest ? "בדיקת זמינות במתחם" : "הזמנה אונליין"}</span><h2>{vacationRequest ? hasSelectedDates ? "בודקים את החופשה שבחרתם" : "מתי תרצו להתארח?" : property.scenario === "single" ? "סיכום השהייה" : "תאריכים והרכב"}</h2><p className="booking-card__lead">{vacationRequest ? hasSelectedDates ? "התאריכים והרכב האורחים נשמרו מהחיפוש. אפשר לשנות אותם או לשלוח בקשת זמינות מסודרת." : "בחרו תאריכים וכמות אורחים. לאחר הבחירה תוכלו לשלוח למקום בקשת זמינות מסודרת." : "בחרו תאריכים לבדיקת מחיר וזמינות."}</p><div className="booking-card__selection"><button type="button" className="date-choice" onClick={() => setCalendarOpen(true)}><CalendarIcon /><span><small>תאריכי השהייה</small><strong>{displayDates}</strong></span></button></div><label className="booking-guests">כמות אורחים<input type="number" min="1" max={activeOffering.maxGuests || property.guests} value={guests} onChange={(event) => setGuests(Math.max(1, Number(event.target.value) || 1))} /></label><div className="booking-facts"><span>עד {activeOffering.maxGuests || property.guests} אורחים</span>{property.bedrooms && <span>{property.bedrooms} חדרי שינה</span>}</div><div className="booking-card__actions"><Link className="button primary wide" href={`/booking?${bookingQuery}`}>המשך להזמנה</Link></div></aside>}
        </div>

        {complementaryContent ?? <BusinessComplementarySections property={property} trailInventory={trailInventory} complementaryInventory={complementaryInventory} providerInventory={providerInventory} />}

        <section className="section section-tint"><div className="shell"><div className="section-head"><h2>מקומות נוספים שיכולים להתאים</h2></div><HomeMobileRail shufflePlaces placeLimit={3} id="vacation-detail-similar" label="מקומות נוספים שיכולים להתאים" className="card-grid">{relatedProperties.filter((item) => item.slug !== property.slug).map((item) => <PropertyCard key={item.slug} property={localizeRelatedProperty(item)} promotional />)}</HomeMobileRail></div></section>

        <section className="property-page-endcap" aria-labelledby="property-endcap-title">
          <div className="shell property-page-endcap__inner">
            <div className="property-page-endcap__intro"><h2 id="property-endcap-title">{`${translate("עוד דרכים ליהנות באזור")} ${localizedLocation}`}</h2><p>{businessCopy.endcap}</p></div>
            <nav className="property-page-endcap__links" aria-label="המשך תכנון החופשה">
              <Link href={regionalVacationLanding.path}><span aria-hidden="true">⌂</span><strong>{businessCopy.moreArea} {localizedArea}</strong><small>להשוואת מקומות ואפשרויות אירוח</small></Link>
              <Link href="/trails"><span aria-hidden="true">↗</span><strong>מסלולים באזור</strong><small>לבחירת טיול שמתאים ליום שלכם</small></Link>
              <Link href="/providers"><span aria-hidden="true">✦</span><strong>ספקים שמגיעים אליכם</strong><small>טיפולים, אוכל וחוויות במקום האירוח</small></Link>
            </nav>
          </div>
        </section>
        {(activeWorld === "vacation" || activeWorld === "events" || activeWorld === "hourly") ? <FloatingContactActions world={activeWorld} placeId={property.slug} placeName={property.name} phone={property.contact?.phone} whatsapp={ownerWhatsapp} serviceName={activeOffering.label} from={dateRange.from} till={dateRange.till} guests={guests} /> : null}
        <SearchAfterResults world={activeWorld} discoveryOnly location={property.location} inventory={[property, ...(relatedProperties || [])].map(entry => ({ location: entry.location, area: entry.area, type: entry.type }))} />
      </main>

      {calendarOpen && canCheckVacationDates && <CalendarDemo mode="business" businessKind={property.scenario} businessName={property.name} open initialSearch={{ from: dateRange.from || null, till: dateRange.till || null, flexible: null }} onClose={() => setCalendarOpen(false)} guests={guests} maxGuests={vacationMaxGuests} onGuestsChange={setGuests} totalUnits={roomQuantity}
        liveCalendar={calendarForEditor} calendarRequired={Boolean(supplierSiteID)} calendarStatus={supplierCalendar.status === "phone_only" ? "error" : supplierCalendar.status} onRetryCalendar={supplierCalendar.retry} illustrative={Boolean(property.demoOperations?.fictional)}
        availabilityResolver={property.demoOperations?.fictional ? demoAvailabilityForDate : undefined} priceResolver={property.demoOperations?.fictional ? (date) => demoNightlyPrice(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`, property.demoOperations!.weekdayNightlyPrice, property.demoOperations!.weekendNightlyPrice) : undefined}
        onConfirm={(result) => {
          const from = result.checkIn || "";
          const till = result.checkOut || "";
          revealBookingOnClose.current = Boolean(from && till);
          setDates(result.summary);
          setDateRange({ from, till });
          setSelectedPrice(property.demoOperations?.fictional && from ? String(demoNightlyPrice(from, property.demoOperations.weekdayNightlyPrice, property.demoOperations.weekendNightlyPrice)) : "");
        }} />}

      <GalleryExperience key={`${property.slug}-${galleryOpen ? `${galleryTab}-${galleryStart}-${galleryTopic || "all"}` : "closed"}`} property={localizedGalleryProperty} guestPhotos={property.guestPhotos} open={galleryOpen} initialIndex={galleryStart} initialTab={galleryTab} initialTopic={galleryTopic} onAddGuestContent={() => { closeGallery(); setReviewOpen(true); }} onSelectionChange={updateGallerySelection} onClose={closeGallery} />
      <UnitDetailsDialog propertyName={property.name} room={selectedRoomIndex === null ? null : property.roomOptions?.[selectedRoomIndex] || null} open={selectedRoomIndex !== null} onClose={closeUnitDetails} onOpenGallery={() => { if (selectedRoomIndex === null || !property.roomOptions) return; const unitTopic = unitGalleryTopicKey(property.roomOptions, selectedRoomIndex); closeUnitDetails(); window.setTimeout(() => openGallery("units", 0, unitTopic), 0); }} />

    </PageShell>
  );
}


/** Independently streamed below-fold content never suspends the selected place. */
export function BusinessComplementarySections({ property, trailInventory = [], complementaryInventory = [], providerInventory = [] }: {
  property: Pick<Property, "name" | "area" | "location" | "lat" | "lng">;
  trailInventory?: Trail[]; complementaryInventory?: DiscoveryItem[]; providerInventory?: DiscoveryItem[];
}) {
  const { language, translate } = useSiteLanguage();
  const localizedPropertyName = localizedBusinessText(property.name, language, translate, latinBusinessAlias(property.name) || { he: "מקום אירוח מאומת", en: "Verified stay", ru: "Проверенное размещение", fr: "Hébergement vérifié" }[language]);
  const { enabled } = useWorldAvailability();
  const attractionsEnabled = enabled("attractions");
  const complementSelection = nearbyRecommendations(complementaryInventory.filter((item) => item.world === "spa" || (attractionsEnabled && item.world === "activities")), property, { key: (item) => `${item.world}:${item.id}` });
  const complements = complementSelection.items;
  const localTrails = nearbyTrails(property.area, property.location, 6, { inventory: trailInventory, lat: property.lat, lng: property.lng });
  const nearbyCopy = nearbyRecommendationCopy[language];
  const providers = providerInventory.filter((item) => item.world === "providers" && item.image);

  return (<section className="section property-complements">
          <div className="shell">
            <section className="property-provider-strip" aria-labelledby="matching-providers-title"><div className="section-head"><div><h2 id="matching-providers-title">{translate("ספקים שמגיעים אליכם")}</h2></div><Link href="/providers">{translate("לכל הספקים")}</Link></div><HomeMobileRail shufflePlaces placeLimit={6} id="vacation-detail-providers" label={translate("ספקים שמגיעים אליכם")} className="property-provider-strip__rail">{providers.map((item) => <DiscoveryCard key={item.id} item={item} />)}</HomeMobileRail></section>
            <div className="property-complements__intro">
              <div className="section-head">
                <div><h2>{`${translate("מה יש בסביבה של")} ${localizedPropertyName}?`}</h2></div>
                <span className="section-head__links property-complements__nav"><Link href="/trails"><b aria-hidden="true">↗</b> מסלולי טיול</Link>{attractionsEnabled ? <Link href="/attractions" prefetch={false}><b aria-hidden="true">✦</b> אטרקציות</Link> : null}</span>
              </div>
              <p className="property-complements__note">{complementSelection.expanded ? `${nearbyCopy.expanded} ` : ""}{complementSelection.regionalOnly ? nearbyCopy.regional : nearbyCopy.places}</p>
            </div>
            {complements.length ? <HomeMobileRail shufflePlaces id="vacation-detail-nearby" label={translate("מקומות נוספים בסביבה")} className="discovery-grid discovery-grid--compact">{complements.map((item) => <DiscoveryCard key={`${item.world}-${item.id}`} item={item} />)}</HomeMobileRail> : <p>לא נמצאו כרגע מקומות עם מיקום מתאים שאפשר לאמת בסביבה הקרובה.</p>}
            {localTrails.length ? <div className="property-nearby-trails"><div className="section-head"><div><h2>{translate("מסלולים באזור")}</h2><p>{nearbyCopy.trails}</p></div><Link href="/trails">{translate("לכל המסלולים")}</Link></div><HomeMobileRail shufflePlaces id="vacation-detail-trails" label={translate("מסלולים באזור")} className="trail-grid trail-grid--business">{localTrails.map((trail) => <TrailCard key={trail.slug} trail={trail} compact />)}</HomeMobileRail></div> : null}
          </div>
        </section>);
}
