"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Pencil } from "lucide-react";
import type { Property, StayOption } from "../data/site-data";
import type { ResolvedAvailability } from "./property-card";
import { CalendarIcon } from "../site-header";
import { DirectWhatsAppLink, WhatsAppLeadButton } from "./whatsapp-lead-button";
import { ResilientImage } from "./resilient-image";
import { DirectPhoneLink } from "./direct-phone-link";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";
import { legacyAvailabilitySourceFor } from "../lib/legacy-availability-sources";
import { recommendVacationUnits } from "../lib/vacation-party-recommendation.mjs";
import { supplierPhoneLink, supplierWhatsAppNumber } from "../lib/supplier-contact";

type VacationBookingHubProps = {
  property: Property;
  dates: string;
  from: string;
  till: string;
  guests: number;
  maxGuests: number;
  selectedPrice: string;
  availability: ResolvedAvailability | null;
  availabilityStatus?: "idle" | "loading" | "ready" | "error";
  availabilityMode: "live" | "demo" | "inquiry";
  bookingEnabled?: boolean;
  bookingHref: string;
  ownerWhatsapp?: string;
  phone?: string;
  phoneHref?: string;
  illustrative?: boolean;
  onOpenCalendar: () => void;
  onGuestsChange: (guests: number) => void;
  onRetryAvailability?: () => void;
};

type BookingState = "choose-dates" | "checking" | "available-price" | "price-only" | "available-no-price" | "inquiry-only" | "check-error" | "no-data" | "unavailable" | "unavailable-alternatives" | "unavailable-price" | "too-many-guests";

function countNights(from: string, till: string) {
  const arrival = Date.parse(`${from}T00:00:00Z`);
  const departure = Date.parse(`${till}T00:00:00Z`);
  if (!Number.isFinite(arrival) || !Number.isFinite(departure) || departure <= arrival) return 0;
  return Math.round((departure - arrival) / 86_400_000);
}

function bookingUnits(property: Property): StayOption[] {
  if (property.roomOptions?.length) return property.roomOptions;
  return [{ name: property.name, quantity: property.scenario === "multi" ? Math.max(1, property.units || 1) : 1, guests: property.guests, bedrooms: property.bedrooms || 1, image: property.image, features: property.features }];
}

const languageLocales: Record<SiteLanguage, string> = {
  he: "he-IL",
  en: "en-GB",
  ru: "ru-RU",
  fr: "fr-FR",
};

function localizedShortDate(value: string, language: SiteLanguage) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(languageLocales[language], { day: "numeric", month: "short" }).format(date);
}

function localizedDateRange(from: string, till: string, fallback: string, language: SiteLanguage) {
  if (!from || !till) return fallback;
  const separator: Record<SiteLanguage, string> = { he: " עד ", en: " to ", ru: " – ", fr: " au " };
  return `${localizedShortDate(from, language)}${separator[language]}${localizedShortDate(till, language)}`;
}

function bookingState(hasDates: boolean, exceedsCapacity: boolean, availability: ResolvedAvailability | null, nightlyPrice: number, availabilityMode: "live" | "demo" | "inquiry", availabilityStatus: VacationBookingHubProps["availabilityStatus"]): BookingState {
  if (availabilityMode === "inquiry") return "inquiry-only";
  if (!hasDates) return "choose-dates";
  if (exceedsCapacity) return "too-many-guests";
  if (availabilityStatus === "loading") return "checking";
  if (availabilityStatus === "error" && availability?.availability !== "available") return "check-error";
  if (!availability) return "no-data";
  if (availability.availability === "available") return nightlyPrice > 0 ? "available-price" : "available-no-price";
  if (availability.availability === "unavailable") {
    if (availability.alternatives?.length) return "unavailable-alternatives";
    return nightlyPrice > 0 ? "unavailable-price" : "unavailable";
  }
  return nightlyPrice > 0 ? "price-only" : "no-data";
}

function stateCopy(state: BookingState) {
  if (state === "choose-dates") return { title: "בדיקת תאריך", text: "בחרו תאריכים כדי לראות זמינות ומחיר" };
  if (state === "checking") return { title: "בודקים זמינות ומחיר", text: "מעדכנים כעת את פרטי השהייה מול המקום" };
  if (state === "available-price") return { title: "פנוי ויש מחיר", text: "אפשר להמשיך עכשיו להזמנה מהירה" };
  if (state === "available-no-price") return { title: "פנוי, המחיר דורש אישור", text: "פונים למקום לקבלת מחיר מדויק" };
  if (state === "price-only") return { title: "יש מחיר, הזמינות טרם אושרה", text: "נבדוק מול המקום לפני הזמנה" };
  if (state === "inquiry-only") return { title: "התקשרו לבירור זמינות", text: "הזמינות והמחיר נבדקים ישירות מול המקום" };
  if (state === "check-error") return { title: "לא הצלחנו לבדוק כרגע", text: "אפשר לנסות שוב או לפנות ישירות למקום" };
  if (state === "no-data") return { title: "התקשרו לבירור זמינות", text: "אפשר לשלוח בקשת זמינות מסודרת" };
  if (state === "unavailable-alternatives") return { title: "אין זמינות", text: "אפשר לבחור חלופה או לשנות תאריכים" };
  if (state === "unavailable-price") return { title: "אין זמינות", text: "אפשר לבחור תאריך אחר" };
  if (state === "too-many-guests") return { title: "ההרכב גדול מתפוסת המקום", text: "עדכנו את כמות האורחים כדי להמשיך" };
  return { title: "אין זמינות", text: "בחרו תאריך אחר ובדקו שוב" };
}

function bedroomsCopy(bedrooms: number) {
  return bedrooms === 1 ? "חדר שינה אחד" : `${bedrooms} חדרי שינה`;
}

function unitBookingHref(baseHref: string, index: number, nightlyPrice?: number) {
  const [pathname, query = ""] = baseHref.split("?");
  const params = new URLSearchParams(query);
  params.set("unitIndex", String(index + 1));
  if (nightlyPrice && nightlyPrice > 0) params.set("price", String(nightlyPrice));
  return `${pathname}?${params.toString()}`;
}

export function VacationBookingHub({ property, dates, from, till, guests, maxGuests, selectedPrice, availability, availabilityStatus = "idle", availabilityMode, bookingEnabled = true, bookingHref, ownerWhatsapp, phone, phoneHref, illustrative = false, onOpenCalendar, onGuestsChange, onRetryAvailability }: VacationBookingHubProps) {
  const [failedUnitImages, setFailedUnitImages] = useState<Set<string>>(() => new Set());
  const { language, translate } = useSiteLanguage();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pendingAvailability, setPendingAvailability] = useState<{ dateKey: string; value: ResolvedAvailability } | null>(null);
  const launchRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const units = bookingUnits(property);
  const nights = countNights(from, till);
  const hasDates = Boolean(from && till && nights > 0);
  const availabilityLoading = hasDates && availabilityStatus === "loading";
  const dateKey = `${from}|${till}`;
  const displayedAvailability = bookingEnabled && availabilityLoading && pendingAvailability?.dateKey === dateKey
    ? pendingAvailability.value
    : availability;
  const suppliedPrice = Number(selectedPrice) > 0 ? Number(selectedPrice) : 0;
  const rawNightlyPrice = displayedAvailability?.nightlyPrice || (illustrative || property.demoOperations?.fictional ? suppliedPrice : 0);
  const nightlyPrice = rawNightlyPrice;
  const state = bookingState(hasDates, guests > maxGuests, displayedAvailability, nightlyPrice, availabilityMode, availabilityStatus);
  const minimumStayNotMet = Boolean(hasDates && displayedAvailability?.minimumNights && nights < displayedAvailability.minimumNights);
  const restrictions = {
    he: { minimum: (n: number) => `נדרשים לפחות ${n} לילות`, minimumUnknown: "קיימת מגבלת מינימום לילות", later: "בחרו תאריך עזיבה מאוחר יותר", closed: "אין כניסה בתאריך שבחרתם", another: "בחרו תאריך הגעה אחר", average: "בממוצע ללילה" },
    en: { minimum: (n: number) => `Minimum stay: ${n} nights`, minimumUnknown: "A minimum stay applies", later: "Choose a later check-out date", closed: "Check-in is closed on this date", another: "Choose another arrival date", average: "average per night" },
    ru: { minimum: (n: number) => `Минимум ${n} ночей`, minimumUnknown: "Действует минимальный срок проживания", later: "Выберите более позднюю дату выезда", closed: "Заезд в эту дату недоступен", another: "Выберите другую дату заезда", average: "в среднем за ночь" },
    fr: { minimum: (n: number) => `Séjour minimum : ${n} nuits`, minimumUnknown: "Une durée minimale de séjour s’applique", later: "Choisissez une date de départ plus tardive", closed: "Arrivée impossible à cette date", another: "Choisissez une autre date d’arrivée", average: "en moyenne par nuit" },
  }[language];
  const summary = minimumStayNotMet
    ? { title: restrictions.minimum(displayedAvailability!.minimumNights!), text: restrictions.later }
    : displayedAvailability?.unavailableReason === "min_nights" ? { title: restrictions.minimumUnknown, text: restrictions.later }
    : displayedAvailability?.unavailableReason === "closed_to_arrival" ? { title: restrictions.closed, text: restrictions.another }
    : stateCopy(state);
  const stayRestricted = minimumStayNotMet || displayedAvailability?.unavailableReason === "min_nights"
    || displayedAvailability?.unavailableReason === "closed_to_arrival";
  const quickBooking = state === "available-price" && bookingEnabled && !stayRestricted;
  const unavailable = state === "unavailable" || state === "unavailable-price" || state === "unavailable-alternatives" || state === "too-many-guests";
  const totalPrice = displayedAvailability?.totalPrice ?? (nightlyPrice > 0 && nights > 0 ? nightlyPrice * nights : 0);
  const displayDates = localizedDateRange(from, till, dates, language);
  const numberLocale = languageLocales[language];
  const unitPriceCopy = {
    he: { night: " ליחידה", stay: " ליחידה אחת" },
    en: { night: " per unit", stay: " for one unit" },
    ru: { night: " за единицу", stay: " за одну единицу" },
    fr: { night: " par unité", stay: " pour une unité" },
  }[language];
  const unitAvailability = units.map((room, index) => ({
    room,
    index,
    quote: displayedAvailability?.units?.find((unit) => unit.index === index),
  }));
  const availableUnitCount = unitAvailability.reduce((total, { quote }) => total + (quote?.availability === "available" ? Math.max(1, quote.availableCount) : 0), 0);
  const totalUnitCount = units.reduce((total, room) => total + Math.max(1, room.quantity || 1), 0);
  // A legacy quote describes sellable units only when the property model and the
  // source response have the same unit catalog. Never mix a live whole-property
  // quote with older editorial room prices, because that creates two prices for
  // what appears to be the same booking.
  const usesLiveLegacyAvailability = Boolean(legacyAvailabilitySourceFor(property.slug));
  const hasVerifiedUnitCatalog = property.scenario === "multi"
    && Boolean(displayedAvailability?.units?.length)
    && (!usesLiveLegacyAvailability || displayedAvailability!.units!.length === units.length);
  const showUnitChoices = property.scenario === "multi" && (availabilityMode === "inquiry" || hasVerifiedUnitCatalog);
  const inquiryRecommendation = availabilityMode === "inquiry" && hasDates
    ? recommendVacationUnits(units.map((room, index) => ({
        index,
        availableCount: Math.max(1, room.quantity || 1),
        maxGuests: room.guests,
      })), guests) as NonNullable<ResolvedAvailability["recommendation"]> | null
    : null;
  const recommendation = displayedAvailability?.recommendation || inquiryRecommendation;
  const recommendationNames = recommendation?.items.map((item) => ({
    ...item,
    name: units[item.index]?.name || `יחידה ${item.index + 1}`,
  })) || [];
  const recommendationNeedsEnquiry = Boolean(recommendation && (availabilityMode === "inquiry" || recommendation.unitCount > 1));
  const statusSummary = state === "available-price" && !bookingEnabled
    ? { title: "פנוי ויש מחיר", text: "הזמנה לתאריכים האלה נעשית בטלפון מול המקום" }
    : state === "available-price" && recommendation && recommendation.unitCount > 1
    ? { title: "פנוי בהרכב המומלץ", text: availabilityMode === "demo" ? "המחיר והזמינות מוצגים להמחשה בלבד" : "המחיר המאומת כולל את היחידות שבהמלצה" }
    : summary;
  const directQuickBooking = quickBooking && (!recommendation || recommendation.unitCount === 1);
  const contactCopy = {
    he: { price: "לקבלת מחיר ולהזמנה פונים ישירות למקום.", enquiry: "לבירור ולהזמנה פונים ישירות למקום.", unknown: "הזמינות טרם אושרה", whatsapp: "הזמנה בוואטסאפ", phone: "חיוג למקום" },
    en: { price: "Contact the property for a price and to book.", enquiry: "Contact the property to enquire or book.", unknown: "Availability has not been confirmed", whatsapp: "Book on WhatsApp", phone: "Call the property" },
    ru: { price: "Уточните цену и забронируйте напрямую у объекта.", enquiry: "Свяжитесь с объектом, чтобы уточнить условия и забронировать.", unknown: "Наличие пока не подтверждено", whatsapp: "Бронь через WhatsApp", phone: "Позвонить объекту" },
    fr: { price: "Contactez l’établissement pour connaître le prix et réserver.", enquiry: "Contactez l’établissement pour vous renseigner ou réserver.", unknown: "La disponibilité reste à confirmer", whatsapp: "Réserver sur WhatsApp", phone: "Appeler l’établissement" },
  }[language];
  const directPhone = Boolean(phoneHref && supplierPhoneLink(phone));
  const directWhatsApp = Boolean(supplierWhatsAppNumber(ownerWhatsapp));
  const canContact = directPhone || directWhatsApp;
  const contactState = state === "available-no-price" || state === "price-only" || state === "no-data" || state === "check-error" || state === "available-price" && !bookingEnabled;
  const showAvailableBadge = state === "available-price" && !stayRestricted;
  const showDirectContact = contactState && canContact && !availabilityLoading && !stayRestricted;
  const contactActions = canContact ? <div className="vacation-booking-hub__contact-actions">
    {directWhatsApp && ownerWhatsapp ? <DirectWhatsAppLink world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} initialDate={from} initialTill={till} initialGuests={guests} buttonLabel={contactCopy.whatsapp} buttonClassName="stay-card__contact stay-card__contact--whatsapp" /> : null}
    {directPhone ? <DirectPhoneLink phone={phone} placeName={property.name} label={contactCopy.phone} className="stay-card__contact stay-card__contact--phone" tracking={{ placeId: property.slug, placeName: property.name, world: "vacation", placement: "property_detail" }} /> : null}
  </div> : null;
  const directContactDescription = state === "available-no-price" ? contactCopy.price : contactCopy.enquiry;
  const statusTitle = state === "no-data" && !stayRestricted ? contactCopy.unknown : translate(statusSummary.title);
  const statusDescription = showDirectContact ? directContactDescription : !contactState || stayRestricted ? translate(statusSummary.text) : "";
  const availableLabel = { he: "פנוי", en: "Available", ru: "Доступно", fr: "Disponible" }[language];
  const unitCopy = {
    he: { available: "פנויה בתאריכים שבחרתם", unavailable: "לא פנויה בתאריכים שבחרתם", confirm: "הזמינות תאושר מול המקום", inquiry: "זמינות ומחיר באישור המקום", inquiryHint: "הפנייה תישלח עם התאריכים וההרכב", error: "לא הצלחנו לבדוק כרגע", errorHint: "אפשר לנסות שוב או לפנות למקום", combination: "זמינה כחלק מהשילוב המומלץ", tooSmall: "היחידה אינה מספיקה לבדה להרכב", confirmPrice: "המחיר דורש אישור", otherDate: "אפשר לבדוק תאריך אחר", quick: "הזמנה מהירה של", checkOther: "בדיקת תאריך אחר", check: "בדיקת זמינות", checkDates: "בדיקת תאריכים ל", choose: "בחרו יחידה פנויה מהרשימה", enquire: "פנייה לבירור זמינות", call: "חיוג לבירור זמינות", retry: "בדיקה חוזרת", combinationCheck: "בדיקת שילוב יחידות", availableCount: (count: number, total: number) => `${count} מתוך ${total} יחידות פנויות`, perNight: "ללילה", totalStay: "לכל השהייה" },
    en: { available: "Available for your selected dates", unavailable: "Unavailable for your selected dates", confirm: "Availability will be confirmed with the property", inquiry: "Availability and price confirmed by the property", inquiryHint: "Your dates and party will be included", error: "We could not check right now", errorHint: "Try again or contact the property", combination: "Available as part of the recommended combination", tooSmall: "This unit cannot host the whole party alone", confirmPrice: "Price needs confirmation", otherDate: "You can check another date", quick: "Quick book", checkOther: "Check another date", check: "Check availability for", checkDates: "Check dates for", choose: "Choose an available unit from the list", enquire: "Enquire about availability", call: "Call about availability", retry: "Try again", combinationCheck: "Check a unit combination", availableCount: (count: number, total: number) => `${count} of ${total} units available`, perNight: "per night", totalStay: "for the entire stay" },
    ru: { available: "Доступна на выбранные даты", unavailable: "Недоступна на выбранные даты", confirm: "Доступность подтвердит объект", inquiry: "Наличие и цену подтвердит объект", inquiryHint: "Даты и состав гостей будут переданы", error: "Не удалось проверить сейчас", errorHint: "Попробуйте ещё раз или свяжитесь с объектом", combination: "Доступна в составе рекомендуемой комбинации", tooSmall: "Эта единица не вмещает всю группу", confirmPrice: "Цена требует подтверждения", otherDate: "Можно проверить другую дату", quick: "Быстро забронировать", checkOther: "Проверить другую дату", check: "Проверить доступность", checkDates: "Проверить даты для", choose: "Выберите доступный вариант из списка", enquire: "Уточнить наличие", call: "Позвонить по наличию", retry: "Повторить проверку", combinationCheck: "Проверить комбинацию", availableCount: (count: number, total: number) => `Доступно ${count} из ${total}`, perNight: "за ночь", totalStay: "за всё проживание" },
    fr: { available: "Disponible aux dates choisies", unavailable: "Indisponible aux dates choisies", confirm: "La disponibilité sera confirmée par l’établissement", inquiry: "Disponibilité et prix confirmés par l’établissement", inquiryHint: "Les dates et le nombre de personnes seront transmis", error: "Vérification impossible pour le moment", errorHint: "Réessayez ou contactez l’établissement", combination: "Disponible dans la combinaison recommandée", tooSmall: "Cette unité ne suffit pas seule pour le groupe", confirmPrice: "Prix à confirmer", otherDate: "Vous pouvez vérifier une autre date", quick: "Réservation rapide", checkOther: "Vérifier une autre date", check: "Vérifier la disponibilité de", checkDates: "Vérifier les dates pour", choose: "Choisissez une unité disponible dans la liste", enquire: "Demander la disponibilité", call: "Appeler pour vérifier", retry: "Réessayer", combinationCheck: "Vérifier une combinaison", availableCount: (count: number, total: number) => `${count} unité(s) disponible(s) sur ${total}`, perNight: "par nuit", totalStay: "pour tout le séjour" },
  }[language];
  const unitActionLabel = (prefix: string, unitName: string) => language === "he" ? `${prefix}${unitName}` : `${prefix} ${unitName}`;
  const inquiryCopy = {
    he: {
      eyebrow: "זמינות באישור המקום",
      title: "הזמינות במקום נבדקת ישירות מול הצוות",
      text: "המקום אינו מנהל יומן הזמנות מקוון, ולכן הזמינות והמחיר אינם מוצגים באתר. אפשר להתקשר או לשלוח הודעה בוואטסאפ ולקבל תשובה ישירות מהמקום.",
      call: "התקשרו למקום",
      whatsapp: "שלחו הודעה בוואטסאפ",
    },
    en: {
      eyebrow: "Availability confirmed by the property",
      title: "Check availability directly with the property",
      text: "This property does not manage an online booking calendar, so availability and prices are not shown on the site. Call or send a WhatsApp message for a direct answer.",
      call: "Call the property",
      whatsapp: "Send a WhatsApp message",
    },
    ru: {
      eyebrow: "Наличие подтверждает объект",
      title: "Уточните наличие напрямую у объекта",
      text: "Объект не ведёт онлайн-календарь бронирования, поэтому наличие и цены не отображаются на сайте. Позвоните или напишите в WhatsApp, чтобы получить ответ напрямую.",
      call: "Позвонить объекту",
      whatsapp: "Написать в WhatsApp",
    },
    fr: {
      eyebrow: "Disponibilité confirmée par l’établissement",
      title: "Vérifiez la disponibilité directement auprès de l’établissement",
      text: "Cet établissement ne gère pas de calendrier de réservation en ligne. Les disponibilités et les prix ne sont donc pas affichés sur le site. Appelez ou envoyez un message WhatsApp pour obtenir une réponse directe.",
      call: "Appeler l’établissement",
      whatsapp: "Envoyer un message WhatsApp",
    },
  }[language];

  useEffect(() => {
    if (!dialogOpen) return;
    const launcher = launchRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialogOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      launcher?.focus();
    };
  }, [dialogOpen]);

  const openCalendar = () => {
    setDialogOpen(false);
    onOpenCalendar();
  };

  const changeGuests = (nextGuests: number) => {
    if (availabilityStatus === "ready" && availability) {
      setPendingAvailability({ dateKey, value: availability });
    }
    onGuestsChange(nextGuests);
  };

  if (availabilityMode === "inquiry") return <section id="booking-summary" tabIndex={-1} className="vacation-booking-hub vacation-booking-hub--inquiry-only" aria-labelledby="vacation-booking-title">
    <div className="vacation-booking-hub__inquiry-copy">
      <span className="eyebrow">{inquiryCopy.eyebrow}</span>
      <h2 id="vacation-booking-title">{inquiryCopy.title}</h2>
      <p>{inquiryCopy.text}</p>
    </div>
    <div className="vacation-booking-hub__inquiry-actions">
      {phone && phoneHref ? <DirectPhoneLink phone={phone} placeName={property.name} label={inquiryCopy.call} className="button primary" tracking={{ placeId: property.slug, placeName: property.name, world: "vacation", placement: "property_detail" }} /> : null}
      {ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName="בירור זמינות ומחיר" initialGuests={guests} buttonLabel={inquiryCopy.whatsapp} buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-hub__inquiry-whatsapp" /> : null}
    </div>
  </section>;

  return <section id="booking-summary" tabIndex={-1} className={`vacation-booking-hub vacation-booking-hub--${state}`} aria-labelledby="vacation-booking-title">
    <h2 id="vacation-booking-title" className="sr-only">{translate("בדיקת תאריכים והזמנה")}</h2>
    <div className={hasDates ? "vacation-booking-hub__card" : undefined}>
      <button
        ref={launchRef}
        type="button"
        data-vii-calendar-launch={hasDates ? undefined : true}
        className={`vacation-booking-hub__launcher vacation-booking-hub__launcher--${hasDates ? "selected" : "empty"}`}
        onClick={() => hasDates ? setDialogOpen(true) : onOpenCalendar()}
        aria-haspopup="dialog"
        aria-label={hasDates ? `${translate("עריכת תאריכים וכמות אורחים")}, ${displayDates}, ${translate(`${guests} אורחים`)}` : translate("בחירת תאריכי צ׳ק-אין וצ׳ק-אאוט")}
      >
        <span className="vacation-booking-hub__launcher-icon" aria-hidden="true"><CalendarIcon /></span>
        <span className="vacation-booking-hub__launcher-copy">
          {hasDates ? <><strong>{displayDates}</strong><small>{translate(`${guests} אורחים`)}</small></> : <strong>{translate("בחרו תאריכים")}</strong>}
        </span>
        {hasDates ? <span className="vacation-booking-hub__launcher-action"><Pencil size={16} aria-hidden="true" />{translate("עריכה")}</span> : null}
      </button>
      {hasDates ? <div className="vacation-booking-hub__result">
        <div className="vacation-booking-hub__result-main" role="status" aria-live="polite">
          <div className="vacation-booking-hub__result-copy">
            {showAvailableBadge ? <span className="vacation-booking-hub__available"><span aria-hidden="true"><Check size={12} strokeWidth={3} /></span>{availableLabel}</span> : <strong>{statusTitle}</strong>}
            {!directQuickBooking && statusDescription ? <small>{statusDescription}</small> : null}
          </div>
          {state === "available-price" && !stayRestricted && totalPrice > 0 ? <div className="vacation-booking-hub__result-price">
            <strong><bdi dir="ltr">₪&nbsp;{totalPrice.toLocaleString(numberLocale, { maximumFractionDigits: 2 })}</bdi></strong>
            <small>{unitCopy.totalStay}{recommendation?.unitCount && recommendation.unitCount > 1 ? translate(" לכל ההרכב") : property.scenario === "multi" ? unitPriceCopy.stay : ""}</small>
          </div> : null}
        </div>
        {directQuickBooking ? <Link className="button primary vacation-booking-hub__quick-book" href={bookingHref}><CalendarIcon />{translate("הזמנה מהירה")}</Link> : null}
        {showDirectContact ? contactActions : null}
      </div> : null}
    </div>

    {dialogOpen ? <div className="vacation-booking-dialog-layer" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialogOpen(false); }}>
      <section ref={dialogRef} tabIndex={-1} className="vacation-booking-dialog" role="dialog" aria-modal="true" aria-busy={availabilityLoading} aria-labelledby="vacation-booking-dialog-title" aria-describedby="vacation-booking-dialog-description">
        <header className="vacation-booking-dialog__header">
          <div>
            <small>{property.name}</small>
            <h2 id="vacation-booking-dialog-title">בדיקת תאריכים והזמנה</h2>
            <p id="vacation-booking-dialog-description">תאריך, אורחים ויחידה במקום אחד.</p>
          </div>
          <button type="button" className="vacation-booking-dialog__close" onClick={() => setDialogOpen(false)} aria-label="סגירת פרטי ההזמנה">×</button>
        </header>

        <div className="vacation-booking-dialog__body">
          <div className="vacation-booking-dialog__selection" aria-label="פרטי השהייה">
            <button type="button" className="vacation-booking-dialog__date" onClick={openCalendar} aria-label={`בחירת תאריכי שהייה, ${displayDates}`}>
              <CalendarIcon />
              <span><small>צ׳ק-אין וצ׳ק-אאוט</small><strong>{hasDates ? displayDates : "בחירת תאריכים"}</strong></span>
              <b>{hasDates ? "עריכה" : "בחירה"}</b>
            </button>
            <div className="vacation-booking-dialog__guests" role="group" aria-label="כמות אורחים">
              <span><small>{guests >= maxGuests ? `${translate("עד")} ${maxGuests}` : translate("כמות אורחים")}</small><strong aria-live="polite">{translate(`${guests} אורחים`)}</strong></span>
              <div>
                <button type="button" onClick={() => changeGuests(Math.max(1, guests - 1))} disabled={guests <= 1} aria-label="הפחתת אורח">−</button>
                <button type="button" onClick={() => changeGuests(Math.min(maxGuests, guests + 1))} disabled={guests >= maxGuests} aria-label="הוספת אורח">+</button>
              </div>
            </div>
          </div>

          {availabilityLoading ? <div className="vacation-booking-dialog__status vacation-booking-dialog__status--loading" role="status" aria-live="polite">
            <span aria-hidden="true"></span>
            <div><strong>מעדכנים זמינות</strong><small>המחיר והיחידות מתעדכנים לפי כמות האורחים</small></div>
          </div> : state !== "no-data" || showDirectContact ? <div className={`vacation-booking-dialog__status vacation-booking-dialog__status--${unavailable ? "unavailable" : quickBooking || state === "available-no-price" ? "available" : "confirm"}`} role="status" aria-live="polite">
            <span aria-hidden="true"></span>
            <div><strong>{statusTitle}</strong>{statusDescription ? <small>{statusDescription}</small> : null}</div>
            {nightlyPrice > 0 ? <b><bdi dir="ltr">₪&nbsp;{(totalPrice || nightlyPrice).toLocaleString(numberLocale)}</bdi></b> : null}
          </div> : null}

          {!availabilityLoading && recommendation ? <section className="vacation-booking-dialog__recommendation" aria-labelledby="vacation-party-recommendation-title">
            <div className="vacation-booking-dialog__recommendation-heading">
              <div><small>ההמלצה שלנו להרכב שלכם</small><h3 id="vacation-party-recommendation-title">{recommendation.unitCount === 1 ? `${recommendationNames[0]?.name || property.name} לכל ההרכב` : `${recommendation.unitCount} יחידות אירוח ל־${guests} אורחים`}</h3></div>
              <span>{availabilityMode === "live" ? "לפי זמינות מאומתת" : availabilityMode === "demo" ? "זמינות לדוגמה" : "לפי קיבולת המקום"}</span>
            </div>
            {recommendationNames.length ? <ul>{recommendationNames.map((item) => <li key={item.index}><span>{item.quantity > 1 ? `${item.quantity} × ` : ""}{translate(item.name)}</span><small>עד {item.maxGuests * item.quantity} אורחים</small></li>)}</ul> : null}
            <div className="vacation-booking-dialog__recommendation-footer">
               <p>{availabilityMode === "demo" ? "הזמינות והמחיר מוצגים להמחשת הממשק בלבד." : recommendation.totalPrice ? <><strong><bdi dir="ltr">₪&nbsp;{recommendation.totalPrice.toLocaleString(numberLocale)}</bdi></strong> לכל השהייה</> : "המחיר הסופי יאושר לפני הזמנה."}</p>
            </div>
          </section> : null}

          {!availabilityLoading && displayedAvailability?.alternatives?.length ? <div className="vacation-booking-dialog__alternatives"><strong>תאריכים חלופיים</strong><div>{displayedAvailability.alternatives.map((alternative) => <button type="button" key={`${alternative.from}-${alternative.till}`} onClick={openCalendar}><span>{localizedDateRange(alternative.from, alternative.till, "", language)}</span><b><bdi dir="ltr">₪&nbsp;{alternative.nightlyPrice.toLocaleString(numberLocale)}</bdi></b></button>)}</div></div> : null}

          {showUnitChoices ? <div className={`vacation-booking-dialog__units${availabilityLoading ? " is-updating" : ""}`} aria-hidden={availabilityLoading || undefined} inert={availabilityLoading || undefined}>
            <div className="vacation-booking-dialog__units-heading">
              <div><small>{property.scenario === "single" ? "המקום כולו" : `${units.length} סוגי יחידות`}</small><h3>{property.scenario === "single" ? property.name : "יחידות אירוח לבחירה"}</h3></div>
              <span>{property.scenario === "single" ? `עד ${property.guests} אורחים` : "הפרטים המלאים לפי צורך"}</span>
            </div>
            <div className="vacation-booking-dialog__unit-list">
              {unitAvailability.map(({ room, index, quote }) => {
                const isAvailable = quote?.availability === "available";
                const isUnavailable = quote?.availability === "unavailable";
                const unitFitsParty = guests <= (quote?.maxGuests || room.guests);
                const includedInRecommendation = Boolean(recommendation?.items.some((item) => item.index === index));
                const unitNightlyPrice = quote?.nightlyPrice;
                const unitTotalPrice = quote?.totalPrice || (unitNightlyPrice && nights > 0 ? unitNightlyPrice * nights : 0);
                 const canBookUnit = bookingEnabled && availabilityStatus === "ready" && isAvailable && unitFitsParty && Boolean(unitNightlyPrice);
                 const statusTitle = availabilityStatus === "error"
                    ? unitCopy.error
                    : isAvailable && unitFitsParty
                      ? unitCopy.available
                      : isAvailable && includedInRecommendation
                        ? unitCopy.combination
                        : isAvailable
                          ? unitCopy.tooSmall
                          : isUnavailable ? unitCopy.unavailable : unitCopy.confirm;
                return <article className={`vacation-booking-dialog__unit${isAvailable ? " is-available" : isUnavailable ? " is-unavailable" : ""}`} key={room.name}>
                  {room.image && !failedUnitImages.has(room.image) ? <ResilientImage className="vacation-booking-dialog__unit-image" src={room.image} alt="" title="" data-image-role="decorative" loading="lazy" onFailure={() => setFailedUnitImages((current) => new Set(current).add(room.image))} /> : <div className="vacation-booking-dialog__unit-image vacation-booking-dialog__unit-image--missing" aria-hidden="true" />}
                  <div className="vacation-booking-dialog__unit-content">
                    <div className="vacation-booking-dialog__unit-main">
                      <span className="vacation-booking-dialog__unit-mark" aria-hidden="true"></span>
                      <div><h4>{room.name}</h4><p>עד {room.guests} אורחים{room.bedrooms > 0 ? ` · ${bedroomsCopy(room.bedrooms)}` : ""}{room.area ? ` · ${room.area} מ״ר` : ""}</p></div>
                      {property.scenario === "multi" && room.quantity > 1 ? <b>{`${room.quantity} יחידות`}</b> : null}
                    </div>
                    {hasDates ? <div className="vacation-booking-dialog__unit-availability" role="status">
                      <div>
                        <strong>{statusTitle}</strong>
                         {unitNightlyPrice ? <small><bdi dir="ltr">₪&nbsp;{unitNightlyPrice.toLocaleString(numberLocale)}</bdi> {unitCopy.perNight}{unitTotalPrice ? <> · <bdi dir="ltr">₪&nbsp;{unitTotalPrice.toLocaleString(numberLocale)}</bdi> {unitCopy.totalStay}</> : null}</small> : <small>{availabilityStatus === "error" ? unitCopy.errorHint : isAvailable ? unitCopy.confirmPrice : unitCopy.otherDate}</small>}
                      </div>
                    {canBookUnit ? <Link className="button primary vacation-booking-dialog__unit-action" href={unitBookingHref(bookingHref, index, unitNightlyPrice)}>{unitCopy.quick} {translate(room.name)}</Link>
                        : isAvailable && unitFitsParty && Boolean(unitNightlyPrice) && !bookingEnabled && phoneHref ? <a className="button primary vacation-booking-dialog__unit-action" href={phoneHref}>הזמנה בטלפון</a>
                         : availabilityStatus === "error" && onRetryAvailability ? <button className="button secondary vacation-booking-dialog__unit-action" type="button" onClick={onRetryAvailability}>{unitCopy.retry}</button>
                              : isUnavailable ? <button className="button secondary vacation-booking-dialog__unit-action" type="button" onClick={openCalendar}>{unitCopy.checkOther}</button>
                                : isAvailable && !unitFitsParty && ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={`${unitCopy.combinationCheck}: ${translate(room.name)}`} initialDate={from} initialTill={till} initialGuests={guests} buttonLabel={unitCopy.combinationCheck} buttonClassName="button secondary vacation-booking-dialog__unit-action" /> : null}
                    </div> : <button className="button secondary vacation-booking-dialog__unit-action vacation-booking-dialog__unit-action--dates" type="button" onClick={openCalendar}>{unitActionLabel(unitCopy.checkDates, translate(room.name))}</button>}
                    {room.features.length ? <details><summary>פרטי היחידה</summary><p>{room.features.join(" · ")}</p></details> : null}
                  </div>
                </article>;
              })}
            </div>
          </div> : null}
        </div>

        <footer className="vacation-booking-dialog__footer">
          {nightlyPrice > 0 || illustrative ? <div className="vacation-booking-dialog__footer-copy">
            {nightlyPrice > 0 ? <><strong><bdi dir="ltr">₪&nbsp;{nightlyPrice.toLocaleString(numberLocale, { maximumFractionDigits: 2 })}</bdi> {displayedAvailability?.priceMode === "nightly_average" ? restrictions.average : unitCopy.perNight}{recommendation?.unitCount && recommendation.unitCount > 1 ? " לכל ההרכב" : property.scenario === "multi" ? unitPriceCopy.night : ""}</strong>{totalPrice ? <small><bdi dir="ltr">₪&nbsp;{totalPrice.toLocaleString(numberLocale)}</bdi> לכל {nights} הלילות{recommendation?.unitCount && recommendation.unitCount > 1 ? " לכל ההרכב" : property.scenario === "multi" ? unitPriceCopy.stay : ""}</small> : null}</> : null}
            {illustrative ? <em>המחשה בלבד, ללא חיוב</em> : null}
          </div> : null}
          <div className="vacation-booking-dialog__footer-actions">
            {availabilityLoading ? <span className="vacation-booking-dialog__loading-note">מעדכנים זמינות</span>
              : showDirectContact ? contactActions
              : state === "check-error" && onRetryAvailability ? <button className="button primary" type="button" onClick={onRetryAvailability}>בדיקה חוזרת</button>
              : state === "inquiry-only" && ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName="בקשת זמינות" initialDate={from} initialTill={till} initialGuests={guests} buttonLabel="שלחו הודעה בוואטסאפ" buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-dialog__whatsapp" />
              : state === "inquiry-only" && phoneHref ? <a className="button primary" href={phoneHref}>חיוג לבירור זמינות</a>
              : recommendationNeedsEnquiry && ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={`בדיקת ההרכב המומלץ: ${recommendationNames.map((item) => `${item.quantity} ${translate(item.name)}`).join(", ")}`} initialDate={from} initialTill={till} initialGuests={guests} buttonLabel="פנייה לבדיקת ההרכב" buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-dialog__whatsapp" />
              : recommendationNeedsEnquiry && phoneHref ? <a className="button primary" href={phoneHref}>חיוג לבדיקת ההרכב</a>
              : directQuickBooking && !showUnitChoices ? <Link className="button primary" href={bookingHref}>הזמנה מהירה</Link>
              : state === "available-price" && !bookingEnabled && phoneHref ? <a className="button primary" href={phoneHref}>הזמנה בטלפון</a>
              : showUnitChoices && availableUnitCount > 0 ? <span className="vacation-booking-dialog__unit-guidance">{unitCopy.choose}</span>
              : unavailable || !hasDates ? <button className="button primary" type="button" onClick={openCalendar}>{hasDates ? "שינוי תאריכים" : "בחירת תאריכים"}</button>
                : ownerWhatsapp ? <WhatsAppLeadButton world="vacation" placeId={property.slug} placeName={property.name} businessPhone={ownerWhatsapp} serviceName={bookingEnabled ? "בקשת זמינות" : "בקשת הזמנה"} initialDate={from} initialTill={till} initialGuests={guests} buttonLabel={bookingEnabled ? "בדיקת זמינות" : "פנייה להזמנה"} buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-dialog__whatsapp" />
                  : phoneHref ? <a className="button primary" href={phoneHref}>חיוג למקום</a> : null}
            {showDirectContact && state === "check-error" && onRetryAvailability ? <button className="vacation-booking-dialog__change-date" type="button" onClick={onRetryAvailability}>בדיקה חוזרת</button> : null}
            {hasDates && !unavailable && !showDirectContact ? <button className="vacation-booking-dialog__change-date" type="button" onClick={openCalendar}>שינוי תאריכים</button> : null}
          </div>
        </footer>
      </section>
    </div> : null}
  </section>;
}
