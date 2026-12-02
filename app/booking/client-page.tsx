"use client";
import { useContactVisibility } from "../components/world-availability-provider";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CalendarIcon } from "../site-header";
import { saveBooking } from "../lib/account";
import { SpaAppointmentPicker } from "../components/spa-appointment-picker";
import { useSiteLanguage } from "../i18n/locale-provider";
import { localizedPath } from "../i18n/locale-routing";
import { AccountFormPrompt, useAccountAccess } from "../components/account-access";
import { BookingSchedulePicker, DEFAULT_STAY_ARRIVAL_PREFERENCE, stayArrivalPreferenceLabel } from "../components/booking-schedule-picker";
import { ViewedItemTracker } from "../components/viewed-item-tracker";
import { useLegacyAvailability } from "../components/use-legacy-availability";
import { useViiStayQuote } from "../components/use-vii-stay-quote";
import { vacationPartyForGuestCount } from "../lib/vacation-party";
import type { Property } from "../data/site-data";
import { legacyAvailabilitySourceFor } from "../lib/legacy-availability-sources";
import { trackBookingReceipt, trackBusinessEvent } from "../lib/analytics";
import { DirectPhoneLink } from "../components/direct-phone-link";
import { supplierPhoneLink } from "../lib/supplier-contact";
import { bookingReturnHref } from "../lib/booking-return-href";
import { CurrencyText } from "../components/currency-text";
import { BookingDateFields } from "../components/booking-date-fields";
import { bookingStayDates, bookingStayHistoryUrl } from "../lib/booking-stay-history.ts";

const bookingFieldMessages = {
  name: "יש להזין שם מלא.",
  phone: "יש להזין מספר טלפון תקין.",
  email: "יש להזין כתובת דואר אלקטרוני תקינה.",
  privacy: "יש לאשר את התנאים כדי להמשיך.",
} as const;
type BookingField = keyof typeof bookingFieldMessages;

function isBookingField(name: string): name is BookingField {
  return Object.hasOwn(bookingFieldMessages, name);
}

type Props = {
  world: string;
  placeId: string;
  placeName: string;
  offerId: string;
  offerName: string;
  offerAudience?: string;
  offerDuration?: string;
  offerIncludes?: string[];
  price: string;
  action: string;
  initialFrom?: string;
  initialTill?: string;
  initialGuests?: string;
  initialRooms?: string;
  initialChildren?: string;
  initialInfants?: string;
  onlineReady?: boolean;
  phone?: string;
  illustrative?: boolean;
  demoProperty?: boolean;
  placeImage?: string;
  includedGuests?: number;
  vacationPrice?: {
    nightlyPrice: number;
    nights: number;
    totalPrice: number;
    guests: number;
    wholeProperty: boolean;
    taxesIncluded: boolean;
  };
  supplierRoomID?: number;
  supplierRoomVerified?: boolean;
  vacationProperty?: Property;
  cancellationTerms?: string;
};

const priceCopy = {
  he: { total: "סה״כ לכל השהייה", night: "ללילה", nights: "לילות", oneNight: "לילה אחד", whole: "כל הווילה", guests: "אורחים", taxIncluded: "כולל מע״מ וכל מס חובה", taxPending: "מסים ותוספות יוצגו לפני האישור" },
  en: { total: "Total for the entire stay", night: "per night", nights: "nights", oneNight: "one night", whole: "entire villa", guests: "guests", taxIncluded: "VAT and all mandatory taxes included", taxPending: "Taxes and fees will be shown before confirmation" },
  ru: { total: "Итого за всё проживание", night: "за ночь", nights: "ночей", oneNight: "одна ночь", whole: "вся вилла", guests: "гостей", taxIncluded: "НДС и все обязательные налоги включены", taxPending: "Налоги и сборы будут показаны до подтверждения" },
  fr: { total: "Total pour l’ensemble du séjour", night: "par nuit", nights: "nuits", oneNight: "une nuit", whole: "villa entière", guests: "voyageurs", taxIncluded: "TVA et toutes les taxes obligatoires incluses", taxPending: "Les taxes et frais seront affichés avant confirmation" },
} as const;

const subscribeToCheckoutReadiness = () => () => undefined;
const checkoutIsInteractive = () => true;
const checkoutIsServerRendered = () => false;

function countStayNights(from: string, till: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${till}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 86_400_000);
}

export default function BookingPageClient(props: Props) {
  const { language, translate } = useSiteLanguage();
  const { phone: showSupplierPhone } = useContactVisibility(props.world, props.placeId);
  const { account } = useAccountAccess();
  const interactive = useSyncExternalStore(subscribeToCheckoutReadiness, checkoutIsInteractive, checkoutIsServerRendered);
  const formRef = useRef<HTMLFormElement>(null);
  const paymentTriggerRef = useRef<HTMLButtonElement>(null);
  const paymentDialogRef = useRef<HTMLElement>(null);
  const paymentTitleId = useId();
  const fieldErrorId = useId();
  const scheduleHintId = useId();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [state, setState] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [reference, setReference] = useState("");
  const [supplierBookingStatus, setSupplierBookingStatus] = useState<"confirmed" | "pending_approval" | null>(null);
  const [bookingError, setBookingError] = useState("");
  const [unknownReference, setUnknownReference] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const [spaAppointmentReady, setSpaAppointmentReady] = useState(false);
  const [arrival, setArrival] = useState(() => props.world === "vacation" ? bookingStayDates(props.initialFrom).arrival : props.initialFrom || "");
  const [departure, setDeparture] = useState(() => props.world === "vacation" ? bookingStayDates(props.initialFrom, props.initialTill).departure : props.initialTill || "");
  const [preferredTime, setPreferredTime] = useState(props.world === "vacation" && props.action !== "manage" ? DEFAULT_STAY_ARRIVAL_PREFERENCE : "");
  const [scheduleError, setScheduleError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<BookingField, string>>>({});
  const [guests, setGuests] = useState(() => props.world === "spa" ? props.offerAudience === "יחיד" ? "1" : props.offerAudience === "קבוצה" ? "3" : props.offerAudience === "זוג" ? "2" : props.initialGuests || "2" : props.initialGuests || "2");
  const [spaComposition, setSpaComposition] = useState("");
  const [spaTime, setSpaTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"pay_now" | "pay_at_venue" | "">("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [successExplanationOpen, setSuccessExplanationOpen] = useState(false);
  const demoReference = props.demoProperty ? "PALUMBO-DEMO" : "DEMO";
  const isManage = props.action === "manage";
  const vacationProperty = props.world === "vacation" ? props.vacationProperty || null : null;
  const liveSourceEnabled = Boolean(vacationProperty && legacyAvailabilitySourceFor(vacationProperty.slug));
  const supplierSiteID = /^vacation-(\d+)$/.exec(props.placeId)?.[1];
  const supplierRooms = useMemo(() => vacationPartyForGuestCount(Math.max(1, Number(guests) || 2), Number(props.initialChildren) || 0, Number(props.initialInfants) || 0, Number(props.initialRooms) || 1), [guests, props.initialChildren, props.initialInfants, props.initialRooms]);
  const supplierQuote = useViiStayQuote(supplierSiteID ? Number(supplierSiteID) : null, arrival, departure, Math.max(1, Number(guests) || 2), supplierRooms, props.supplierRoomID);
  const liveAvailability = useLegacyAvailability(vacationProperty, props.world === "vacation" && props.initialFrom && props.initialTill
    ? { from: props.initialFrom, till: props.initialTill, guests: Math.max(1, Number(props.initialGuests) || 2) }
    : null);
  const selectedUnitIndex = props.offerId.startsWith("unit-") ? Math.max(0, Number(props.offerId.slice(5)) - 1) : null;
  const liveUnitQuote = selectedUnitIndex === null ? undefined : liveAvailability.quote?.units?.find((unit) => unit.index === selectedUnitIndex);
  const liveNightlyPrice = liveUnitQuote?.nightlyPrice || liveAvailability.quote?.nightlyPrice || 0;
  const liveBookingReady = liveAvailability.quote?.availability === "available" && liveNightlyPrice > 0 && (selectedUnitIndex === null || liveUnitQuote?.availability === "available");
  const supplierBookingReady = Boolean(supplierSiteID && supplierQuote.status === "ready" && supplierQuote.roomIDs.length === 1 && supplierQuote.quote?.availability === "available"
    && supplierQuote.quote.nightlyPrice && supplierQuote.onlineBooking && props.supplierRoomVerified && props.supplierRoomID && supplierQuote.roomIDs.includes(props.supplierRoomID));
  const supplierPhoneOnly = Boolean(supplierSiteID && supplierQuote.status === "ready" && supplierQuote.quote?.availability === "available" && supplierQuote.quote.nightlyPrice && !supplierQuote.onlineBooking);
  const editableSupplierStay = Boolean(supplierSiteID && props.supplierRoomVerified && props.supplierRoomID && !isManage);
  const supplierDatesComplete = countStayNights(arrival, departure) > 0;
  const supplierCheckUnavailable = supplierQuote.status === "error" || (supplierQuote.status === "ready" && !supplierQuote.quote);
  const onlineReady = props.world !== "vacation" || (supplierSiteID ? supplierBookingReady : liveSourceEnabled ? liveBookingReady : Boolean(props.onlineReady));
  const stepOneDisabled = !interactive || (editableSupplierStay && !onlineReady);
  const usesSpaPayment = props.world === "spa" && !isManage;
  const arrivalPreference = props.world === "vacation" ? stayArrivalPreferenceLabel(preferredTime) : undefined;
  const bookedDates = arrival || departure
    ? <dl className="booking-dates"><BookingDateFields arrival={arrival} departure={departure} time={props.world === "spa" ? spaTime : preferredTime} timeLabel={arrivalPreference ? translate(arrivalPreference) : undefined} language={language} stay={props.world === "vacation"} /></dl>
    : null;
  const localizedOfferIncludes = props.offerIncludes?.map((item) => translate(item));
  const paymentMethodLabel = paymentMethod === "pay_now" ? "תשלום בכרטיס עכשיו" : "תשלום במקום, כרטיס לביטחון";
  const bookingSubject = props.world === "activities"
    ? { details: "פרטי הפעילות", purpose: "activity" as const, participants: "משתתפים" }
    : props.world === "events"
      ? { details: "פרטי האירוע", purpose: "event" as const, participants: "משתתפים" }
      : props.world === "providers"
        ? { details: "פרטי השירות", purpose: "service" as const, participants: "משתתפים" }
        : props.world === "spa"
          ? { details: "פרטי הטיפול", purpose: "service" as const, participants: "משתתפים" }
          : { details: "פרטי השהייה", purpose: "stay" as const, participants: "אורחים" };
  const currentNights = countStayNights(arrival, departure) || props.vacationPrice?.nights || 0;
  const pricing = supplierSiteID
    ? supplierBookingReady && currentNights > 0 ? {
      nightlyPrice: supplierQuote.quote!.nightlyPrice!, nights: currentNights,
      totalPrice: supplierQuote.quote!.totalPrice!,
      guests: Math.max(1, Number(guests) || 2), wholeProperty: false, taxesIncluded: false,
    } : undefined
    : liveSourceEnabled
    ? liveBookingReady && currentNights > 0 ? {
      nightlyPrice: liveNightlyPrice,
      nights: currentNights,
      totalPrice: liveNightlyPrice * currentNights,
      guests: Math.max(1, Number(props.initialGuests) || 2),
      wholeProperty: vacationProperty?.scenario === "single" && selectedUnitIndex === null,
      taxesIncluded: vacationProperty?.demoOperations?.taxesIncluded === true,
    } : undefined
    : props.vacationPrice;
  const currentTotal = pricing ? pricing.totalPrice : 0;
  const labels = priceCopy[language];
  const returnCopy = {
    he: { business: "חזרה לפרטי המקום", site: "חזרה לדף הבית", label: "חזרה לפרטי המקום" },
    en: { business: "Back to", site: "Back to site", label: "Leave booking" },
    ru: { business: "Вернуться к", site: "Вернуться на сайт", label: "Выйти из бронирования" },
    fr: { business: "Retour à", site: "Retour au site", label: "Quitter la réservation" },
  }[language];
  const businessReturnPath = bookingReturnHref({
    world: props.world, placeId: props.placeId, from: arrival, till: departure, guests,
    rooms: props.initialRooms, children: props.initialChildren, infants: props.initialInfants,
    price: pricing?.nightlyPrice, illustrative: props.illustrative,
  });
  const businessReturnUrl = localizedPath(businessReturnPath, language);
  const viewedOfferParams = new URLSearchParams({ world: props.world, place: props.placeId });
  if (props.offerId) viewedOfferParams.set("package", props.offerId);
  if (props.initialFrom) viewedOfferParams.set("from", props.initialFrom);
  if (props.initialTill) viewedOfferParams.set("till", props.initialTill);
  if (props.initialGuests) viewedOfferParams.set("guests", String(props.initialGuests));
  if (props.initialRooms) viewedOfferParams.set("rooms", props.initialRooms);
  if (props.initialChildren) viewedOfferParams.set("children", props.initialChildren);
  if (props.initialInfants) viewedOfferParams.set("infants", props.initialInfants);
  const viewedOfferHref = `/booking?${viewedOfferParams.toString()}`;
  const viewedOfferTracker = props.world === "spa" && props.offerId
    ? <ViewedItemTracker id={`${props.placeId}:${props.offerId}`} world="spa" name={`${props.offerName}, ${props.placeName}`} location={props.placeName} image={props.placeImage} href={viewedOfferHref} meta={props.price} />
    : null;
  const translatedPlaceName = translate(props.placeName);
  const bookingReturnNavigation = <nav className="booking-return-nav" aria-label={props.demoProperty ? returnCopy.site : returnCopy.label} data-keep-same-tab="true">
    {!props.demoProperty ? <Link className="booking-return-nav__business" href={businessReturnUrl}>
      <span aria-hidden="true">‹</span>
      <strong>{returnCopy.business}<small>{translatedPlaceName}</small></strong>
    </Link> : null}
    <Link className="booking-return-nav__site" href={localizedPath("/", language)}>{returnCopy.site}</Link>
  </nav>;
  const vacationPriceSummary = pricing ? <div className="booking-price-breakdown" aria-label={labels.total}>
    <span>{labels.total}</span>
    <strong><bdi dir="ltr">₪&nbsp;{currentTotal.toLocaleString(language === "he" ? "he-IL" : language)}</bdi></strong>
    <small><bdi dir="ltr">₪&nbsp;{pricing.nightlyPrice.toLocaleString(language === "he" ? "he-IL" : language, { maximumFractionDigits: 2 })}</bdi> {supplierSiteID && currentNights > 1 ? ({ he: "בממוצע ללילה", en: "average per night", ru: "в среднем за ночь", fr: "en moyenne par nuit" })[language] : labels.night} · {currentNights === 1 ? labels.oneNight : `${currentNights} ${labels.nights}`}</small>
    <small><CurrencyText text={pricing.wholeProperty ? `${labels.whole} · ` : props.offerName ? `${translate(props.offerName)} · ` : ""} />{guests} {labels.guests}</small>
    {props.includedGuests && props.includedGuests > 0 ? <small>{language === "he" ? `המחיר כולל עד ${props.includedGuests} אורחים` : `${props.includedGuests} guests included in the price`}</small> : null}
    <em>{pricing.taxesIncluded ? labels.taxIncluded : labels.taxPending}</em>
  </div> : null;

  useEffect(() => {
    if (!account || props.demoProperty) return;
    const timer = window.setTimeout(() => {
      setName(account.name);
      setPhone(account.phone || "");
      setEmail(account.email);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [account, props.demoProperty]);

  useEffect(() => {
    if (props.world !== "vacation" || isManage) return;
    const pathname = window.location.pathname;
    function restoreStay() {
      if (window.location.pathname !== pathname) return;
      const query = new URLSearchParams(window.location.search);
      const restored = bookingStayDates(query.get("from") || "", query.get("till") || "");
      setArrival(restored.arrival);
      setDeparture(restored.departure);
      setScheduleError("");
      setStep(1);
    }
    window.addEventListener("popstate", restoreStay);
    return () => window.removeEventListener("popstate", restoreStay);
  }, [props.world, isManage]);

  function changeDeparture(value: string) {
    setDeparture(value);
    setScheduleError("");
    if (props.world !== "vacation" || isManage || !value) return;
    const url = bookingStayHistoryUrl(window.location.href, arrival, value, Boolean(supplierSiteID));
    if (url) window.history.pushState(window.history.state, "", url);
  }

  function bookingFieldError(control: HTMLInputElement) {
    if (!isBookingField(control.name)) return "";
    if (control.name === "name" && supplierSiteID && control.value.trim().split(/\s+/).length < 2) {
      return translate("יש להזין שם פרטי ושם משפחה כדי להעביר את ההזמנה למקום.");
    }
    return control.validity.valid ? "" : translate(bookingFieldMessages[control.name]);
  }

  function fieldErrorAttributes(name: BookingField) {
    return fieldErrors[name] ? { "aria-invalid": true, "aria-describedby": `${fieldErrorId}-${name}` } : {};
  }

  function fieldErrorMessage(name: BookingField) {
    return fieldErrors[name] ? <span id={`${fieldErrorId}-${name}`} className="booking-form__field-error">{fieldErrors[name]}</span> : null;
  }

  const closePayment = useCallback(() => {
    if (state === "submitting") return;
    setPaymentOpen(false);
    requestAnimationFrame(() => paymentTriggerRef.current?.focus());
  }, [state]);

  useEffect(() => {
    if (!paymentOpen && !successExplanationOpen) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (paymentOpen) closePayment();
        else setSuccessExplanationOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(paymentDialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]") || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => paymentDialogRef.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closePayment, paymentOpen, successExplanationOpen]);
  function validateStep(currentStep: 1 | 2) {
    if (editableSupplierStay && !onlineReady) return false;
    const section = formRef.current?.querySelector<HTMLElement>(`[data-booking-step="${currentStep}"]`);
    if (currentStep === 2) {
      const errors: Partial<Record<BookingField, string>> = {};
      let firstInvalid: HTMLInputElement | undefined;
      for (const control of section?.querySelectorAll<HTMLInputElement>("input") || []) {
        const message = bookingFieldError(control);
        if (!message || !isBookingField(control.name)) continue;
        errors[control.name] = message;
        firstInvalid ??= control;
      }
      setFieldErrors(errors);
      if (firstInvalid) {
        requestAnimationFrame(() => firstInvalid.focus());
        return false;
      }
    }
    const controls = Array.from(section?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select") || []);
    const invalid = controls.find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      invalid.focus();
      return false;
    }
    if (currentStep === 1 && props.world === "spa" && !spaAppointmentReady) return false;
    if (currentStep === 1 && props.world !== "spa" && (!arrival || (props.world === "vacation" && !departure))) {
      setScheduleError(props.world === "vacation" ? "בחרו תאריך הגעה ועזיבה." : "בחרו תאריך.");
      return false;
    }
    if (currentStep === 1) setScheduleError("");
    return true;
  }

  function nextStep(currentStep: 1 | 2) {
    if (!validateStep(currentStep)) return;
    setStep(currentStep === 1 ? 2 : 3);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openPayment() {
    if (!paymentMethod) {
      formRef.current?.querySelector<HTMLInputElement>('input[name="paymentMethod"]')?.focus();
      return;
    }
    setPaymentOpen(true);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editableSupplierStay && !onlineReady) return;
    if (props.illustrative) { setReference(demoReference); setState("success"); return; }
    if (step !== 3 || state === "submitting" || state === "success") return;
    const values = new FormData(event.currentTarget);
    const nameParts = String(values.get("name") || "").trim().split(/\s+/);
    if (supplierSiteID && nameParts.length < 2) {
      setBookingError("יש להזין שם פרטי ושם משפחה כדי להעביר את ההזמנה למקום.");
      setState("error");
      return;
    }
    setBookingError("");
    setState("submitting");
    const roomID = supplierQuote.roomIDs[0];
    const storageKey = supplierSiteID ? `vii-booking:${supplierSiteID}:${roomID}:${arrival}:${departure}:${guests}:${JSON.stringify(supplierRooms)}` : "";
    const storedId = storageKey ? window.sessionStorage.getItem(storageKey) : null;
    const id = supplierSiteID ? storedId || crypto.randomUUID() : submissionId || crypto.randomUUID();
    if (!supplierSiteID && !submissionId) setSubmissionId(id);
    if (storageKey && !storedId) window.sessionStorage.setItem(storageKey, id);
    const details = [
      `מקום או ספק: ${props.placeName}`,
      `שירות או חבילה: ${props.offerName}`,
      values.get("date") ? `תאריך: ${values.get("date")}` : "",
      values.get("till") ? `תאריך עזיבה: ${values.get("till")}` : "",
      values.get("time") ? `שעה: ${arrivalPreference || values.get("time")}` : "",
      values.get("guests") ? `כמות משתתפים: ${values.get("guests")}` : "",
      values.get("spaCompositionLabel") ? `הרכב המטופלים: ${values.get("spaCompositionLabel")}` : "",
      usesSpaPayment ? `אופן התשלום שנבחר: ${paymentMethodLabel}` : "",
      props.offerDuration ? `משך הטיפול: ${props.offerDuration}` : "",
      props.offerIncludes?.length ? `מה כלול: ${props.offerIncludes.join(", ")}` : "",
      values.get("notes") ? `הערות: ${values.get("notes")}` : "",
    ].filter(Boolean).join("\n");

    try {
      if (supplierSiteID && !isManage) {
        const guestNotes = String(values.get("notes") || "");
        const nonDefaultArrival = arrivalPreference && preferredTime !== DEFAULT_STAY_ARRIVAL_PREFERENCE ? `שעת הגעה משוערת: ${arrivalPreference}` : "";
        const response = await fetch("/api/vii/booking", {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({
            partnerRef: `VII-${id}`, siteID: Number(supplierSiteID), roomID,
            from: arrival, till: departure, guests: Number(guests), expectedTotal: currentTotal,
            party: supplierRooms[0],
            guest: { firstName: nameParts[0], lastName: nameParts.slice(1).join(" "), phone: String(values.get("phone") || ""), email: String(values.get("email") || ""), remarks: [nonDefaultArrival, guestNotes].filter(Boolean).join("\n") },
            privacyAccepted: values.get("privacy") === "on", honey: values.get("company_site"),
          }),
        });
        const result = await response.json() as { success?: boolean; reference?: string; status?: "confirmed" | "pending_approval"; error?: string };
        if (!response.ok || !result.success || !result.reference || !result.status) {
          if (result.error === "booking_status_unknown") throw new Error("booking_status_unknown");
          if (result.error === "price_changed") throw new Error("price_changed");
          if (result.error === "not_available") throw new Error("not_available");
          if (["not_sellable", "online_booking_disabled", "booking_not_supported", "in_progress", "ref_used"].includes(result.error || "")) throw new Error(result.error);
          throw new Error("supplier_unavailable");
        }
        saveBooking({ id, reference: result.reference, world: props.world, placeName: props.placeName, offerName: props.offerName,
          date: `${arrival} עד ${departure}`, guests, status: result.status === "confirmed" ? "confirmed" : "pending", createdAt: new Date().toISOString() });
        setReference(result.reference);
        setSupplierBookingStatus(result.status);
        setState("success");
        trackBookingReceipt({ reference: result.reference, status: result.status, placeId: props.placeId,
          placeName: props.placeName, world: props.world, value: currentTotal, currency: "ILS" });
        trackBusinessEvent("booking_request", { placeId: props.placeId, placeName: props.placeName, world: props.world });
        return;
      }
      const response = await fetch("/api/leads/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: id,
          purpose: isManage ? "booking-management" : "booking",
          world: props.world,
          placeId: props.placeId,
          placeName: props.placeName,
          requestedDate: String(values.get("date") || ""),
          requestedTill: String(values.get("till") || ""),
          guests: String(values.get("guests") || ""),
          name: values.get("name"),
          phone: values.get("phone"),
          email: values.get("email"),
          organization: props.placeName,
          package: supplierSiteID ? `room-${supplierQuote.roomIDs[0] || props.supplierRoomID || ""}` : props.offerId || undefined,
          expectedTotal: currentTotal || undefined,
          message: details,
          honey: values.get("company_site"),
          privacyAccepted: values.get("privacy") === "on",
          sourcePage: window.location.href,
        }),
      });
      const result = await response.json() as { success?: boolean; reference?: string };
      if (!response.ok || !result.success) throw new Error("booking failed");
      if (!isManage) saveBooking({ id, reference: result.reference, world: props.world, placeName: props.placeName, offerName: props.offerName, date: [values.get("date"), values.get("till")].filter(Boolean).join(" עד "), guests: String(values.get("guests") || ""), status: "pending", createdAt: new Date().toISOString() });
      setReference(result.reference || "");
      setPaymentOpen(false);
      setState("success");
      if (!isManage && result.reference) trackBookingReceipt({ reference: result.reference, status: "lead_accepted",
        placeId: props.placeId, placeName: props.placeName, world: props.world, value: currentTotal, currency: "ILS" });
      if (!isManage) trackBusinessEvent("booking_request", { placeId: props.placeId, placeName: props.placeName, world: props.world });
      if (usesSpaPayment) setSuccessExplanationOpen(true);
    } catch (error) {
      if (supplierSiteID && error instanceof Error && error.message === "booking_status_unknown") setUnknownReference(`VII-${id}`);
      if (supplierSiteID) setBookingError(error instanceof Error && error.message === "booking_status_unknown"
        ? "status_unknown"
        : error instanceof Error && error.message === "price_changed" ? "המחיר השתנה אצל המקום. חזרו לבחירת התאריכים כדי לראות מחיר מעודכן."
        : error instanceof Error && error.message === "not_available" ? "היחידה כבר אינה זמינה בתאריכים האלה. בחרו תאריך אחר."
        : error instanceof Error && error.message === "not_sellable" ? "תנאי המקום אינם מאפשרים את ההרכב או התאריכים האלה. חזרו לעמוד המקום ושנו את הבחירה."
        : error instanceof Error && ["online_booking_disabled", "booking_not_supported"].includes(error.message) ? "המקום אינו מאפשר להשלים את ההזמנה באתר כרגע. אפשר לפנות אליו ישירות."
        : error instanceof Error && error.message === "in_progress" ? "בקשת ההזמנה הזו עדיין נבדקת אצל המקום. אל תשלחו אותה שוב; בדקו את הסטטוס בעוד רגע."
        : error instanceof Error && error.message === "ref_used" ? "מספר הפנייה כבר שויך להזמנה אחרת. הפרטים נשמרו בטופס ולא נשלחה הזמנה נוספת."
        : "ההזמנה לא אושרה מול המקום. הפרטים נשארו בטופס; אפשר לנסות שוב עם אותו מספר פנייה.");
      setState("error");
    }
  }

  if (!editableSupplierStay && ((supplierSiteID && supplierQuote.status === "loading") || (liveSourceEnabled && liveAvailability.status === "loading"))) return <main id="main-content" className="booking-page shell">
    {viewedOfferTracker}
    {bookingReturnNavigation}
    <section className="booking-unavailable booking-unavailable--checking" aria-live="polite" aria-labelledby="booking-check-title">
      <span className="eyebrow">בדיקה מול יומן המקום</span>
      <h1 id="booking-check-title">בודקים זמינות ומחיר עדכניים</h1>
      <p>בודקים שהמקום פנוי ושהמחיר מתאים לתאריכים שבחרתם.</p>
      <span className="booking-unavailable__loading" aria-hidden="true"></span>
      <span data-keep-same-tab="true"><Link className="button secondary" href={businessReturnUrl}>{returnCopy.business}</Link></span>
    </section>
  </main>;

  if (!onlineReady && !editableSupplierStay) return <main id="main-content" className="booking-page shell">
    {viewedOfferTracker}
    {bookingReturnNavigation}
    <section className="booking-unavailable" aria-labelledby="booking-phone-title">
      <span className="eyebrow">הזמנה בטלפון</span>
      <h1 id="booking-phone-title">{supplierPhoneOnly ? "התאריכים פנויים, ההזמנה בטלפון" : supplierSiteID || liveSourceEnabled ? "התאריכים או היחידה כבר אינם זמינים להזמנה מהירה" : "חסר תאריך או מחיר להזמנה מקוונת"}</h1>
      <p>{supplierPhoneOnly ? <CurrencyText text={`המחיר שנבדק כעת הוא ₪ ${supplierQuote.quote!.nightlyPrice!.toLocaleString("he-IL")} ללילה. המקום אינו מקבל הזמנות אונליין; התקשרו כדי להשלים את ההזמנה.`} /> : supplierSiteID || liveSourceEnabled ? "לא ניתן להמשיך עם ההצעה הזו. אפשר לחזור למקום, לבחור תאריך אחר או לפנות אליו ישירות." : "לתיאום ההזמנה ולאישור המחיר והזמינות, פנו ישירות למקום."}</p>
      {showSupplierPhone && supplierPhoneLink(props.phone) ? <DirectPhoneLink phone={props.phone} placeName={props.placeName} className="phone-reveal phone-reveal--visible" tracking={{ placeId: props.placeId, placeName: props.placeName, world: props.world, placement: "booking_phone_fallback" }} /> : <p role="status">{translate("מספר טלפון אינו זמין כרגע")}</p>}
      <span data-keep-same-tab="true"><Link className="button secondary" href={businessReturnUrl}>{returnCopy.business}</Link></span>
    </section>
  </main>;

  if (state === "success") return <>
    <main id="main-content" className="booking-page shell">
      {viewedOfferTracker}
      {bookingReturnNavigation}
      <section className="booking-success" role="status" aria-live="polite">
        <span className="booking-success__mark" aria-hidden="true">✓</span>
        <small>{props.illustrative ? "המחשת הזמנה בלבד" : isManage ? "בקשת שינוי" : supplierBookingStatus === "confirmed" ? "ההזמנה אושרה על ידי המקום" : "הזמנה שממתינה לאישור"}</small>
        <h1>{props.illustrative ? "המחשת ההזמנה הושלמה" : isManage ? "בקשת השינוי התקבלה" : supplierBookingStatus === "confirmed" ? "ההזמנה אושרה" : "בקשת ההזמנה הושלמה"}</h1>
        <p>{props.illustrative ? "זו המחשת תצוגה בלבד. לא נשלחה הזמנה, לא נשמרו פרטים ולא בוצע חיוב." : isManage ? "הבקשה נשמרה ונציג יבדוק אותה." : usesSpaPayment ? paymentMethod === "pay_now" ? "פרטי ההזמנה נשמרו. לא בוצע חיוב בכרטיס." : "פרטי ההזמנה נשמרו. לא בוצע חיוב ולא נשמר כרטיס לביטחון." : supplierBookingStatus === "confirmed" ? "המקום אישר את ההזמנה. לא בוצע חיוב דרך V." : supplierSiteID ? "המקום קיבל את הבקשה והיא ממתינה לאישורו. לא בוצע חיוב דרך V." : "פרטי הבקשה נשמרו. אישור המועד והמחיר יינתן בנפרד. לא בוצע חיוב."}</p>
        <div className="booking-success__summary">
          <strong>{props.placeName}</strong>
          {bookedDates}
          <span>{props.world === "spa" ? guests + " משתתפים" + (spaComposition ? ", " + spaComposition : "") : guests + " אורחים"}</span>
          {usesSpaPayment ? <span>{paymentMethodLabel}</span> : null}
          <b>{supplierSiteID && currentTotal ? <CurrencyText text={`₪ ${currentTotal.toLocaleString("he-IL")} `} /> : <CurrencyText text={props.price} />}</b>
          {reference ? <code dir="ltr">{reference}</code> : null}
        </div>
        <div className="booking-success__actions"><button className="button secondary" type="button" onClick={() => window.print()}>הדפסת הסיכום</button>{!props.demoProperty ? <Link className="button primary" href="/account">לצפייה בהזמנות שלי</Link> : null}<Link className="button subtle" href="/">חזרה לדף הבית</Link></div>
      </section>
      {props.demoProperty ? <section className="booking-notification-preview" aria-labelledby="booking-notification-preview-title">
        <header>
          <span className="eyebrow">תצוגה מקדימה בלבד</span>
          <h2 id="booking-notification-preview-title">מה הלקוח ובעל המקום היו מקבלים</h2>
          <p>המחשה בלבד. ההודעות הבאות לא נשלחו.</p>
        </header>
        <div className="booking-notification-preview__grid">
          <article><small>לקוח, מייל</small><strong>{email || "כתובת מלאה טרם נמסרה"}</strong><p>התקבלה בקשת הזמנה לוילה פלומבו. התאריכים, האורחים והמחיר נשמרו בהמחשה, ללא חיוב.</p><em>לא נשלח</em></article>
          <article><small>לקוח, מסרון</small><strong dir="ltr">{phone || "מספר טרם נמסר"}</strong><p>בקשת ההזמנה התקבלה. מספר ההמחשה הוא PALUMBO-DEMO.</p><em>לא נשלח</em></article>
          <article><small>לקוח, וואטסאפ</small><strong dir="ltr">{phone || "מספר טרם נמסר"}</strong><p>סיכום קצר עם שם המקום, התאריכים, המחיר וקישור לצפייה בהזמנה.</p><em>לא נשלח</em></article>
          <article><small>בעל המקום, מייל</small><strong dir="ltr">owner@example.invalid</strong><p>התקבלה הזמנה חדשה עם פרטי הלקוח, התאריכים, ההרכב והמחיר שנבחר.</p><em>לא נשלח</em></article>
          <article><small>בעל המקום, מסרון</small><strong>מספר בעל המקום טרם נמסר</strong><p>התראה קצרה על הזמנה חדשה וקישור למערכת הניהול.</p><em>לא נשלח</em></article>
          <article><small>בעל המקום, וואטסאפ</small><strong>מספר בעל המקום טרם נמסר</strong><p>כרטיס הזמנה מסודר עם אפשרות לצפות, לאשר או ליצור קשר עם הלקוח.</p><em>לא נשלח</em></article>
        </div>
      </section> : null}
    </main>
    {successExplanationOpen ? <div className="booking-payment-layer" onMouseDown={(event) => event.target === event.currentTarget && setSuccessExplanationOpen(false)}>
      <section ref={paymentDialogRef} className="booking-payment-dialog booking-payment-dialog--success" role="dialog" aria-modal="true" aria-labelledby={paymentTitleId}>
        <span className="booking-payment-dialog__mark" aria-hidden="true">✓</span>
        <small>סיכום הזמנה</small>
        <h2 id={paymentTitleId}>הבקשה נשמרה בהצלחה</h2>
        <p>{paymentMethod === "pay_now" ? "בחרתם לשלם בכרטיס עכשיו. בשלב ההמחשה לא בוצע חיוב, ופרטי כרטיס לא נאספו." : "בחרתם לשלם במקום ולהעמיד כרטיס לביטחון. בשלב ההמחשה לא נשמר כרטיס ולא בוצע חיוב."}</p>
        <div className="booking-payment-dialog__summary"><span>{props.placeName}</span><strong><CurrencyText text={props.price} /></strong><small>{paymentMethodLabel}</small></div>
        <button className="button primary wide" type="button" onClick={() => setSuccessExplanationOpen(false)}>הבנתי, לסיכום ההזמנה</button>
      </section>
    </div> : null}
  </>;
  return <main id="main-content" className="booking-page shell">
    {viewedOfferTracker}
    {bookingReturnNavigation}
    <div className="booking-page__intro">
      <span className="eyebrow">{isManage ? "ניהול הזמנה" : usesSpaPayment ? "הזמנת ספא אונליין" : "הזמנה אונליין"}</span>
      <h1>{isManage ? "עדכון או ביטול הזמנה" : props.placeName}</h1>
      <p>{props.illustrative ? "זו המחשה בלבד. לא נשלחת הזמנה ולא מתבצע חיוב." : isManage ? "מוסרים את מספר ההזמנה ואת הבקשה המבוקשת." : usesSpaPayment ? "בוחרים מועד, ממלאים פרטים ובוחרים איך לשלם לפני סיכום ההזמנה." : supplierSiteID ? "שלושה שלבים קצרים לשליחת בקשת הזמנה לצוות V. אישור סופי יינתן רק לאחר בדיקת המקום." : "שלושה שלבים קצרים. הבקשה נשלחת לאישור המקום ורק לאחר מכן הופכת להזמנה מאושרת."}</p>
    </div>

    <nav className="booking-steps" aria-label="שלבי ההזמנה">
      {[1, 2, 3].map((number) => <button key={number} type="button" className={step === number ? "active" : step > number ? "complete" : ""} aria-current={step === number ? "step" : undefined} onClick={() => number < step && setStep(number as 1 | 2 | 3)}><b>{number}</b><span>{number === 1 ? bookingSubject.details : number === 2 ? "פרטי המזמין" : usesSpaPayment ? "תשלום וסיכום" : "סיכום ושליחה"}</span></button>)}
    </nav>

    <div className="booking-flow booking-flow--steps">
      <aside className="booking-summary">
        <CalendarIcon />
        <small>מה מזמינים</small>
        <h2><CurrencyText text={props.offerName} /></h2>
        <strong>{props.placeName}</strong>
        {vacationPriceSummary || (editableSupplierStay && !onlineReady ? null : <p><CurrencyText text={props.price} /></p>)}
        {props.world === "spa" ? <dl className="booking-summary__package">
          {props.offerAudience ? <div><dt>מתאים ל</dt><dd>{props.offerAudience}</dd></div> : null}
          {props.offerDuration ? <div><dt>משך הטיפול</dt><dd>{props.offerDuration}</dd></div> : null}
          {localizedOfferIncludes?.length ? <div><dt>מה כלול</dt><dd>{localizedOfferIncludes.join(" · ")}</dd></div> : null}
        </dl> : null}
        {!props.demoProperty ? <ul>{usesSpaPayment ? <><li>בוחרים תשלום עכשיו או במקום</li><li>הכרטיס מוזן רק בחלון סליקה מאובטח</li><li>בשלב ההמחשה לא נאספים פרטי כרטיס</li></> : <><li>כרטיס אשראי יימסר לביטחון בשיחת טלפון לאחר ההזמנה בלבד</li><li>במהלך ההזמנה לא ייגבה תשלום</li><li>{translate("ההזמנה תאושר סופית לאחר שבעל המתחם ייצור איתכם קשר.")}</li></>}</ul> : null}
      </aside>

      <form ref={formRef} className="booking-form booking-form--steps" onSubmit={submit}>
        <section data-booking-step="1" hidden={step !== 1} aria-labelledby="booking-step-one-title">
          <header><span>שלב 1 מתוך 3</span><h2 id="booking-step-one-title">{bookingSubject.details}</h2></header>
          {isManage ? <label className="form-wide">מספר הזמנה<input name="bookingReference" required /></label> : <>
            {props.world === "spa" ? <SpaAppointmentPicker initialDate={props.initialFrom} initialGuests={props.initialGuests} offerName={props.offerName} offerAudience={props.offerAudience} offerDuration={props.offerDuration} onSelectionChange={(selection) => {
              setSpaAppointmentReady(selection.ready);
              setArrival(selection.date);
              setGuests(String(selection.guests));
              setSpaComposition(selection.compositionLabel);
              setSpaTime(selection.time);
            }} /> : <BookingSchedulePicker range={props.world === "vacation"} purpose={bookingSubject.purpose} arrival={arrival} departure={departure} time={preferredTime} onArrivalChange={(value) => { setArrival(value); setScheduleError(""); }} onDepartureChange={changeDeparture} onTimeChange={(value) => { setPreferredTime(value); setScheduleError(""); }} />}
            {props.world !== "spa" && scheduleError ? <p className="booking-form__schedule-error form-wide" role="alert">{translate(scheduleError)}</p> : null}
            {props.world !== "spa" ? <label>כמות אורחים או משתתפים<input name="guests" type="number" min="1" value={guests} onChange={(event) => setGuests(event.target.value)} required /></label> : null}
          </>}
          {editableSupplierStay && !onlineReady ? <div id={scheduleHintId} className="booking-form__hint form-wide" role="status">
            <p>{translate(!supplierDatesComplete ? "בחרו תאריך הגעה ועזיבה כדי לבדוק זמינות." : supplierQuote.status === "loading" ? "בודקים זמינות ומחיר עדכניים" : supplierCheckUnavailable ? "לא הצלחנו לאמת זמינות כרגע. אפשר לנסות שוב או לבחור תאריכים אחרים." : supplierPhoneOnly ? "היחידה פנויה בתאריכים האלה. אפשר להזמין ישירות מול המקום." : (supplierQuote.quote?.minimumNights || 0) > countStayNights(arrival, departure) ? `בתאריכים האלה נדרשים לפחות ${supplierQuote.quote?.minimumNights} לילות. אפשר לשנות את התאריכים בלוח.` : "היחידה אינה זמינה להזמנה מהירה בתאריכים האלה. אפשר לשנות את התאריכים בלוח.")}</p>
            {supplierCheckUnavailable && supplierDatesComplete ? <button className="button secondary" type="button" onClick={supplierQuote.retry}>{translate("לנסות שוב")}</button> : null}
            {supplierPhoneOnly && showSupplierPhone && supplierPhoneLink(props.phone) ? <DirectPhoneLink phone={props.phone} placeName={props.placeName} className="phone-reveal phone-reveal--visible" /> : null}
          </div> : null}
          <div className="booking-form__actions form-wide"><button className="button primary" type="button" disabled={stepOneDisabled} aria-describedby={editableSupplierStay && !onlineReady ? scheduleHintId : undefined} onClick={() => nextStep(1)}>{interactive ? "המשך לפרטי המזמין" : translate("טוענים את טופס ההזמנה…")}</button></div>
          {!isManage && props.world === "spa" && !spaAppointmentReady ? <p className="booking-form__hint form-wide" role="status">בחרו הרכב, תאריך ושעה כדי להמשיך.</p> : null}
        </section>

        <section data-booking-step="2" hidden={step !== 2} aria-labelledby="booking-step-two-title" onChange={(event) => {
          const control = event.target;
          if (!(control instanceof HTMLInputElement)) return;
          const name = control.name;
          if (isBookingField(name) && fieldErrors[name]) setFieldErrors((errors) => ({ ...errors, [name]: bookingFieldError(control) }));
        }}>
          <header><span>שלב 2 מתוך 3</span><h2 id="booking-step-two-title">פרטי המזמין</h2></header>
          <div className="form-wide">{props.demoProperty ? <p>להמחשה השתמשו בפרטים פיקטיביים בלבד.</p> : <AccountFormPrompt />}</div>
          <label>שם מלא<input name="name" autoComplete={props.demoProperty ? "off" : "name"} minLength={2} value={name} onChange={(event) => setName(event.target.value)} required {...fieldErrorAttributes("name")} />{fieldErrorMessage("name")}</label>
          <label>טלפון<input name="phone" type="tel" inputMode="tel" autoComplete={props.demoProperty ? "off" : "tel"} minLength={7} value={phone} onChange={(event) => setPhone(event.target.value)} required {...fieldErrorAttributes("phone")} />{fieldErrorMessage("phone")}</label>
          <label>דואר אלקטרוני<input name="email" type="email" autoComplete={props.demoProperty ? "off" : "email"} value={email} onChange={(event) => setEmail(event.target.value)} required={Boolean(supplierSiteID)} {...fieldErrorAttributes("email")} />{fieldErrorMessage("email")}</label>
          <label className="form-wide">{isManage ? "מה תרצו לעדכן?" : "בקשות מיוחדות"}<textarea name="notes" rows={4} maxLength={1500} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          <label className="form-honey" aria-hidden="true">אתר החברה<input name="company_site" tabIndex={-1} autoComplete="off" /></label>
          {!isManage && props.cancellationTerms ? <details className="booking-place-policy form-wide">
            <summary>מדיניות הביטול של {props.placeName}</summary>
            <div><p><CurrencyText text={props.cancellationTerms} /></p></div>
          </details> : null}
          {!props.demoProperty ? <label className="consent legal-consent form-wide"><input name="privacy" type="checkbox" required {...fieldErrorAttributes("privacy")} /><span>קראתי והסכמתי {props.cancellationTerms ? <>למדיניות הביטול של המקום, </> : null}ל<Link href="/legal/terms">תקנון האתר</Link> ול<Link href="/legal/privacy">מדיניות הפרטיות</Link>, ואני מאשר או מאשרת שימוש בפרטים לצורך הטיפול בהזמנה.{fieldErrorMessage("privacy")}</span></label> : null}
          <div className="booking-form__actions form-wide"><button className="button secondary" type="button" onClick={() => setStep(1)}>חזרה</button><button className="button primary" type="button" onClick={() => nextStep(2)}>המשך לסיכום</button></div>
        </section>

        <section data-booking-step="3" hidden={step !== 3} aria-labelledby="booking-step-three-title">
          <header><span>שלב 3 מתוך 3</span><h2 id="booking-step-three-title">{usesSpaPayment ? "סיכום ואופן התשלום" : "סיכום ושליחת הבקשה"}</h2></header>
          <div className="booking-review form-wide">
            <article><span>מקום וחבילה</span><strong>{props.placeName}</strong><small><CurrencyText text={props.offerName + (props.offerDuration ? " · " + props.offerDuration : "")} /></small></article>
            <article><span>מועד והרכב</span>{bookedDates || <strong>לפי הבחירה</strong>}<small>{guests} {bookingSubject.participants}{props.world === "spa" && spaComposition ? ", " + spaComposition : ""}</small></article>
            <article><span>פרטי המזמין</span><strong>{name}</strong><small>{phone}{email ? " · " + email : ""}</small></article>
            <article className={pricing ? "booking-review__price" : undefined}><span>מחיר ההזמנה</span>{vacationPriceSummary || <strong><CurrencyText text={props.price} /></strong>}<small>{usesSpaPayment ? paymentMethod ? paymentMethodLabel : "אופן התשלום ייבחר כעת" : "ללא חיוב וללא אשראי בשלב זה"}</small></article>
          </div>
          {usesSpaPayment ? <fieldset className="booking-payment-choice form-wide">
            <legend>איך תרצו לשלם?</legend>
            <p>בחרו את אופן התשלום המתאים לכם.</p>
            <div>
              <label><input type="radio" name="paymentMethod" value="pay_now" checked={paymentMethod === "pay_now"} onChange={() => setPaymentMethod("pay_now")} required /><span><b>תשלום בכרטיס אשראי עכשיו</b><small>מעבר לחלון תשלום מאובטח עבור מלוא סכום ההזמנה.</small></span></label>
              <label><input type="radio" name="paymentMethod" value="pay_at_venue" checked={paymentMethod === "pay_at_venue"} onChange={() => setPaymentMethod("pay_at_venue")} required /><span><b>תשלום במקום</b><small>הכרטיס משמש לביטחון ההזמנה בלבד ואינו מחויב עכשיו.</small></span></label>
            </div>
            <small className="booking-payment-choice__notice">המחשה בלבד. לא מתבצע תשלום ואין להזין פרטי כרטיס אמיתי.</small>
          </fieldset> : !props.demoProperty ? <div className="booking-approval-note form-wide"><strong>מה קורה אחרי השליחה?</strong><p>בקשת ההזמנה תועבר ישירות למקום. נציג מטעם המקום יצור איתך קשר תוך 24 שעות לתיאום הפרטים, אישור המחיר והזמינות והשלמת ההזמנה. לא יבוצע חיוב דרך V.</p></div> : null}
          <div className="booking-form__actions form-wide">
            <button className="button secondary" type="button" onClick={() => setStep(2)}>עריכת הפרטים</button>
            {usesSpaPayment ? <button ref={paymentTriggerRef} className="button primary" type="button" onClick={openPayment}>המשך לתשלום</button> : <button className="button primary" disabled={state === "submitting"} type="submit">{state === "submitting" ? "שולחים..." : props.illustrative ? "סיום המחשת ההזמנה" : isManage ? "שליחת בקשת שינוי" : "שליחת בקשת הזמנה"}</button>}
          </div>
          {state === "error" ? <p className="form-error form-wide" role="alert">{bookingError === "status_unknown" ? <>{translate("לא התקבל אישור סופי להזמנה. מספר הפנייה הוא")} <code dir="ltr">{unknownReference}</code>. {translate("אפשר לנסות שוב לבדיקת אותה בקשה, ללא יצירת הזמנה כפולה.")}</> : bookingError || "השליחה לא הושלמה. הפרטים נשארו בטופס ואפשר לנסות שוב."}</p> : null}
        </section>
      </form>
    </div>
    {paymentOpen ? <div className="booking-payment-layer" onMouseDown={(event) => event.target === event.currentTarget && closePayment()}>
      <section ref={paymentDialogRef} className="booking-payment-dialog" role="dialog" aria-modal="true" aria-labelledby={paymentTitleId}>
        <header><div><small>תשלום מאובטח</small><h2 id={paymentTitleId}>{paymentMethod === "pay_now" ? "תשלום בכרטיס אשראי" : "כרטיס לביטחון ההזמנה"}</h2></div><button className="dialog-close" type="button" onClick={closePayment} aria-label="סגירת חלון התשלום">×</button></header>
        <p>{paymentMethod === "pay_now" ? "כאן יוזנו פרטי הכרטיס לצורך תשלום מלוא סכום ההזמנה." : "כאן יוזנו פרטי הכרטיס לביטחון בלבד. התשלום יתבצע במקום."}</p>
        <div className="booking-payment-dialog__card" aria-label="המחשת טופס כרטיס אשראי">
          <span>V SECURE</span><b dir="ltr">•••• •••• •••• ••••</b><div><small>MM/YY</small><small>CVC</small></div>
        </div>
        <div className="booking-payment-dialog__notice" role="note"><strong>המחשה בלבד</strong><span>לא מתבצע תשלום ולא נאספים פרטי כרטיס אמיתי.</span></div>
        <div className="booking-payment-dialog__summary"><span>{paymentMethodLabel}</span><strong><CurrencyText text={props.price} /></strong><small>{props.placeName}</small></div>
        <footer><button className="button secondary" type="button" onClick={closePayment}>חזרה</button><button className="button primary" type="button" aria-busy={state === "submitting"} disabled={state === "submitting"} onClick={() => formRef.current?.requestSubmit()}>{state === "submitting" ? "משלימים את ההזמנה..." : paymentMethod === "pay_now" ? "אישור תשלום והמשך" : "אישור כרטיס לביטחון והמשך"}</button></footer>
        {state === "error" ? <p className="form-error" role="alert">ההזמנה לא נשמרה. אפשר לסגור ולנסות שוב בלי לאבד את הפרטים.</p> : null}
      </section>
    </div> : null}  </main>;
}
