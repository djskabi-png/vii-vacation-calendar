"use client";
import { useContactVisibility } from "../../components/world-availability-provider";
import { ExpandableDescription } from "../../components/expandable-description";
import { ModernDateInput } from "../../components/modern-date-input";
import { localizedPlaceBreadcrumbs } from "../../lib/localized-place-breadcrumbs";
import { nearbyRecommendations } from "../../lib/nearby-recommendations";
import { eventBreadcrumbsForLocation } from "../../data/world-search-landings";

import { FormEvent, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { eventWhatsAppDestination, startEventWhatsAppInquiry } from "../../lib/event-whatsapp-inquiry";
import Link from "next/link";
import { UnifiedAmenityList } from "../../components/unified-amenity-list";
import { DeferredListingMap } from "../../components/deferred-listing-map";
import { PageShell } from "../../components/page-shell";
import { DiscoveryCard } from "../../components/discovery-card";
import { PlacePreviewCard } from "../../components/place-preview-card";
import { ListingAccessibility } from "../../components/listing-accessibility";
import type { EventPlace } from "../../data/site-data";
import type { DiscoveryItem } from "../../data/world-data";
import { eventPlaceHref } from "../../lib/event-place-href";
import { HomeMobileRail } from "../../components/home-mobile-rail";
import { CalendarIcon, PinIcon } from "../../site-header";
import { GalleryExperience } from "../../components/gallery-experience";
import { useGalleryDeepLink } from "../../components/use-gallery-deep-link";
import { GuestReviewStudio } from "../../components/guest-review-studio";
import "./detail-spacing.css";
import { BreadcrumbTrail } from "../../components/breadcrumb-trail";
import { DetailReviewSummary, DetailStickyDock, type DetailSectionLink } from "../../components/detail-sticky-dock";
import { ModernSelect } from "../../components/modern-select";
import { FavoriteButton } from "../../components/favorite-button";
import { WhatsAppLeadButton } from "../../components/whatsapp-lead-button";
import { ShareButton } from "../../components/share-dialog";
import { ViewedItemTracker } from "../../components/viewed-item-tracker";
import { PropertyGallery } from "../../components/property-gallery";
import { UnitPreviewGallery } from "../../components/unit-preview-gallery";
import { unitGalleryTopicKey } from "../../components/gallery-selection";
import { FloatingContactActions } from "../../components/floating-contact-actions";
import { SearchAfterResults } from "../../components/search-after-results";
import type { SupplierPlaceDetail } from "../../data/supplier-place-detail";
import { useDeferredSupplierDetail } from "../../components/use-deferred-supplier-detail";
import { useSearchParams } from "next/navigation";
import { useViiLiveSearch } from "../../components/use-vii-live-search";
import { eventSlotCopy } from "../../i18n/event-slot-copy";
import type { EventSlot } from "../../lib/vii-live-search";
import { DirectPhoneLink } from "../../components/direct-phone-link";
import { useSiteLanguage } from "../../i18n/locale-provider";
import { latinBusinessAlias, localizedBusinessList, localizedBusinessText } from "../../i18n/localized-business-content";
import { projectEventPlaceDetail } from "../../lib/event-place-detail";
import { normalizeReviewSummary } from "../../lib/review-summary";
import { CurrencyText } from "../../components/currency-text";

function completeFeatureGroups(groups: { title: string; items: string[] }[] | undefined, features: string[]) {
  const visibleGroups = (groups || []).filter((group) => group.items.length);
  const grouped = new Set(visibleGroups.flatMap((group) => group.items));
  const ungrouped = features.filter((feature) => !grouped.has(feature));
  return ungrouped.length
    ? [...visibleGroups, { title: "מתקנים נוספים", items: ungrouped }]
    : visibleGroups;
}

function displayEventDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}` : value;
}

export default function EventPlacePage({ initialSlug, initialPlace, relatedPlaces, relatedContent, providerInventory, supplierDetail: initialSupplierDetail, supplierDetailUrl, verifiedFacilities }: { initialSlug: string; initialPlace: EventPlace; relatedPlaces?: EventPlace[]; relatedContent?: ReactNode; providerInventory: DiscoveryItem[]; supplierDetail?: SupplierPlaceDetail; supplierDetailUrl?: string; verifiedFacilities?: ReactNode }) {
  const supplierDetail = useDeferredSupplierDetail(supplierDetailUrl, initialSupplierDetail);
  const supplierReviews = supplierDetail?.reviews;
  // The venue summary can outlive its review records. Count only reviews the visitor can open.
  const visibleReviewSummary = normalizeReviewSummary({ count: 0, list: supplierReviews, score: supplierDetail?.reviewScore });
  const { language, translate } = useSiteLanguage();
  const searchParams = useSearchParams();
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("from") || "") ? searchParams.get("from") || "" : "";
  const selectedGuests = /^\d+$/.test(searchParams.get("guests") || "") ? searchParams.get("guests") || "" : "";
  const selectedSlot = searchParams.get("slot") === "morning" ? "morning" : searchParams.get("slot") === "evening" ? "evening" : undefined;
  const [eventDate, setEventDate] = useState(selectedDate);
  const [dateOpenRequest, setDateOpenRequest] = useState(0);
  const openEventCalendar = () => { submitLock.current = false; setSubmitState("idle"); setSubmissionId(""); setDateOpenRequest(value => value + 1); };
  const [eventGuests, setEventGuests] = useState(selectedGuests);
  const [settledGuests, setSettledGuests] = useState(Number(selectedGuests));
  const guestCount = Number(eventGuests);
  const validGuestCount = Number.isSafeInteger(guestCount) && guestCount >= 1 && guestCount <= 1000;
  useEffect(() => {
    if (!validGuestCount || settledGuests === guestCount) return;
    const timer = window.setTimeout(() => setSettledGuests(guestCount), 250);
    return () => window.clearTimeout(timer);
  }, [guestCount, settledGuests, validGuestCount]);
  const [eventSlot, setEventSlot] = useState<EventSlot | undefined>(selectedSlot);
  const slotCopy = eventSlotCopy[language];
  const quotePendingInput = validGuestCount && guestCount !== settledGuests;
  const quoteDate = eventDate && validGuestCount && !quotePendingInput ? eventDate : null;
  const [quoteRetry, setQuoteRetry] = useState(0);
  const supplierSearch = useViiLiveSearch("events", quoteDate, quoteDate, settledGuests, undefined, undefined, eventSlot, quoteRetry);
  const supplierResult = /^event-\d+$/.test(initialSlug) ? supplierSearch.results[Number(initialSlug.slice(6))] : undefined;
  const eventQuoteCopy = {
    he: { loading: "בודקים זמינות ומחיר...", error: "לא הצלחנו לבדוק זמינות כרגע. נסו שוב.", noPrice: "אין מחיר מאומת לתאריך ולהרכב שבחרתם", unavailable: "אין זמינות מאומתת לתאריך ולהרכב שבחרתם", inquiry: "הזמינות והמחיר יאושרו מול המקום", available: (start: string, total: number) => `פנוי החל מ־${start} · ₪ ${total.toLocaleString("he-IL")} לאירוע` },
    en: { loading: "Checking availability and price...", error: "We could not check availability. Please try again.", noPrice: "No verified price is available for the selected date and party", unavailable: "No verified availability for the selected date and party", inquiry: "The venue will confirm availability and price", available: (start: string, total: number) => `Available from ${start} · ₪${total.toLocaleString("en-GB")} for the event` },
    ru: { loading: "Проверяем наличие и цену...", error: "Не удалось проверить наличие мест. Попробуйте ещё раз.", noPrice: "Для выбранной даты и состава нет подтверждённой цены", unavailable: "Для выбранной даты и состава нет подтверждённой доступности", inquiry: "Площадка подтвердит наличие и цену", available: (start: string, total: number) => `Доступно с ${start} · ₪${total.toLocaleString("ru-RU")} за мероприятие` },
    fr: { loading: "Vérification de la disponibilité et du prix", error: "La vérification est momentanément indisponible", noPrice: "Aucun prix vérifié pour la date et le groupe choisis", unavailable: "Aucune disponibilité vérifiée pour la date et le groupe choisis", inquiry: "Le lieu confirmera la disponibilité et le prix", available: (start: string, total: number) => `Disponible à partir de ${start} · ${total.toLocaleString("fr-FR")} ₪ pour l’événement` },
  }[language];
  const eventQuote = quotePendingInput || supplierSearch.status === "loading" ? eventQuoteCopy.loading
    : supplierSearch.status === "error" ? eventQuoteCopy.error
    : supplierResult?.available === true && supplierResult.total && supplierResult.start
      ? `${eventQuoteCopy.available(displayEventDate(supplierResult.start), supplierResult.total)} · ${supplierResult.slot ? slotCopy[supplierResult.slot] : ""}`
      : supplierResult?.reason === "no_prices" ? eventQuoteCopy.noPrice
      : supplierResult?.reason === "no_availability" || supplierResult?.available === false ? eventQuoteCopy.unavailable
      : eventQuoteCopy.inquiry;
  const { galleryOpen, galleryStart, galleryTab, galleryTopic, openGallery, closeGallery, updateGallerySelection } = useGalleryDeepLink();
  const [submitState, setSubmitState] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const submitLock = useRef(false);
  const [submissionId, setSubmissionId] = useState("");
  const place = useMemo(() => projectEventPlaceDetail(initialPlace, supplierDetail), [initialPlace, supplierDetail]);
  const featureGroups = useMemo(() => completeFeatureGroups(place.featureGroups, place.features), [place.featureGroups, place.features]);
  const eventAmenityGroups = useMemo(() => featureGroups.map((group) => ({
    title: localizedBusinessList([group.title], language, translate)[0] || translate("מאפיינים נוספים"),
    items: localizedBusinessList(group.items, language, translate),
  })), [featureGroups, language, translate]);
  const rooms = supplierDetail?.rooms || [];
  const singleSpace = rooms.length === 1 && rooms[0].quantity === 1;
  const featureKey = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("he-IL");
  const spaceCopy = {
    he: { shared: "מאפייני המתחם", spaces: "חללים במתחם", specification: "למפרט המלא של היחידה", unit: "חלל אירוח", count: (n: number) => `${n} חללים זהים`, capacity: (n: number) => `עד ${n} משתתפים בחלל`, built: (n: number) => `שטח בנוי ${n} מ״ר`, total: (n: number) => `שטח כללי ${n} מ״ר` },
    en: { shared: "Venue amenities", spaces: "Event spaces", specification: "View full space specifications", unit: "Event space", count: (n: number) => `${n} identical spaces`, capacity: (n: number) => `Up to ${n} guests per space`, built: (n: number) => `Indoor area: ${n} m²`, total: (n: number) => `Total area: ${n} m²` },
    ru: { shared: "Удобства площадки", spaces: "Залы площадки", specification: "Все характеристики зала", unit: "Зал", count: (n: number) => `Одинаковые пространства: ${n}`, capacity: (n: number) => `До ${n} гостей в пространстве`, built: (n: number) => `Площадь помещения: ${n} м²`, total: (n: number) => `Общая площадь: ${n} м²` },
    fr: { shared: "Équipements du lieu", spaces: "Espaces du lieu", specification: "Voir les caractéristiques de cet espace", unit: "Espace de réception", count: (n: number) => `${n} espaces identiques`, capacity: (n: number) => `Jusqu’à ${n} personnes par espace`, built: (n: number) => `Surface intérieure : ${n} m²`, total: (n: number) => `Surface totale : ${n} m²` },
  }[language];
  const eventContentCopy = {
    he: { name: "מתחם אירועים מאומת", location: "ישראל", description: (name: string, location: string) => `${name} הוא מתחם אירועים ב${location}. כאן תוכלו לראות תמונות, מתקנים, קיבולת ודרכי יצירת קשר.`, policy: "הערות ותנאים נוספים מאושרים ישירות מול המקום." },
    en: { name: "Verified event venue", location: "Israel", description: (name: string, location: string) => `${name} is a verified event venue in ${location}. Explore its photos, amenities, capacity and contact options.`, policy: "Additional notes and terms are confirmed directly with the venue." },
    ru: { name: "Проверенная площадка", location: "Израиль", description: (name: string, location: string) => `${name} — проверенная площадка для мероприятий в регионе ${location}. Здесь доступны фотографии, удобства, вместимость и способы связи.`, policy: "Дополнительные примечания и условия подтверждаются непосредственно площадкой." },
    fr: { name: "Lieu événementiel vérifié", location: "Israël", description: (name: string, location: string) => `${name} est un lieu événementiel vérifié situé en ${location}. Consultez les photos, les équipements, la capacité et les moyens de contact.`, policy: "Les remarques et conditions complémentaires sont confirmées directement avec le lieu." },
  }[language];
  const safeEventText = (value: string | undefined | null, fallback: string) => localizedBusinessText(value, language, translate, fallback);
  const localizedPlaceName = safeEventText(place.name, latinBusinessAlias(place.name) || eventContentCopy.name);
  const eventBreadcrumbPrefix = { he: "מקומות לאירועים ב", en: "Event venues in ", ru: "Площадки для мероприятий в ", fr: "Lieux événementiels à " }[language];
  const localizedEventBreadcrumbs = localizedPlaceBreadcrumbs(eventBreadcrumbsForLocation(place.area, place.location), language, eventBreadcrumbPrefix,
    value => safeEventText(value, latinBusinessAlias(value) || eventContentCopy.location));
  const localizedArea = safeEventText(place.area, eventContentCopy.location);
  const localizedLocation = safeEventText(place.location, localizedArea);
  const localizedDescription = safeEventText(place.description, eventContentCopy.description(localizedPlaceName, localizedLocation));
  const contactVisibility = useContactVisibility("events", place.slug);
  const ownerWhatsapp = contactVisibility.whatsapp ? place.contact?.whatsapp : undefined;
  const ownerPhone = contactVisibility.phone ? place.contact?.phone : undefined;
  const phoneHref = ownerPhone ? `tel:${ownerPhone.replace(/[^\d+]/g, "")}` : undefined;
  const sectionLinks = useMemo<DetailSectionLink[]>(() => [
    ...(place.description ? [{ href: "#event-about" as const, label: translate("על המקום") }] : []),
    ...(eventAmenityGroups.length || rooms.length ? [{ href: "#event-features" as const, label: translate("מתקנים") }] : []),
    { href: "#event-map", label: translate("מיקום") },
    { href: "#reviews", label: translate("חוות דעת") },
    { href: "#event-booking", label: translate("הזמנה") },
  ], [place.description, eventAmenityGroups.length, rooms.length, translate]);
  const eventProviders = providerInventory.filter((item) => item.image);

  function submitInquiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current || submitState === "success") return;
    submitLock.current = true;
    setSubmitState("submitting");
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = submissionId || crypto.randomUUID();
    if (!submissionId) setSubmissionId(id);
    try {
      const opened = startEventWhatsAppInquiry({ submissionId: id, placeId: place.slug, placeName: place.name, whatsapp: ownerWhatsapp, placePath: eventPlaceHref(place), language,
        date: String(values.get("date") || ""), guests: String(values.get("guests") || ""),
        name: String(values.get("name") || ""), phone: String(values.get("phone") || ""),
        slot: eventSlot ? eventSlotCopy[language][eventSlot] : eventSlotCopy[language].both, eventType: String(values.get("eventType") || ""),
        honey: String(values.get("company_site") || ""), privacyAccepted: values.get("privacy") === "on", sourcePage: window.location.href },
        { open: window.open.bind(window), assign: window.location.assign.bind(window.location), fetch });
      if (!opened) throw new Error("whatsapp unavailable");
      setSubmitState("success");
    } catch {
      submitLock.current = false;
      setSubmitState("error");
    }
  }

  return (
    <PageShell variant="events" searchPlace={{ name: localizedPlaceName, location: localizedLocation }}>
      <ViewedItemTracker id={place.slug} world="events" name={place.name} location={`${place.location}, ${place.area}`} image={place.image} href={eventPlaceHref(place)} meta={`${place.type} · עד ${place.guests} אורחים ביחידה הגדולה`} />
      <main id="main-content" className="event-place-page">
        <BreadcrumbTrail items={[{ name: "ראשי", path: "/" }, { name: "אירועים", path: "/events" }, ...localizedEventBreadcrumbs, { name: localizedPlaceName }]} />
<section className="shell property-title event-title"><div><span className="eyebrow">{safeEventText(place.type, eventContentCopy.name)}</span><h1>{localizedPlaceName}</h1><p><PinIcon />{localizedLocation}, {localizedArea}</p></div><div className="property-title__side"><div className="property-title__actions property-title__actions--contact">{phoneHref ? <DirectPhoneLink phone={ownerPhone} placeName={localizedPlaceName} className="property-phone-action" tracking={{ placeId: place.slug, placeName: place.name, world: "events", placement: "event_detail" }} /> : null}{ownerWhatsapp ? <WhatsAppLeadButton world="events" placeId={place.slug} placeName={place.name} businessPhone={ownerWhatsapp} serviceName={place.type} includeServiceInMessage={false} buttonClassName="property-whatsapp-action" /> : null}<ShareButton title={place.name} kind="event" image={place.image} /></div></div></section>
        <div className="shell event-gallery-wrap"><FavoriteButton className="discovery-detail__favorite property-gallery__favorite" id={place.slug} world="events" name={place.name} location={`${place.location}, ${place.area}`} image={place.image} href={eventPlaceHref(place)} meta={`${place.type} · עד ${place.guests} אורחים ביחידה הגדולה`} /><PropertyGallery images={place.images} name={localizedPlaceName} onOpen={(index) => openGallery("all", index)} /></div>
        <DetailReviewSummary
          className="shell detail-mobile-review-summary"
          rating={visibleReviewSummary.score}
          reviewCount={visibleReviewSummary.count}
          outOfTenLabel={translate("מתוך 10")}
          reviewsLabel={translate("חוות דעת")}
          numberLocale={language === "he" ? "he-IL" : language === "en" ? "en-GB" : language === "ru" ? "ru-RU" : "fr-FR"}
        />

        <DetailStickyDock
          name={localizedPlaceName}
          sections={sectionLinks}
          onlineHref="#event-booking"
          onOnlineAction={openEventCalendar}
          onlineLabel="שליחת בקשה למקום"
          rating={visibleReviewSummary.score}
          reviewCount={visibleReviewSummary.count}
          outOfTenLabel={translate("מתוך 10")}
          reviewsLabel={translate("חוות דעת")}
          numberLocale={language === "he" ? "he-IL" : language === "en" ? "en-GB" : language === "ru" ? "ru-RU" : "fr-FR"}
        />

        <div className="shell event-place-layout">
          <div>
            {place.description ? <section id="event-about"><h2>{translate("על המקום")}</h2><ExpandableDescription text={localizedDescription} /></section> : null}
            {verifiedFacilities || eventAmenityGroups.length || rooms.length ? (
              <section id="event-features" className="event-amenity-scopes">
                <h2>{verifiedFacilities ? translate("מתקנים ושירותים") : eventAmenityGroups.length ? spaceCopy.shared : spaceCopy.spaces}</h2>
                {verifiedFacilities ?? (eventAmenityGroups.length ? <div className="event-shared-amenities">
                  <UnifiedAmenityList groups={eventAmenityGroups} />
                </div> : null)}
                {rooms.length ? <section className="event-space-section">
                  {verifiedFacilities || eventAmenityGroups.length ? <h3>{spaceCopy.spaces}</h3> : null}
                  <div className="event-space-list">
                    {rooms.map((room, index) => {
                      const roomGroups = completeFeatureGroups(room.featureGroups, room.features).flatMap(group => {
                        const items = localizedBusinessList(group.items, language, translate);
                        return items.length ? [{ title: localizedBusinessList([group.title], language, translate)[0] || translate("מאפיינים נוספים"), items }] : [];
                      });
                      const sameAsVenue = singleSpace && featureKey(room.name) === featureKey(place.name);
                      const roomName = safeEventText(room.name, spaceCopy.unit);
                      const unitTopic = unitGalleryTopicKey(place.roomOptions || [], index);
                      const builtArea = room.builtArea || room.area;
                      const facts = [
                        room.quantity > 1 && spaceCopy.count(room.quantity),
                        room.guests > 0 && spaceCopy.capacity(room.guests),
                        builtArea && spaceCopy.built(builtArea),
                        room.totalArea && spaceCopy.total(room.totalArea),
                      ].filter(Boolean);
                      return <article key={room.id || `${room.name}-${index}`}>
                        {!sameAsVenue ? <h4>{roomName}</h4> : null}
                        {facts.length ? <p className="event-space-list__facts">{facts.join(" · ")}</p> : null}
                        {room.images?.length ? <div className="event-space-list__gallery">
                          <UnitPreviewGallery images={room.images} roomName={roomName} propertyName={localizedPlaceName} onOpen={(photoIndex) => openGallery("units", photoIndex, unitTopic)} />
                        </div> : null}
                        {roomGroups.length ? <details className="event-space-list__specification">
                          <summary>{spaceCopy.specification}</summary>
                          <UnifiedAmenityList groups={roomGroups} className="supplier-room-amenities" groupHeading="h4" preserveGroupMembership showAll />
                        </details> : null}
                      </article>;
                    })}
                  </div>
                </section> : null}
              </section>
            ) : null}
            <ListingAccessibility slug={place.slug} features={place.features} filterIds={place.searchFilterIds} featureGroups={featureGroups} />
            <section id="event-map" className="location-card"><div><span className="eyebrow">המיקום</span><h2>{localizedLocation}</h2><p>{localizedArea}</p>{typeof place.lat === "number" && typeof place.lng === "number" ? <span className="location-card__inline-note">מגדילים, מקטינים ומזיזים את המפה כאן בעמוד.</span> : <span className="location-card__inline-note">המיקום המדויק טרם נמסר על ידי המקום.</span>}</div>{typeof place.lat === "number" && typeof place.lng === "number" ? <DeferredListingMap listings={[place]} mode="events" single /> : null}</section>
            <section className="policies-section"><h2>חשוב לדעת</h2><div>{place.guests > 0 ? <article><b>קיבולת</b><p>עד {place.guests} אורחים ביחידה הגדולה. קיבולת האירוע כולו תיבדק מול המקום.</p></article> : null}<article><b>תיאום</b><p>התאריך, הקיבולת והמחיר הסופי מאושרים ישירות מול המקום בבקשה אחת.</p></article>{supplierDetail?.policy.remarks ? <article><b>הערות המקום</b><p>{safeEventText(supplierDetail.policy.remarks, eventContentCopy.policy)}</p></article> : null}</div></section>
            <GuestReviewStudio placeName={localizedPlaceName} subjectId={place.slug} rating={visibleReviewSummary.score} reviewCount={visibleReviewSummary.count} supplierReviews={supplierReviews} />
          </div>

          <aside id="event-booking" className="booking-card event-inquiry"><CalendarIcon /><span className="eyebrow">בדיקת אירוע</span><h2>{translate(eventWhatsAppDestination(ownerWhatsapp) ? "פנייה בוואטסאפ למקום" : "יצירת קשר עם המקום")}</h2>{!eventWhatsAppDestination(ownerWhatsapp) ? <div className="event-inquiry-contact">{phoneHref ? <a className="button primary wide" href={phoneHref}><span dir="ltr">{ownerPhone}</span></a> : <p role="status">{translate("פרטי הקשר של המקום אינם זמינים כרגע.")}</p>}</div> : submitState === "success" ? <div className="inquiry-success" role="status"><b>{translate("וואטסאפ נפתח")}</b><p>{translate("אפשר להמשיך את הפנייה בשיחה עם המקום.")}</p></div> : <form onSubmit={submitInquiry}><ModernDateInput openRequest={dateOpenRequest} label={<>תאריך מבוקש</>} name="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} required  /><label>כמות משתתפים<input name="guests" type="number" min="1" value={eventGuests} onChange={(event) => setEventGuests(event.target.value)} placeholder="הקלידו כמות" required /></label><ModernSelect label={slotCopy.label} value={eventSlot || "both"} onChange={(value) => setEventSlot(value === "both" ? undefined : value as EventSlot)} options={[{ value: "both", label: slotCopy.both }, { value: "morning", label: slotCopy.morning }, { value: "evening", label: slotCopy.evening }]} /><p role="status" aria-live="polite"><CurrencyText text={eventDate && Number(eventGuests) > 0 ? eventQuote : "בחרו תאריך וכמות משתתפים לבדיקה"} /></p>{quoteDate && supplierSearch.status === "error" ? <button type="button" className="button secondary" onClick={() => setQuoteRetry(value => value + 1)}>{translate("נסו שוב")}</button> : null}{place.eventTypes.length ? <ModernSelect name="eventType" label="סוג האירוע" defaultValue={place.eventTypes[0]} options={place.eventTypes.map((item) => ({ value: item, label: item }))} /> : null}<label>שם מלא<input name="name" type="text" autoComplete="name" minLength={2} required /></label><label>טלפון<input name="phone" type="tel" inputMode="tel" autoComplete="tel" minLength={7} required /></label><label className="form-honey" aria-hidden="true">אתר החברה<input name="company_site" tabIndex={-1} autoComplete="off" /></label><label className="consent legal-consent"><input name="privacy" type="checkbox" required /><span>קראתי והסכמתי ל<Link href="/legal/terms">תקנון האתר</Link> ול<Link href="/legal/privacy">מדיניות הפרטיות</Link>, ואני מאשר או מאשרת טיפול בפרטים לצורך הבקשה.</span></label><button className="button primary wide" type="submit" disabled={submitState === "submitting"}>{submitState === "submitting" ? translate("פותחים וואטסאפ...") : translate("המשך לוואטסאפ")}</button>{submitState === "error" ? <p className="form-error" role="alert">לא הצלחנו לפתוח את וואטסאפ. הפרטים נשמרו בטופס ואפשר לנסות שוב.</p> : null}<small>זו בקשת בירור בלבד. אין חיוב או אישור הזמנה.</small></form>}</aside>
        </div>

        <section className="section property-complements">
          <div className="shell">
            <div className="section-head"><div><h2>ספקים שיכולים להשלים את החגיגה</h2></div><Link href="/providers">לכל הספקים</Link></div>
            <HomeMobileRail shufflePlaces placeLimit={3} id="event-detail-providers" label={translate("ספקים לאירוע")} className="discovery-grid discovery-grid--compact">{eventProviders.map((item) => <DiscoveryCard key={item.id} item={item} />)}</HomeMobileRail>
          </div>
        </section>

        {relatedContent || <section className="section section-tint"><div className="shell"><div className="section-head"><h2>{translate("מקומות נוספים לאירוע")}</h2></div><HomeMobileRail shufflePlaces id="event-detail-nearby" label={translate("מקומות נוספים לאירוע")} className="event-more-grid">{nearbyRecommendations(relatedPlaces || [], place, { key: (entry) => entry.slug, exclude: place.slug, limit: 3 }).items.map((item) => { const name = safeEventText(item.name, latinBusinessAlias(item.name) || eventContentCopy.name); const location = safeEventText(item.location, safeEventText(item.area, eventContentCopy.location)); const originalHebrewName = language !== "he" && /[\u0590-\u05ff]/.test(name); return <PlacePreviewCard className="event-related-card" contact={{ placeId: item.slug, phone: item.contact?.phone, whatsapp: item.contact?.whatsapp, serviceName: item.type }} key={item.slug} name={name} image={item.image} images={item.images} href={eventPlaceHref(item)}><div><b lang={originalHebrewName ? "he" : language} dir={originalHebrewName ? "rtl" : undefined} data-original-business-name={originalHebrewName ? "true" : undefined}>{name}</b><span>{location} · {translate("עד")} {item.guests} {translate("אורחים ביחידה הגדולה")}</span></div></PlacePreviewCard>; })}</HomeMobileRail></div></section>}
        <FloatingContactActions world="events" placeId={place.slug} placeName={place.name} phone={ownerPhone} whatsapp={ownerWhatsapp} serviceName={place.type} from={eventDate} guests={Number(eventGuests) || undefined} />
        {!relatedContent ? <SearchAfterResults world="events" discoveryOnly location={place.location} inventory={[place, ...(relatedPlaces || [])].map(entry => ({ location: entry.location, area: entry.area, type: entry.type, eventTypes: entry.eventTypes }))} /> : null}
      </main>

      <GalleryExperience key={`${place.slug}-${galleryOpen ? `${galleryTab}-${galleryStart}-${galleryTopic || "all"}` : "closed"}`} property={place} open={galleryOpen} initialIndex={galleryStart} initialTab={galleryTab} initialTopic={galleryTopic} onSelectionChange={updateGallerySelection} onClose={closeGallery} />
    </PageShell>
  );
}
