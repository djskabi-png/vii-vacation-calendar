"use client";
import { useContactVisibility } from "../../components/world-availability-provider";
import { ExpandableDescription } from "../../components/expandable-description";
import { CurrencyText } from "../../components/currency-text";
import { UnifiedAmenityList } from "../../components/unified-amenity-list";
import { localizedPlaceBreadcrumbs } from "../../lib/localized-place-breadcrumbs";
import type { SearchDepthInventoryPlace } from "../../lib/search-depth-model";
import { nearbyRecommendations } from "../../lib/nearby-recommendations";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { validSpaDealDate } from "../../lib/spa-package-deals";
import { spaDealCopy } from "../../i18n/spa-deal-copy";
import { localizedSpaPackageTitle } from "../../i18n/localized-spa-package";
import { BreadcrumbTrail } from "../../components/breadcrumb-trail";
import { worldBreadcrumb } from "../../lib/seo";
import { FavoriteButton } from "../../components/favorite-button";
import { ViewedItemTracker } from "../../components/viewed-item-tracker";
import { useEffect, useMemo, useRef, useState } from "react";
import { DiscoveryCard } from "../../components/discovery-card";
import { ListingAccessibility } from "../../components/listing-accessibility";
import { PageShell } from "../../components/page-shell";
import { selectedSpaPackageServices, spaPackageHasService } from "../../data/spa-landings";
import { getSpaDetails, type SpaDetails, type SpaPackage } from "../../data/spa-details";
import { getProviderDetails, type ProviderDetails, type ProviderService } from "../../data/provider-details";
import { getHourlyDetails, type HourlyDetails } from "../../data/hourly-details";
import { hourlyPlaceGallery } from "../../lib/hourly-place-gallery";
import { getActivityDetails, type ActivityDetails } from "../../data/activity-details";
import { discoveryItems, worlds, type DiscoveryItem, type WorldId } from "../../data/world-data";
import { PinIcon } from "../../site-header";
import { GalleryActionContent } from "../../components/gallery-action-content";
import { PropertyGallery } from "../../components/property-gallery";
import type { ListingVideo } from "../../data/site-data";
import { DeferredDiscoveryMap } from "../../components/deferred-listing-map";
import { MasuExperience } from "../../components/masu-experience";
import { GalleryExperience } from "../../components/gallery-experience";
import { useGalleryDeepLink } from "../../components/use-gallery-deep-link";
import { DetailStickyDock, type DetailSectionLink } from "../../components/detail-sticky-dock";
import { GuestReviewStudio } from "../../components/guest-review-studio";
import "./detail-spacing.css";
import { WhatsAppLeadButton } from "../../components/whatsapp-lead-button";
import { FloatingContactActions } from "../../components/floating-contact-actions";
import { DirectPhoneLink } from "../../components/direct-phone-link";
import { FeatureIcon } from "../../components/feature-icon";
import { SearchAfterResults } from "../../components/search-after-results";
import { ShareButton } from "../../components/share-dialog";
import { providerDepthLocation } from "../../lib/world-depth-policy";
import { activityRegion, activityType } from "../../lib/activity-discovery-taxonomy";
import { HomeMobileRail } from "../../components/home-mobile-rail";
import { useDocumentSeed } from "../../components/use-document-seed";
import { useSiteLanguage } from "../../i18n/locale-provider";
import { latinBusinessAlias, localizedBusinessList, localizedBusinessText } from "../../i18n/localized-business-content";
import { hourlyBreadcrumbsForLocation } from "../../data/world-search-landings";
import { spaBreadcrumbsForLocation } from "../../data/spa-search-landings";
import { discoveryBreadcrumbsForLocation } from "../../lib/place-breadcrumb-locations";
import { providerSearchBreadcrumbs } from "../../lib/provider-search-state";
import { filterSpaSourceAbout } from "../../lib/spa-about-source";

const hourlyRateDurations = {
    he: { "שעה": "שעה", "שעתיים": "שעתיים", "3 שעות": "3 שעות", "לילה": "לילה" },
    en: { "שעה": "1 hour", "שעתיים": "2 hours", "3 שעות": "3 hours", "לילה": "Overnight" },
    ru: { "שעה": "1 час", "שעתיים": "2 часа", "3 שעות": "3 часа", "לילה": "Ночь" },
    fr: { "שעה": "1 heure", "שעתיים": "2 heures", "3 שעות": "3 heures", "לילה": "Nuit" },
  };
const hourlyRateDays = {
  he: { "יום חול": "אמצע שבוע", "סוף שבוע": "סוף שבוע" },
  en: { "יום חול": "Weekday", "סוף שבוע": "Weekend" },
  ru: { "יום חול": "Будни", "סוף שבוע": "Выходные" },
  fr: { "יום חול": "En semaine", "סוף שבוע": "Week-end" },
};
const hourlyRateColumns = ["יום חול", "סוף שבוע"] as const;
type HourlyRateLanguage = keyof typeof hourlyRateDays;
type HourlyRateDay = typeof hourlyRateColumns[number];

function hourlyDurationLabel(duration: string, language: HourlyRateLanguage) {
  return hourlyRateDurations[language][duration as keyof typeof hourlyRateDurations.he] || duration;
}

function hourlyRateLabel(value: string, language: HourlyRateLanguage, translate: (value: string) => string) {
  const parts = value.split(" · ");
  const day = parts.pop();
  const duration = parts.pop();
  const room = parts.join(" · ");
  if (!room || !duration || !day) return value;
  const roomFallback = { he: room, en: "Private room", ru: "Отдельный номер", fr: "Chambre privée" }[language];
  const roomLabel = language === "he" ? room : localizedBusinessText(room, language, translate, latinBusinessAlias(room) || roomFallback);
  return `${roomLabel} · ${hourlyDurationLabel(duration, language)} · ${hourlyRateDays[language][day as HourlyRateDay] || day}`;
}

function hasListingMedia(item: DiscoveryItem) {
  return Boolean(item.image?.trim() || item.images?.some((image) => image?.trim()));
}

function localizedGalleryCount(count: number, language: "he" | "en" | "ru" | "fr") {
  if (language === "en") return `${count} ${count === 1 ? "photo" : "photos"}`;
  if (language === "fr") return `${count} ${count === 1 ? "photo" : "photos"}`;
  if (language === "ru") return `${count} ${count === 1 ? "фотография" : count < 5 ? "фотографии" : "фотографий"}`;
  return `${count} ${count === 1 ? "תמונה" : "תמונות"}`;
}

function SpaBookingDialog({ bookingUrl, title, onClose }: { bookingUrl: string; title: string; onClose: () => void }) {
  const { translate } = useSiteLanguage();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  useEffect(() => { setPortalTarget(document.body); }, []);

  useEffect(() => {
    if (!portalTarget) return;
    const previousOverflow = portalTarget.style.overflow;
    portalTarget.style.overflow = "hidden";
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      portalTarget.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, portalTarget]);

  return portalTarget && createPortal(
    <div className="spa-booking-layer" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="spa-booking-dialog" role="dialog" aria-modal="true" aria-labelledby="spa-booking-title">
        <header>
          <div><small>{translate("הזמנת ספא")}</small><h2 id="spa-booking-title">{title}</h2></div>
          <button ref={closeButton} type="button" className="spa-booking-dialog__close" onClick={onClose} aria-label={translate("סגירת חלון ההזמנה")}>×</button>
        </header>
        {!loaded ? <div className="spa-booking-dialog__loading" role="status"><span aria-hidden="true" />{translate("טוענים את פרטי ההזמנה...")}</div> : null}
        <iframe
          className={loaded ? "is-loaded" : ""}
          src={bookingUrl}
          title={`${translate("הזמנת ספא")} - ${title}`}
          onLoad={() => setLoaded(true)}
          allow="payment"
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <footer><button type="button" className="button secondary" onClick={onClose}>{translate("חזרה לעמוד המקום")}</button></footer>
      </section>
    </div>,
    portalTarget,
  );
}

function SpaPackageCard({ pack, requestedDate, onBook }: { pack: SpaPackage; requestedDate?: string; onBook: (pack: SpaPackage) => void }) {
  const { language, translate } = useSiteLanguage();
  const [imageFailed,setImageFailed] = useState(false);
  const text = spaDealCopy[language];
  const title = localizedSpaPackageTitle({title:pack.title,durationMinutes:pack.durationMinutes || null,people:pack.people || null,group:pack.group},language,translate);
  const hasImage = Boolean(pack.image) && !imageFailed;
  const packageBasis = pack.people
    ? (pack.people === 1
      ? { he: "מחיר החבילה לאדם אחד", en: "Package price for one person", ru: "Цена пакета для одного человека", fr: "Prix du forfait pour une personne" }[language]
      : { he: `מחיר החבילה עבור ${pack.people} אנשים`, en: `Package price for ${pack.people} people`, ru: `Цена пакета для ${pack.people} человек`, fr: `Prix du forfait pour ${pack.people} personnes` }[language])
    : translate("מחיר החבילה");
  return <article className="spa-package-card" id={`spa-package-${pack.id}`} onClick={() => onBook(pack)}>
    <div className={`spa-package-card__media${hasImage ? "" : " spa-package-card__media--empty"}`}>
      {hasImage
        ? <img className="spa-package-card__image" src={pack.image} alt={title} title={title} loading="lazy" decoding="async" onError={() => setImageFailed(true)} />
        : <span aria-hidden="true">{translate("חבילת ספא")}</span>}
      <div className="spa-package-card__badges">
        <span>{translate(pack.audience === "לא צוין" ? "חבילת ספא" : pack.audience)}</span>
        {pack.duration && <small>{translate(pack.duration)}</small>}
      </div>
    </div>
    <div className="spa-package-card__body">
      <h3>{title}</h3>
      {requestedDate ? <p className="spa-package-request-date" data-no-translate>{text.requested}: {new Intl.DateTimeFormat(language === "he" ? "he-IL" : language, {day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(`${requestedDate}T12:00:00Z`))}. {text.chooseDate}</p> : null}
      {pack.includes.length > 0 && <ul>{pack.includes.map((entry) => <li key={entry}>{translate(entry)}</li>)}</ul>}
      <footer>
        <div className="spa-package-card__price"><small>{packageBasis}</small><strong><CurrencyText text={pack.price} /></strong></div>
        <button className="button primary" type="button" onClick={(event) => { event.stopPropagation(); onBook(pack); }} aria-label={`בדיקת זמינות והזמנת ${pack.title}`}>{translate("בדיקת זמינות והזמנה")}</button>
      </footer>
    </div>
  </article>;
}

function SpaContent({ details }: { details: SpaDetails }) {
  const { language, translate } = useSiteLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedDate = searchParams.get("date") || "";
  const selectedPackage = searchParams.get("package");
  const dayPassOnly = searchParams.get("spaFor") === "day-pass";
  const featureIds = (searchParams.get("features") || "").split(",");
  const mealOnly = featureIds.includes("meal");
  const services = selectedSpaPackageServices(featureIds);
  const audienceParam = searchParams.get("spaAudience");
  const selectedAudience = audienceParam === "single" ? "יחיד" : audienceParam === "couple" ? "זוג" : audienceParam === "group" ? "קבוצה" : undefined;
  const packageFilterActive = dayPassOnly || mealOnly || services.length > 0 || Boolean(selectedAudience);
  const packages = details.packages.filter((pack) => (!dayPassOnly || pack.isDayPass) && (!mealOnly || pack.includesMeal)
    && (!selectedAudience || pack.audience === selectedAudience)
    && services.every((service) => spaPackageHasService(pack, service)));
  const dayPassCopy = {
    he: { title: "חבילות יום כיף", all: "לכל חבילות הספא", empty: "אין כרגע חבילות יום כיף במקום הזה." },
    en: { title: "Spa day passes", all: "View all spa packages", empty: "This venue currently has no spa day passes." },
    ru: { title: "Дневное посещение спа", all: "Все спа-пакеты", empty: "Сейчас здесь нет пакетов дневного посещения." },
    fr: { title: "Forfaits journée au spa", all: "Voir tous les forfaits spa", empty: "Ce spa ne propose actuellement aucun forfait journée." },
  }[language];
  const allPackagesParams = new URLSearchParams(searchParams.toString());
  allPackagesParams.delete("spaFor");
  allPackagesParams.delete("spaAudience");
  if (mealOnly || services.length) allPackagesParams.delete("features");
  const allPackagesHref = `${pathname}${allPackagesParams.size ? "?" + allPackagesParams : ""}#spa-packages`;
  const sourceFallback = { he: "מידע נוסף נמסר ישירות מהמקום.", en: "Additional information is supplied directly by the spa.", ru: "Дополнительная информация предоставлена непосредственно спа-центром.", fr: "Les informations complémentaires sont fournies directement par le spa." }[language];
  const addressFallback = { he: "הכתובת המלאה מופיעה בפרטי המקום.", en: "The full address appears in the venue details.", ru: "Полный адрес указан в информации о спа-центре.", fr: "L’adresse complète figure dans les informations du spa." }[language];
  const [expanded, setExpanded] = useState(false);
  const [sourceAbout, setSourceAbout] = useState<string[] | null>(() => details.sourceAbout?.length
    ? filterSpaSourceAbout(details.editorialSummary, details.sourceAbout) : null);
  const [sourceError, setSourceError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const bookingToken = searchParams.get("booking");
  const selectedBooking = bookingToken === "site"
    ? { url: details.bookingUrl, title: "בחירת חבילת ספא" }
    : details.packages.find((pack) => pack.id === bookingToken)
      ? { url: details.packages.find((pack) => pack.id === bookingToken)!.bookingUrl, title: details.packages.find((pack) => pack.id === bookingToken)!.title }
      : null;
  const setBooking = (value?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set("booking", value);
    else params.delete("booking");
    const href = params.size ? `${pathname}?${params.toString()}` : pathname;
    if (value) router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  };

  useEffect(() => {
    if (!expanded || sourceAbout) return;
    const controller = new AbortController();
    fetch(`/api/spa/description?id=${details.siteId}`, { signal: controller.signal, cache: "no-store" })
      .then((response) => { if (!response.ok) throw new Error("source_unavailable"); return response.json(); })
      .then((body: { about?: unknown; editorial?: unknown }) => {
        if (body.editorial !== "vii" || !Array.isArray(body.about) || !body.about.length || body.about.some((value) => typeof value !== "string")) throw new Error("editorial_unavailable");
        if (!controller.signal.aborted) {
          const summary = localizedBusinessText(details.editorialSummary, language, translate, sourceFallback).trim();
          setSourceAbout(filterSpaSourceAbout(summary, body.about.filter((value): value is string => typeof value === "string")));
          setSourceError(false);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setSourceError(true); });
    return () => controller.abort();
  }, [expanded, details.siteId, sourceAbout, attempt]);

  return <>
    <section className="section shell spa-about" id="spa-about">
      <div><h2>{translate("על המקום")}</h2><p className="spa-about__summary">{localizedBusinessText(details.editorialSummary, language, translate, sourceFallback)}</p>
        {(sourceAbout === null || sourceAbout.length > 0) && <button type="button" className="spa-about__more" aria-expanded={expanded} aria-controls="spa-source-description" onClick={() => setExpanded((value) => !value)}>{expanded ? "הצג פחות" : "קרא עוד"}</button>}
        <div id="spa-source-description" hidden={!expanded}>
          {expanded && <><h3>{translate("עוד על המקום")}</h3>{sourceAbout?.map((paragraph, index) => <p key={`${index}-${paragraph}`}>{localizedBusinessText(paragraph, language, translate, sourceFallback)}</p>)}{!sourceAbout && !sourceError && <p role="status">{translate("טוענים את המידע הנוסף...")}</p>}{sourceError && <p role="alert">{translate("לא הצלחנו לטעון את המידע.")} <button type="button" className="spa-about__more" onClick={() => { setSourceError(false); setAttempt((value) => value + 1); }}>{translate("נסו שוב")}</button></p>}</>}
        </div>
      </div>
      <aside>
        {details.address && <div><small>{translate("כתובת")}</small><strong>{localizedBusinessText(details.address, language, translate, addressFallback)}</strong></div>}
        {details.suitableFor.length > 0 && <div><small>{translate("מתאים עבור")}</small><strong>{details.suitableFor.map(translate).join(" · ")}</strong></div>}
      </aside>
    </section>
    {packages.length || packageFilterActive ? <section className="section section-tint" id="spa-packages">
      <div className="shell">
        <div className="section-head spa-packages-head">
          <div>
            {!dayPassOnly && <span className="eyebrow">{translate("לבחירה קלה וברורה")}</span>}
            <h2>{dayPassOnly ? dayPassCopy.title : translate("חבילות הספא")}</h2>
            {!dayPassOnly && <p>{translate("בחרו את החבילה שמתאימה לכם ובדקו מועד פנוי לפני ההזמנה.")}</p>}
          </div>
          {packageFilterActive && <Link href={allPackagesHref} prefetch={false}>{dayPassCopy.all}</Link>}
        </div>
        {packages.length > 0 ? <>
          <div className="spa-packages-grid">{packages.map((pack) => <SpaPackageCard key={pack.id} pack={pack} onBook={(selected) => setBooking(selected.id)} requestedDate={pack.id === selectedPackage && validSpaDealDate(requestedDate) ? requestedDate : undefined} />)}</div>
          <p className="spa-price-note">{translate("המחיר והזמינות הסופיים מוצגים לפני אישור ההזמנה.")}</p>
        </> : dayPassOnly && !mealOnly ? <p>{dayPassCopy.empty}</p> : null}
      </div>
    </section> : <section className="section section-tint" id="spa-packages"><div className="shell depth-final-cta"><div><span className="eyebrow">חבילות ספא</span><h2>לבירור חבילות ומחירים</h2><p>בדקו חבילות וזמינות לפני ההזמנה.</p></div><button className="button primary" type="button" onClick={() => setBooking("site")}>בדיקת אפשרויות בספא פלוס</button></div></section>}
    {selectedBooking ? <SpaBookingDialog bookingUrl={selectedBooking.url} title={selectedBooking.title} onClose={() => setBooking()} /> : null}
    {(details.treatments?.length || details.facilities.length || details.optionalFacilities?.length) ? <section className="section shell spa-details-grid">
      {details.treatments?.length ? <div id="spa-treatments" className="spa-detail-panel"><h2>{translate("טיפולים")}</h2><div className="spa-treatment-list">{details.treatments.map((treatment) => <article key={treatment.name}><strong>{translate(treatment.name)}</strong>{treatment.durations?.length ? <span>{treatment.durations.map(translate).join(" · ")}</span> : null}{treatment.priceNote ? <small><CurrencyText text={translate(treatment.priceNote)} /></small> : null}</article>)}</div></div> : null}
      {details.facilities.length > 0 || details.optionalFacilities?.length ? <div id="spa-facilities" className="spa-detail-panel spa-detail-panel--facilities"><h2>{translate("מתקנים ושירותים")}</h2><UnifiedAmenityList groups={[
        { title: "מתקני הספא", items: details.facilities },
        { title: "אפשרויות נוספות", items: details.optionalFacilities || [] },
      ]} /></div> : null}
    </section> : null}
    {(details.hours?.length || details.arrivalNotes?.length) ? <section className="section section-soft" id="spa-info"><div className="shell spa-visit-info"><div><h2>שעות ופרטים שימושיים</h2>{details.hours?.length ? <ul className="spa-hours-list" aria-label="שעות פעילות">{details.hours.map((entry) => <li key={entry}>{translate(entry)}</li>)}</ul> : null}</div>{details.arrivalNotes?.length ? <ul aria-label="פרטים שימושיים">{details.arrivalNotes.map((note) => <li key={note}>{localizedBusinessText(note, language, translate, sourceFallback)}</li>)}</ul> : null}</div></section> : null}
    {details.faq?.length ? <section className="section shell spa-faq"><div className="section-head"><div><span className="eyebrow">{translate("שאלות נפוצות")}</span><h2>{translate("כל מה שרציתם לדעת")}</h2></div></div><div>{details.faq.map((entry) => <details key={entry.question}><summary>{translate(entry.question)}</summary><p>{translate(entry.answer)}</p></details>)}</div></section> : null}
  </>;
}

const masuServiceLinks: Record<string, string> = {
  "home-massage": "https://masu.co.il/partners/?page=product&lang=he",
  "home-facial": "https://masu.co.il/partners/?page=skincare&lang=he",
  "office-wellness": "https://masu.co.il/your-office-massage/",
  "event-massage": "https://masu.co.il/your-pamper-party/",
};

function ProviderServiceCard({ itemId, providerName, phone, service, priceLabel, bookingMode }: { itemId: string; providerName: string; phone?: string; service: ProviderService; priceLabel: string; bookingMode: "full" | "whatsapp" }) {
  const { translate } = useSiteLanguage();
  const requestHref = `/booking?world=providers&place=${encodeURIComponent(itemId)}&service=${encodeURIComponent(service.id)}`;
  const masuServiceHref = itemId === "masu-home-wellness" ? masuServiceLinks[service.id] : undefined;
  return <article className="provider-service-card">
    <span>{translate(service.suitableFor)}</span>
    <h3>{translate(service.title)}</h3>
    <p>{translate(service.description)}</p>
    <ul>{service.includes.map((entry) => <li key={entry}>{translate(entry)}</li>)}</ul>
    <strong className="provider-service-price"><CurrencyText text={translate(priceLabel)} /></strong>
    {masuServiceHref
      ? <a
          className="button primary"
          href={masuServiceHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${service.title} באתר מאסו, נפתח בלשונית חדשה`}
        >בחירת השירות באתר מאסו</a>
      : bookingMode === "whatsapp"
        ? phone ? <WhatsAppLeadButton world="providers" placeId={itemId} placeName={providerName} businessPhone={phone} serviceName={service.title} buttonLabel="הזמנה בוואטסאפ" /> : null
        : <Link className="button primary" href={requestHref}>התחלת הזמנה</Link>}
  </article>;
}

function ProviderContent({ itemId, providerName, details, priceLabel }: { itemId: string; providerName: string; details: ProviderDetails; priceLabel: string }) {
  const { translate } = useSiteLanguage();
  const bookingMode = details.bookingMode || "full";
  return <>
    <section className="section shell provider-about" id="provider-about">
      <div><h2>{translate("מה אפשר להזמין")}</h2>{details.about.map((paragraph) => <p key={paragraph}>{translate(paragraph)}</p>)}</div>
      <aside>
        <span>{translate("תחום")}</span><strong>{translate(details.category)}</strong>
        <span>{translate("מתאים עבור")}</span><strong>{details.occasions.slice(0, 3).map(translate).join(" · ")}</strong>
        <span>דרך ההזמנה</span><strong>{bookingMode === "whatsapp" ? "הזמנה קצרה בוואטסאפ" : "תהליך הזמנה מלא באתר"}</strong>
        {details.phone ? <><span>{translate("שיחה ישירה")}</span><DirectPhoneLink phone={details.phone} placeName={providerName} className="provider-phone" tracking={{ placeId: itemId, placeName: providerName, world: "providers", placement: "provider_detail" }} /></> : null}
      </aside>
    </section>
    <section className="section section-tint provider-services-section" id="provider-services"><div className="shell"><div className="section-head"><div><h2>שירותים וחבילות להזמנה</h2><p>{bookingMode === "whatsapp" ? "בוחרים שירות וממלאים פרטים כדי לפנות לספק בוואטסאפ." : "בוחרים שירות וממשיכים לתיאום המועד והפרטים."}</p></div></div><div className="provider-services-grid">{details.services.map((service) => <ProviderServiceCard key={service.id} itemId={itemId} providerName={providerName} phone={details.phone} service={service} priceLabel={priceLabel} bookingMode={bookingMode} />)}</div></div></section>
    <section className="section shell provider-occasions"><div><h2>{translate("סוגי אירועים")}</h2></div><div>{details.occasions.map((occasion) => <span key={occasion}>{translate(occasion)}</span>)}</div></section>
    <section className="section section-soft provider-process-section" id="provider-process"><div className="shell"><div className="section-head"><div><h2>{translate("איך מזמינים")}</h2></div></div><ol className="provider-process">{details.process.map((step, index) => <li key={step}><span>{index + 1}</span><p>{translate(step)}</p></li>)}</ol></div></section>
    <section className="section shell provider-practical" id="provider-info"><div><h2>{translate("חשוב לדעת")}</h2></div><ul>{details.practicalNotes.map((note) => <li key={note}>{translate(note)}</li>)}</ul></section>
    <section className="section shell provider-faq" id="provider-faq"><div className="section-head"><div><span className="eyebrow">{translate("שאלות נפוצות")}</span><h2>{translate("תשובות לפני ההזמנה")}</h2></div></div><div>{details.faq.map((entry) => <details key={entry.question}><summary>{translate(entry.question)}</summary><p>{translate(entry.answer)}</p></details>)}</div></section>
    <section className="section provider-final-cta"><div className="shell"><div><h2>{bookingMode === "whatsapp" ? "פונים ישירות לספק" : "ממשיכים להזמנה מלאה ומסודרת"}</h2><p>{bookingMode === "whatsapp" ? "שלחו את פרטי האירוע לספק ובדקו יחד זמינות ומחיר." : "בחרו מועד, ציינו את מספר המשתתפים ובקשו את השירות שמתאים לכם."}</p></div><div>{bookingMode === "whatsapp" && details.phone ? <WhatsAppLeadButton world="providers" placeId={itemId} placeName={providerName} businessPhone={details.phone} serviceName={details.services[0]?.title} buttonLabel="הזמנה בוואטסאפ" /> : <Link className="button primary" href={`/booking?world=providers&place=${encodeURIComponent(itemId)}`}>התחלת הזמנה</Link>}</div></div></section>
  </>;
}

function HourlyContent({ item, details, verifiedFacilities }: { item: (typeof discoveryItems)[number]; details: HourlyDetails; verifiedFacilities?: React.ReactNode }) {
  const { language, translate } = useSiteLanguage();
  const hourlyFallback = {
    he: { about: "המידע והמחירים מאושרים ישירות מול המקום.", room: "חדר פרטי", roomDescription: "אפשרות אירוח פרטית לפי שעה.", note: "יש לאשר את הפרטים מול המקום." },
    en: { about: "Details and prices are confirmed directly with the property.", room: "Private room", roomDescription: "A private hourly-stay option.", note: "Please confirm the details directly with the property." },
    ru: { about: "Информация и цены подтверждаются непосредственно объектом.", room: "Отдельный номер", roomDescription: "Вариант частного почасового размещения.", note: "Подтвердите детали непосредственно у объекта." },
    fr: { about: "Les informations et les tarifs sont confirmés directement avec l’établissement.", room: "Chambre privée", roomDescription: "Une option de séjour privé à l’heure.", note: "Veuillez confirmer les détails auprès de l’établissement." },
  }[language];
  const safeHourlyText = (value: string | undefined | null, fallback: string) => localizedBusinessText(value, language, translate, fallback);
  const [selectedDuration, setSelectedDuration] = useState(details.rates[0]?.duration || "");
  const selectedRate = details.rates.find((rate) => rate.duration === selectedDuration);
  const contactCopy = {
    he: { eyebrow: "תיאום ישיר", title: "בדיקת זמינות מול המקום", selected: (duration: string, price: string) => `בחרתם ${duration}, במחיר בסיס של ${price}. `, confirm: "בשיחה מאשרים תאריך, שעה, חדר, מחיר והנחיות הגעה.", payment: "התשלום והתיאום נעשים ישירות מול המקום." },
    en: { eyebrow: "Direct coordination", title: "Check availability with the property", selected: (duration: string, price: string) => `You selected ${duration}, with a base price of ${price}. `, confirm: "Confirm the date, time, room, final price and arrival instructions directly with the property.", payment: "Payment and coordination are handled directly with the property." },
    ru: { eyebrow: "Прямое согласование", title: "Проверка доступности напрямую", selected: (duration: string, price: string) => `Вы выбрали ${duration}, базовая цена ${price}. `, confirm: "Подтвердите дату, время, номер, итоговую цену и инструкции по прибытию непосредственно у объекта.", payment: "Оплата и согласование выполняются непосредственно с объектом." },
    fr: { eyebrow: "Coordination directe", title: "Vérifier la disponibilité auprès de l’établissement", selected: (duration: string, price: string) => `Vous avez choisi ${duration}, au tarif de base de ${price}. `, confirm: "Confirmez la date, l’heure, la chambre, le tarif final et les modalités d’arrivée auprès de l’établissement.", payment: "Le paiement et la coordination se font directement avec l’établissement." },
  }[language];
  const contactVisibility = useContactVisibility("hourly", item.id);
  const phoneHref = contactVisibility.phone && item.phone ? `tel:${item.phone.replace(/[^\d+]/g, "")}` : undefined;
  const [unitGallery, setUnitGallery] = useState<{ name: string; images: string[] } | null>(null);

  return <>
    <section className="section shell hourly-overview" id="hourly-about">
      <div className="hourly-overview__copy"><span className="eyebrow">כל המידע במקום אחד</span><h2>{translate("על המקום")}</h2>{details.about.map((paragraph) => <p key={paragraph}>{safeHourlyText(paragraph, hourlyFallback.about)}</p>)}</div>
      <div className="hourly-overview__facts" aria-label="פרטי שהייה מרכזיים">
        <article><small>סוג שהייה</small><strong>אירוח פרטי לפי שעה</strong></article>
        <article><small>תיאום</small><strong>ישירות מול המקום</strong></article>
        <article><small>אישור</small><strong>לאחר בחירת שעה וחדר</strong></article>
        {details.entryDisclosure ? <article><small>{translate("אופן הכניסה")}</small><strong>{translate(details.entryDisclosure.label)}</strong></article> : null}
      </div>
    </section>
    <section className="section section-tint hourly-rooms" id="hourly-options"><div className="shell">
      <div className="section-head"><div><span className="eyebrow">אפשרויות האירוח</span><h2>החדרים והמחירים</h2><p>בוחרים חדר ומשך שהייה, ואז מאשרים מול המקום את השעה הפנויה והמחיר הסופי.</p></div></div>
      {details.stayOptions.length ? <div className="hourly-room-grid">{details.stayOptions.map((option, index) => {
        const rateRows = new Map<string, Partial<Record<HourlyRateDay, typeof details.rates[number]>>>();
        for (const rate of details.rates) {
          const parts = rate.duration.split(" · ");
          const day = parts.pop();
          const duration = parts.pop();
          if (parts.join(" · ") !== option.title || !duration || (day !== "יום חול" && day !== "סוף שבוע")) continue;
          const row = rateRows.get(duration) ?? {};
          row[day] = rate;
          rateRows.set(duration, row);
        }
        const images = option.images ?? [];
        const roomName = safeHourlyText(option.title, latinBusinessAlias(option.title) || `${hourlyFallback.room} ${index + 1}`);
        return <article className={`hourly-room-card${images.length ? "" : " hourly-room-card--no-media"}`} key={option.roomId ?? option.title}>
          <header className="hourly-room-card__identity">
            <h3>{roomName}</h3>
            <p>{safeHourlyText(option.description, hourlyFallback.roomDescription)}</p>
          </header>
          {images.length ? <button
            className="hourly-room-card__media"
            type="button"
            onClick={() => setUnitGallery({ name: `${item.name} · ${option.title}`, images })}
            aria-label={`${translate("פתיחת גלריה")} ${roomName}`}
          >
            <img src={images[0]} alt={roomName} title={roomName} loading="lazy" decoding="async" />
            <span>{translate("לגלריה")} · {images.length}</span>
          </button> : null}
          <div className="hourly-room-card__body">
            {option.amenities.length || option.amenityGroups.length ? <UnifiedAmenityList items={option.amenities} groups={option.amenityGroups} groupHeading="h4" /> : null}
            {rateRows.size ? <div className="hourly-room-card__rates" role="group" aria-label={`${translate("מחירים")} · ${roomName}`} dir={language === "he" ? "rtl" : "ltr"}>
              {hourlyRateColumns.map((day) => <p className="hourly-room-card__rate-heading" data-no-translate key={day}>{hourlyRateDays[language][day]}</p>)}
              {[...rateRows].flatMap(([duration, row]) => hourlyRateColumns.map((day) => {
                const rate = row[day];
                const key = `${duration} · ${day}`;
                if (!rate) return <span aria-hidden="true" key={key} />;
                const label = hourlyDurationLabel(duration, language);
                return <button
                  key={key}
                  type="button"
                  className={selectedDuration === rate.duration ? "selected" : ""}
                  onClick={() => setSelectedDuration(rate.duration)}
                  aria-pressed={selectedDuration === rate.duration}
                  aria-label={`${label} · ${hourlyRateDays[language][day]} · ${rate.price}`}
                >
                  <span data-no-translate>{label}</span>
                  <strong><CurrencyText text={rate.price} /></strong>
                </button>;
              }))}
            </div> : <p className="hourly-room-card__no-rate">{translate("למחיר ולבירור זמינות, פנו למקום.")}</p>}
          </div>
        </article>;
      })}</div> : details.rates.length ? <div className="hourly-rate-grid" role="group" aria-label="מחירי בסיס לפי חדר ומשך שהייה">{details.rates.map((rate) => <button key={rate.duration} type="button" className={selectedDuration === rate.duration ? "selected" : ""} onClick={() => setSelectedDuration(rate.duration)} aria-pressed={selectedDuration === rate.duration}><span data-no-translate>{hourlyRateLabel(rate.duration, language, translate)}</span><strong><CurrencyText text={rate.price} /></strong></button>)}</div> : <p>{translate("למחירי החדרים ולבירור זמינות, פנו למקום.")}</p>}
      <div className="hourly-contact-card" id="hourly-contact"><div><span className="eyebrow">{contactCopy.eyebrow}</span><h3>{contactCopy.title}</h3><p><CurrencyText text={(selectedRate ? contactCopy.selected(hourlyRateLabel(selectedRate.duration, language, translate), selectedRate.price) : "") + contactCopy.confirm} /></p></div><aside><small>{translate("טלפון המקום")}</small>{phoneHref ? <DirectPhoneLink phone={item.phone} placeName={item.name} className="hourly-phone-number" tracking={{ placeId: item.id, placeName: item.name, world: "hourly", placement: "hourly_detail" }} /> : <span className="hourly-phone-missing">{translate("מספר טלפון אינו זמין כרגע")}</span>}<small>{contactCopy.payment}</small></aside></div>
    </div></section>
    <section className="section shell hourly-practical">
      {verifiedFacilities || details.amenities.length || details.amenityGroups.length ? <div id="hourly-amenities"><h2>{translate(verifiedFacilities ? "מתקנים ושירותים" : "מאפייני המקום")}</h2>{verifiedFacilities ?? <UnifiedAmenityList items={details.amenities} groups={details.amenityGroups} />}</div> : null}
      <div id="hourly-info"><span className="eyebrow">לפני שמגיעים</span><h2>{translate("מידע שימושי")}</h2><div className="hourly-info-list">{details.arrivalNotes.map((entry) => <p key={entry}>{safeHourlyText(entry, hourlyFallback.note)}</p>)}</div></div>
    </section>
    <section className="section shell depth-faq" id="hourly-faq"><div className="section-head"><div><h2>{translate("שאלות נפוצות")}</h2></div></div>{details.faq.map((entry) => <details key={entry.question}><summary>{translate(entry.question)}</summary><p>{translate(entry.answer)}</p></details>)}</section>
    {unitGallery && <GalleryExperience property={unitGallery} open onClose={() => setUnitGallery(null)} />}
    <section className="section depth-final-cta"><div className="shell"><div><h2>מאשרים שעה ישירות מול המקום</h2><p>בודקים חדר, שעה, מחיר והנחיות הגעה בשיחה.</p></div>{phoneHref ? <a className="button primary" href={phoneHref}>חיוג למקום</a> : <a className="button primary" href="#hourly-contact">לפרטי הקשר</a>}</div></section>
  </>;
}

function ActivityContent({ itemId, details }: { itemId: string; details: ActivityDetails }) {
  const onlineHref = `/booking?world=activities&place=${encodeURIComponent(itemId)}&offer=activity-order`;
  const contactVisibility = useContactVisibility("attractions", itemId);
  const phoneHref = contactVisibility.phone && details.booking?.phone ? `tel:${details.booking.phone.replace(/[^\d+]/g, "")}` : "";
  return <>
    <section className="section shell depth-about" id="activity-about"><div><h2>על החוויה</h2>{details.about.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</div><aside>{details.facts.map((fact) => <div key={fact.label}><small>{fact.label}</small><strong>{fact.value}</strong></div>)}</aside></section>
    <section className="section section-tint" id="activity-highlights"><div className="shell"><div className="section-head"><div><h2>מה מחכה בדרך</h2></div></div><div className="depth-card-grid">{details.highlights.map((entry) => <article key={entry}><h3>{entry}</h3></article>)}</div></div></section>
    <section className="section shell depth-columns"><div id="activity-plan"><h2>{details.kind === "matching" ? "כך מתאימים את החוויה" : "תוכנית מוצעת"}</h2><ol>{details.plan.map((entry, index) => <li key={entry}><span>{index + 1}</span><p>{entry}</p></li>)}</ol></div><div id="activity-preparation"><h2>מה חשוב להכין</h2><ul>{details.preparation.map((entry) => <li key={entry}>{entry}</li>)}</ul></div></section>
    {details.booking ? <section className="section section-soft activity-booking" id="activity-booking"><div className="shell activity-booking__inner"><div><span className="eyebrow">לפי אופן העבודה של הספק</span><h2>איך מזמינים את האטרקציה?</h2><p>{details.booking.note}</p></div><div className="activity-booking__actions">{details.booking.mode !== "phone" ? <Link className="button primary" href={onlineHref}>{details.booking.onlineLabel || "רכישה אונליין"}</Link> : phoneHref ? <a className="button secondary" href={phoneHref}>הזמנה בטלפון</a> : null}</div></div></section> : null}
    <section className="section shell depth-faq" id="activity-faq"><div className="section-head"><div><h2>שאלות נפוצות</h2></div></div>{details.faq.map((entry) => <details key={entry.question}><summary>{entry.question}</summary><p>{entry.answer}</p></details>)}</section>
    <section className="section depth-final-cta"><div className="shell"><div><h2>{details.kind === "matching" ? "מזמינים חוויה שמתאימה להרכב שלכם" : "שומרים את התוכנית וממשיכים לבחור מקום אירוח"}</h2><p>{details.kind === "matching" ? "בחרו חוויה ובדקו את המועד, המחיר ומה כלול לפני ההזמנה." : "אפשר לחזור לחיפוש ולבחור מקום באזור שמתאים למסלול."}</p></div>{details.booking ? <div className="activity-booking__actions">{details.booking.mode !== "phone" ? <Link className="button primary" href={onlineHref}>{details.booking.onlineLabel || "רכישה אונליין"}</Link> : phoneHref ? <a className="button secondary" href={phoneHref}>הזמנה בטלפון</a> : null}</div> : <Link className="button primary" href={details.kind === "matching" ? `/booking?world=activities&place=${encodeURIComponent(itemId)}` : "/"}>{details.kind === "matching" ? "הזמנה אונליין" : "לחיפוש מקום אירוח"}</Link>}</div></section>
  </>;
}

export default function DiscoveryPlacePage({ initialId, initialItem, relatedItems, searchInventory, initialSpaDetails, initialHourlyDetails, verifiedFacilities, videos }:
  { initialId: string; initialItem?: DiscoveryItem; relatedItems?: DiscoveryItem[]; searchInventory?: SearchDepthInventoryPlace[];
    initialSpaDetails?: SpaDetails; initialHourlyDetails?: HourlyDetails; verifiedFacilities?: React.ReactNode; videos?: ListingVideo[] }) {
  const { language, translate } = useSiteLanguage();
  const { galleryOpen, galleryStart, galleryTab, openGallery, closeGallery, updateGallerySelection } = useGalleryDeepLink();
  const item = useMemo(() => initialItem || discoveryItems.find((entry) => entry.id === initialId) || discoveryItems[0], [initialId, initialItem]);
  const world = worlds.find((entry) => entry.id === item.world) || worlds[2];
  const detailCopy = {
    he: { name: "עסק מאומת", location: "ישראל", description: (name: string, location: string) => `${name} נמצא ב${location}. בעמוד מרוכזים התמונות, השירותים, המידע המעשי ודרכי ההזמנה שנמסרו לאתר.` },
    en: { name: "Verified business", location: "Israel", description: (name: string, location: string) => `${name} is located in ${location}. This page brings together its photos, services, practical details and booking options.` },
    ru: { name: "Проверенный объект", location: "Израиль", description: (name: string, location: string) => `${name} находится в регионе ${location}. На странице собраны фотографии, услуги, практическая информация и способы бронирования.` },
    fr: { name: "Établissement vérifié", location: "Israël", description: (name: string, location: string) => `${name} se trouve en ${location}. Cette page regroupe les photos, les services, les informations pratiques et les options de réservation.` },
  }[language];
  const safeDetailText = (value: string | undefined | null, fallback: string) => localizedBusinessText(value, language, translate, fallback);
  const localizedItemName = safeDetailText(item.name, latinBusinessAlias(item.name) || detailCopy.name);
  const localizedArea = safeDetailText(item.area, detailCopy.location);
  const localizedLocation = safeDetailText(item.location, localizedArea);
  const localizedDescription = safeDetailText(item.description, detailCopy.description(localizedItemName, localizedLocation));
  const localizedFeatures = localizedBusinessList(item.features, language, translate);
  const breadcrumbPrefix = {
    he: { hourly: "חדרים לפי שעה ב", spa: "ספא ב", activities: "אטרקציות ב", providers: "ספקים ב" },
    en: { hourly: "Hourly rooms in ", spa: "Spa in ", activities: "Activities in ", providers: "Providers in " },
    ru: { hourly: "Почасовые комнаты в ", spa: "Спа в ", activities: "Развлечения в ", providers: "Поставщики в " },
    fr: { hourly: "Chambres à l’heure à ", spa: "Spa à ", activities: "Activités à ", providers: "Prestataires à " },
  }[language];
  const localizedBreadcrumbs = (items: Array<{ name: string; path?: string }>, prefix: string) =>
    localizedPlaceBreadcrumbs(items, language, prefix, value => safeDetailText(value, latinBusinessAlias(value) || detailCopy.location));
  const relatedRotation = useDocumentSeed();
  const related = nearbyRecommendations((relatedItems || discoveryItems).filter((entry) => entry.world === item.world && hasListingMedia(entry)), item,
    { key: (entry) => entry.id, exclude: item.id, rotationSeed: relatedRotation }).items;
  const spaDetails = item.world === "spa" ? initialSpaDetails || getSpaDetails(item.id) : undefined;
  const providerDetails = item.world === "providers" ? getProviderDetails(item.id) : undefined;
  const providerBreadcrumbs = item.world === "providers" ? providerSearchBreadcrumbs(item) : null;
  const hourlyDetails = useMemo(() => item.world === "hourly" ? initialHourlyDetails || getHourlyDetails(item) : undefined, [item, initialHourlyDetails]);
  const activityDetails = item.world === "activities" ? getActivityDetails(item) : undefined;
  const hourlyGalleryImages = hourlyDetails?.galleryImages;
  const bundledGalleryImages = useMemo(() => hourlyGalleryImages?.length ? hourlyGalleryImages : [...new Set(item.images?.length ? item.images : item.image ? [item.image] : [])], [hourlyGalleryImages, item.image, item.images]);
  const [discoveryGalleryImages, setGalleryImages] = useState(bundledGalleryImages);
  const [currentHourlyGallery, setCurrentHourlyGallery] = useState<({ id: string } & ReturnType<typeof hourlyPlaceGallery>) | null>(null);
  useEffect(() => {
    if (!galleryOpen || item.world !== "hourly" || !/^hourly-\d+$/.test(item.id)) return;
    const controller = new AbortController();
    void fetch(`/api/catalog?world=rooms&id=${item.id.slice("hourly-".length)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const { entry } = await response.json() as { entry?: { summary?: NonNullable<Parameters<typeof hourlyPlaceGallery>[0]> & { id?: string } } };
        if (controller.signal.aborted || entry?.summary?.id !== item.id) return;
        const gallery = hourlyPlaceGallery(entry.summary);
        if (gallery.images.length) setCurrentHourlyGallery({ id: item.id, ...gallery });
      }).catch(() => { /* Keep the verified build snapshot if the request fails. */ });
    return () => controller.abort();
  }, [galleryOpen, item.id, item.world]);
  useEffect(() => {
    if (item.world === "hourly") return;
    // Spa place pages already include the full gallery from the selected catalog entry.
    if (item.world === "spa") return;
    setGalleryImages(bundledGalleryImages);
    const controller = new AbortController();
    void fetch("/api/vii/card-galleries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ world: item.world, id: item.id }], includeGalleries: true }),
      cache: "no-store",
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const payload = await response.json() as { galleries?: Record<string, string[]> };
      const current = payload.galleries?.[`${item.world}:${item.id}`];
      if (current?.length) {
        const uniqueImages = [...new Set(current)];
        if (uniqueImages.length >= bundledGalleryImages.length) setGalleryImages(uniqueImages);
      }
    }).catch(error => {
      if (error instanceof DOMException && error.name === "AbortError") return;
    });
    return () => controller.abort();
  }, [bundledGalleryImages, item.id, item.world]);
  const activeHourlyGallery = currentHourlyGallery?.id === item.id ? currentHourlyGallery : null;

  const galleryImages = hourlyDetails ? activeHourlyGallery?.images ?? bundledGalleryImages : item.world === "spa" ? bundledGalleryImages : discoveryGalleryImages;
  const gallerySubject = { name: item.name, images: galleryImages, galleryGroups: activeHourlyGallery?.galleryGroups ?? hourlyDetails?.galleryGroups, videos };
  const usesHeroCarousel = item.world === "spa" || item.world === "hourly";
  function openHeroGallery(index: number) {
    const groupedImages = gallerySubject.galleryGroups?.flatMap(group => [...new Set(group.images)]);
    const groupedIndex = groupedImages?.indexOf(galleryImages[index]) ?? -1;
    openGallery("all", groupedIndex >= 0 ? groupedIndex : index);
  }
  const sections = useMemo<DetailSectionLink[]>(() => {
    if (spaDetails) return [
      { href: "#spa-about", label: "על המקום" },
      { href: "#spa-packages", label: spaDetails.packages?.length ? "חבילות" : "הזמנה" },
      ...(spaDetails.treatments?.length ? [{ href: "#spa-treatments" as const, label: "טיפולים" }] : []),
      ...(spaDetails.facilities.length || spaDetails.optionalFacilities?.length ? [{ href: "#spa-facilities" as const, label: "מתקנים" }] : []),
      ...(spaDetails.hours?.length ? [{ href: "#spa-info" as const, label: "שעות ופרטים" }] : []),
      ...(item.lat && item.lng ? [{ href: "#location" as const, label: "מפה" }] : []),
      { href: "#reviews", label: translate("חוות דעת") },
    ];
    if (providerDetails) return [
      { href: "#provider-about", label: "על הספק" }, { href: "#provider-services", label: "שירותים" },
      { href: "#provider-process", label: "איך מזמינים" }, { href: "#provider-info", label: "חשוב לדעת" },
      { href: "#provider-faq", label: translate("שאלות נפוצות") }, { href: "#reviews", label: translate("חוות דעת") },
    ];
    if (hourlyDetails) return [
      { href: "#hourly-about", label: "על המקום" }, { href: "#hourly-options", label: "אפשרויות שהייה" },
      ...(verifiedFacilities || hourlyDetails.amenities.length || hourlyDetails.amenityGroups.length ? [{ href: "#hourly-amenities" as const, label: "מה במקום" }] : []), { href: "#hourly-info", label: "לפני שמגיעים" },
      { href: "#hourly-faq", label: translate("שאלות נפוצות") },
      ...(item.lat && item.lng ? [{ href: "#location" as const, label: translate("מפה") }] : []),
      { href: "#reviews", label: translate("חוות דעת") },
    ];
    return [
      { href: "#activity-about", label: "על החוויה" }, { href: "#activity-highlights", label: "מה מחכה בדרך" },
      { href: "#activity-plan", label: "תכנון מלא" }, { href: "#activity-preparation", label: "מה להכין" },
      ...(activityDetails?.booking ? [{ href: "#activity-booking" as const, label: "איך מזמינים" }] : []),
      { href: "#activity-faq", label: translate("שאלות נפוצות") }, { href: "#reviews", label: translate("חוות דעת") },
    ];
  }, [activityDetails, hourlyDetails, providerDetails, spaDetails, item.lat, item.lng, translate, verifiedFacilities]);
  const activityPhoneOnly = activityDetails?.booking?.mode === "phone";
  const contactVisibility = useContactVisibility(item.world, item.id);
  const phone = contactVisibility.phone ? item.world === "hourly" ? item.phone : activityPhoneOnly ? activityDetails.booking?.phone : undefined : undefined;
  const onlineHref = item.id === "masu-home-wellness" || item.world === "hourly" || activityPhoneOnly ? undefined : item.world === "providers" && providerDetails?.bookingMode === "whatsapp"
    ? "#provider-services"
    : item.world === "spa" && spaDetails?.packages?.length
    ? "#spa-packages"
    : `/booking?world=${item.world}&place=${encodeURIComponent(item.id)}`;
  const onlineLabel = item.world === "spa" ? "בחירת חבילת ספא" : item.world === "providers" ? "בחירת שירות" : "הזמנה אונליין";

  return <PageShell variant={item.world as WorldId} searchPlace={{ name: localizedItemName, location: localizedLocation }}>
    <ViewedItemTracker id={item.id} world={item.world} name={item.name} location={`${item.location}, ${item.area}`} image={item.image} href={`/discover/place/${item.id}`} meta={item.priceLabel || item.duration} />
    <main id="main-content" className={`discovery-detail discovery-detail--${item.world}`}>
      <BreadcrumbTrail items={item.world === "hourly"
        ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...localizedBreadcrumbs(hourlyBreadcrumbsForLocation(item.area, item.location), breadcrumbPrefix.hourly), { name: localizedItemName }]
        : item.world === "spa"
          ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...localizedBreadcrumbs(spaBreadcrumbsForLocation(item.area, item.location), breadcrumbPrefix.spa), { name: localizedItemName }]
          : item.world === "activities"
            ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...localizedBreadcrumbs(discoveryBreadcrumbsForLocation("activities", item.area, item.location), breadcrumbPrefix.activities), { name: localizedItemName }]
            : [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...(providerBreadcrumbs?.category ? [{ ...providerBreadcrumbs.category, name: translate(providerBreadcrumbs.category.name) }] : []), ...localizedBreadcrumbs(providerBreadcrumbs?.regions || [], breadcrumbPrefix.providers), { name: localizedItemName }]} />
      <section className="shell discovery-detail__hero">
        <div className="discovery-detail__copy"><span className="eyebrow">{translate(world.label)}</span><h1>{localizedItemName}</h1><p className="discovery-detail__location"><PinIcon />{localizedLocation}, {localizedArea}</p><ExpandableDescription text={localizedDescription} />{item.world !== "hourly" && <div className="discovery-card__chips">{localizedFeatures.map((feature) => <span key={feature}><FeatureIcon label={feature} className="discovery-card__chip-icon" /><span>{feature}</span></span>)}</div>}<div className="discovery-detail__actions">{spaDetails ? <a className="button primary" href="#spa-packages">{translate("לבחירת חבילה")}</a> : providerDetails ? <a className="button primary" href="#provider-services">{translate("לבחירת שירות")}</a> : hourlyDetails ? <DirectPhoneLink phone={item.phone} placeName={localizedItemName} className="button primary" tracking={{ placeId: item.id, placeName: item.name, world: "hourly", placement: "hourly_title" }} /> : activityDetails?.booking ? <a className="button primary" href="#activity-booking">{translate("איך מזמינים")}</a> : activityDetails ? <a className="button primary" href="#activity-plan">{translate("לתכנון המלא")}</a> : <Link className="button primary" href={world.href}>{translate("לכל האפשרויות")}</Link>} {item.world === "spa" ? <ShareButton title={item.name} image={item.image} /> : null}</div></div>
        <div className={`discovery-detail__media discovery-card__placeholder--${item.world}`}>
          <FavoriteButton id={item.id} world={item.world} name={item.name} location={`${item.location}, ${item.area}`} image={item.image} href={`/discover/place/${item.id}`} meta={item.priceLabel || item.duration} className={usesHeroCarousel ? "discovery-detail__favorite property-gallery__favorite" : "discovery-detail__favorite"} />
          {usesHeroCarousel
            ? <PropertyGallery key={item.id} carousel images={galleryImages} name={localizedItemName}
                onOpen={openHeroGallery} onOpenVideos={videos?.length ? () => openGallery("videos", 0) : undefined} />
            : item.image ? <><button className="discovery-detail__gallery-media" type="button" data-gallery-trigger onClick={() => openGallery("all", 0)} aria-label={`${translate("פתיחת הגלריה של")} ${localizedItemName}`}><img src={item.image} alt={localizedItemName} title={localizedItemName} /></button><button className="discovery-detail__gallery-launch gallery-action-button" type="button" data-gallery-trigger onClick={() => openGallery("all", 0)} aria-label={`${translate("פתיחת הגלריה של")} ${localizedItemName}`} title={translate("לגלריה")}><GalleryActionContent label={translate("לגלריה")} meta={localizedGalleryCount(galleryImages.length, language)} /></button></> : null}
        </div>
      </section>
      <DetailStickyDock name={localizedItemName} sections={sections} onlineHref={onlineHref} onlineLabel={onlineLabel} phone={phone} />
      {spaDetails ? <SpaContent key={spaDetails.siteId} details={spaDetails} /> : null}
      {providerDetails ? <ProviderContent itemId={item.id} providerName={item.name} details={providerDetails} priceLabel={item.priceLabel || "מחיר ייקבע לפני אישור"} /> : null}
      {hourlyDetails ? <HourlyContent item={item} details={hourlyDetails} verifiedFacilities={verifiedFacilities} /> : null}
      {activityDetails ? <ActivityContent itemId={item.id} details={activityDetails} /> : null}
      {((spaDetails && item.lat && item.lng) || (hourlyDetails && item.lat && item.lng)) ? <section className={`section shell discovery-location discovery-location--${item.world}`} id="location"><div className="discovery-location__intro"><h2>המקום על המפה</h2><p>{item.world === "spa" ? "המיקום במפה הוא אזורי. הכתובת המדויקת מופיעה בפרטי המקום." : "רואים את אזור המקום ושומרים על פרטיות מלאה. פרטי ההגעה המדויקים נמסרים לאחר אישור."}</p></div><DeferredDiscoveryMap items={[item]} tone={item.world === "spa" ? "spa" : "hourly"} single /></section> : null}
      {(item.world === "spa" || item.world === "hourly") && <div className="shell discovery-detail__accessibility"><ListingAccessibility slug={item.id} features={item.features} /></div>}
      <div className="section shell"><GuestReviewStudio placeName={localizedItemName} subjectId={item.id} rating={item.rating} /></div>
      {(item.world === "spa" || item.world === "hourly") && item.id !== "masu-home-wellness" ? <div className="section shell"><MasuExperience context={item.world === "spa" ? "spa" : "hourly"} /></div> : null}
      <section className="section section-tint"><div className="shell"><div className="section-head"><div><h2>{translate("עוד אפשרויות שכדאי לראות")}</h2></div></div><HomeMobileRail shufflePlaces id="discovery-detail-related" label={translate("עוד אפשרויות שכדאי לראות")} className="discovery-grid">{related.map((entry) => <DiscoveryCard key={entry.id} item={entry} />)}</HomeMobileRail></div></section>
      {item.world === "hourly" ? <FloatingContactActions world="hourly" placeId={item.id} placeName={item.name} phone={item.phone} whatsapp={item.whatsapp} serviceName="חדרים לפי שעה" /> : null}
      {item.world === "providers" ? <FloatingContactActions world="providers" placeId={item.id} placeName={item.name} phone={providerDetails?.phone || item.phone} whatsapp={providerDetails?.bookingMode === "whatsapp" ? providerDetails.phone : item.whatsapp} serviceName={providerDetails?.services[0]?.title || "שירות"} /> : null}
      {(item.world === "spa" || item.world === "activities") && onlineHref ? <FloatingContactActions world={item.world} placeId={item.id} placeName={item.name} onlineHref={onlineHref} onlineLabel={onlineLabel} /> : null}
      {(item.world === "spa" || item.world === "hourly" || item.world === "providers" || item.world === "activities") ? <SearchAfterResults world={item.world} discoveryOnly location={item.world === "providers" ? providerDepthLocation(item.serviceAreas) : item.world === "activities" ? activityRegion(item) || undefined : item.location} inventory={searchInventory || [item, ...(relatedItems || []).filter(entry => entry.world === item.world)].map(entry => ({ location: entry.location, area: item.world === "activities" ? activityRegion(entry) || "" : entry.area, type: item.world === "activities" ? activityType(entry) || undefined : undefined, serviceAreas: entry.serviceAreas }))} /> : null}
    </main>
    <GalleryExperience key={`${item.id}-${galleryOpen ? `${galleryTab}-${galleryStart}` : "closed"}`} property={{ ...gallerySubject, name: localizedItemName }} open={galleryOpen} initialIndex={galleryStart} initialTab={galleryTab} onSelectionChange={updateGallerySelection} onClose={closeGallery} />
  </PageShell>;
}
