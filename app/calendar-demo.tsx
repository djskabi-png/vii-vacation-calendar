"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSiteLanguage } from "./i18n/locale-provider";
import { flexibleStayLabels, inlineSearchDateCopy } from "./i18n/inline-search-date-copy";
import type { FlexibleVacationSearch, FlexibleVacationStay } from "./lib/flexible-vacation-search";
import { CalendarIcon } from "./components/site-icons";
import { useOverlayScrollbar } from "./components/use-overlay-scrollbar";
import { SearchCalendarMonths } from "./components/search-calendar-months";
import { SearchWorldTabs } from "./components/world-switcher";
import { assessCalendarStay, canRequestCalendarStay, stayCalendarDay, type StayCalendar } from "./lib/vii-stay-calendar.ts";
import { calendarMonthOffset } from "./lib/modern-date-model";

export type CalendarMode = "home" | "business";
export type BusinessKind = "multi" | "single";

type Availability = {
  kind: "past" | "busy" | "limited" | "open";
  units: number;
  label: string;
  unknown?: boolean;
};

type CalendarResult = {
  checkIn: string | null;
  checkOut: string | null;
  flexible: boolean;
  summary: string;
  flexibleStay: FlexibleVacationStay | null;
  flexibleMonth: string | null;
  flexibleDays: number | null;
};

const DAY_MS = 86_400_000;
const SITE_TIME_ZONE = "Asia/Jerusalem";

export function currentSiteDay(reference = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(reference);
  const value = (type: "year" | "month" | "day") => Number(parts.find((part) => part.type === type)?.value);
  return new Date(value("year"), value("month") - 1, value("day"));
}

const DEMO_TODAY = currentSiteDay();
const START_MONTH = new Date(DEMO_TODAY.getFullYear(), DEMO_TODAY.getMonth(), 1);
const BUSINESS_BUSY_DATES = new Set([
  "2026-08-10",
  "2026-08-11",
  "2026-08-18",
  "2026-08-19",
  "2026-08-23",
  "2026-08-31",
  "2026-09-01",
  "2026-09-07",
]);

const BUSINESS_LIMITED_DATES = new Set([
  "2026-08-05",
  "2026-08-06",
  "2026-08-12",
  "2026-08-13",
  "2026-08-24",
  "2026-08-25",
  "2026-09-08",
  "2026-09-09",
]);

const BUSINESS_THREE_UNITS = new Set([
  "2026-08-17",
  "2026-08-28",
  "2026-09-28",
  "2026-09-29",
  "2026-09-30",
]);

const QUICK_STAYS = [
  { id: "weekend", label: "סוף השבוע הקרוב", nights: 2, preferredDay: 4 },
  { id: "midweek", label: "אמצע השבוע", nights: 3, preferredDay: 0 },
  { id: "week", label: "שבוע מלא", nights: 7, preferredDay: 0 },
] as const;

const FLEX_STAYS = [
  { id: "weekend", label: "סוף שבוע", nights: 2 },
  { id: "long-weekend", label: "סוף שבוע ארוך", nights: 3 },
  { id: "week", label: "שבוע", nights: 7 },
  { id: "month", label: "חודש", nights: 30 },
] as const;
const SEARCH_STAYS = ["midweek", "weekend"] as const;
const FLEX_MONTH_PAGE_SIZE = 6;
const CALENDAR_MONTH_COUNT = 12;

const searchDateCopy = {
  he: { ...inlineSearchDateCopy.he, label: "תאריכים", next: "המשך", stay: "מתי נוח לכם?", month: "בחרו חודש" },
  en: { ...inlineSearchDateCopy.en, label: "Dates", next: "Continue", stay: "When suits you?", month: "Choose a month" },
  ru: { ...inlineSearchDateCopy.ru, label: "Даты", next: "Продолжить", stay: "Когда вам удобно?", month: "Выберите месяц" },
  fr: { ...inlineSearchDateCopy.fr, label: "Dates", next: "Continuer", stay: "Quand souhaitez-vous partir ?", month: "Choisissez un mois" },
} as const;

function keyOf(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function daysInMonth(month: Date) {
  return new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
}

function monthLabel(date: Date, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(date);
}

function compactMonth(date: Date, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "long" }).format(date);
}

function shortDate(key: string | null, locale: string) {
  if (!key) return "בחירת תאריך";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(dateFromKey(key));
}

function longDate(key: string | null, locale: string) {
  if (!key) return "טרם נבחר";
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(dateFromKey(key));
}

function dateDiff(start: string, end: string) {
  return Math.round((dateFromKey(end).getTime() - dateFromKey(start).getTime()) / DAY_MS);
}

function minimumNights(date: Date) {
  return date.getDay() === 4 || date.getDay() === 5 ? 2 : 1;
}

function sourceMinimum(date: Date, calendar?: StayCalendar | null, illustrative = false) {
  return calendar ? stayCalendarDay(calendar, keyOf(date)).minimumNights ?? 1 : illustrative ? minimumNights(date) : 1;
}

function sourceAvailability(date: Date, mode: CalendarMode, businessKind: BusinessKind, day?: ReturnType<typeof stayCalendarDay> | null, illustrative = false): Availability {
  if (date < DEMO_TODAY) return { kind: "past", units: 0, label: "תאריך שעבר" };
  if (day) {
    if (!day.known) return { kind: "open", units: 0, label: "הזמינות טרם נבדקה", unknown: true };
    return { kind: day.units ? "open" : "busy", units: day.units, label: day.units ? day.arrivalAllowed ? "פנוי" : "אין כניסה בתאריך זה" : "תפוס" };
  }
  return mode === "business" && !illustrative ? { kind: "open", units: 0, label: "לבחירה", unknown: true } : availabilityFor(date, mode, businessKind);
}

function availabilityFor(date: Date, mode: CalendarMode, businessKind: BusinessKind = "multi"): Availability {
  const key = keyOf(date);
  if (date < DEMO_TODAY) return { kind: "past", units: 0, label: "תאריך שעבר" };
  if (mode === "home") return { kind: "open", units: 0, label: "זמין לחיפוש" };
  if (BUSINESS_BUSY_DATES.has(key)) return { kind: "busy", units: 0, label: "תפוס" };
  if (businessKind === "single") return { kind: "open", units: 1, label: "פנוי" };
  if (BUSINESS_LIMITED_DATES.has(key)) return { kind: "limited", units: 1, label: "יחידה אחת פנויה" };
  if (BUSINESS_THREE_UNITS.has(key)) return { kind: "open", units: 3, label: "3 יחידות פנויות" };
  return { kind: "open", units: 4, label: "4 יחידות פנויות" };
}

function rangeHasBusyDate(start: string, end: string, businessKind: BusinessKind = "multi", resolver?: (date: Date) => Availability) {
  const cursor = addDays(dateFromKey(start), 1);
  const finish = dateFromKey(end);
  while (cursor < finish) {
    if ((resolver ? resolver(cursor) : availabilityFor(cursor, "business", businessKind)).kind === "busy") return true;
    cursor.setDate(cursor.getDate() + 1);
  }
  return false;
}

function findQuickRange(mode: CalendarMode, nights: number, preferredDay: number, businessKind: BusinessKind = "multi", resolver?: (date: Date) => Availability, calendar?: StayCalendar | null, illustrative = false) {
  let candidate = addDays(DEMO_TODAY, 1);
  for (let attempt = 0; attempt < 220; attempt += 1) {
    const stayLength = mode === "business" ? Math.max(nights, sourceMinimum(candidate, calendar, illustrative)) : nights;
    const end = addDays(candidate, stayLength);
    const startState = resolver ? resolver(candidate) : availabilityFor(candidate, mode, businessKind);
    if (
      candidate.getDay() === preferredDay &&
      startState.kind !== "busy" &&
      (calendar ? assessCalendarStay(calendar, keyOf(candidate), keyOf(end)).allowed : mode === "home" || !rangeHasBusyDate(keyOf(candidate), keyOf(end), businessKind, resolver))
    ) {
      return { start: keyOf(candidate), end: keyOf(end) };
    }
    candidate = addDays(candidate, 1);
  }
  return null;
}

function CalendarMonth({
  month,
  mode,
  checkIn,
  checkOut,
  onChoose,
  businessKind,
  secondary,
  title,
  weekdays,
  availabilityResolver,
  priceResolver,
  desktopVisible,
  liveCalendar,
  illustrative,
  calendarBlocked,
}: {
  month: Date;
  mode: CalendarMode;
  checkIn: string | null;
  checkOut: string | null;
  onChoose: (date: Date) => void;
  businessKind: BusinessKind;
  secondary?: boolean;
  title: string;
  weekdays: string[];
  availabilityResolver?: (date: Date) => Availability;
  priceResolver?: (date: Date) => number | undefined;
  desktopVisible?: boolean;
  liveCalendar?: StayCalendar | null;
  illustrative?: boolean;
  calendarBlocked?: boolean;
}) {
  const cells = useMemo(() => {
    const result: Array<Date | null> = [];
    const offset = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
    for (let index = 0; index < offset; index += 1) result.push(null);
    for (let day = 1; day <= daysInMonth(month); day += 1) {
      result.push(new Date(month.getFullYear(), month.getMonth(), day));
    }
    return result;
  }, [month]);

  return (
    <section className={`demo-month${secondary ? " secondary-month" : ""}${desktopVisible ? " desktop-visible" : ""}`} aria-label={title}>
      <h3>{title}</h3>
      <div className="demo-weekdays" aria-hidden="true">
        {weekdays.map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
      </div>
      <div className="demo-days">
        {cells.map((date, index) => {
          if (!date) return <span className="demo-day-empty" key={`empty-${index}`} />;
          const key = keyOf(date);
          const liveDay = liveCalendar ? stayCalendarDay(liveCalendar, key) : null;
          const state = availabilityResolver ? availabilityResolver(date) : sourceAvailability(date, mode, businessKind, liveDay, illustrative);
          const min = mode === "business" ? liveDay?.minimumNights ?? (!liveDay && illustrative ? minimumNights(date) : 1) : 1;
          const choosingCheckout = Boolean(checkIn && !checkOut && key > checkIn);
          const sourceAllowsDate = !liveCalendar || (choosingCheckout
            ? canRequestCalendarStay(assessCalendarStay(liveCalendar, checkIn!, key))
            : !liveDay?.known || liveDay.arrivalAllowed);
          const canBeCheckout = Boolean(
            checkIn &&
            !checkOut &&
            key > checkIn &&
            state.kind === "busy" &&
            !rangeHasBusyDate(checkIn, key, businessKind, availabilityResolver),
          );
          const disabled = calendarBlocked || state.kind === "past" || !sourceAllowsDate || (state.kind === "busy" && !canBeCheckout);
          const isStart = key === checkIn;
          const isEnd = key === checkOut;
          const inRange = Boolean(checkIn && checkOut && key > checkIn && key < checkOut);

          const price = priceResolver ? priceResolver(date) : liveDay?.minimumStayTotal;
          return (
            <button
              type="button"
              key={key}
              className={[
                "demo-day",
                `state-${state.kind}`,
                isStart ? "range-start" : "",
                isEnd ? "range-end" : "",
                inRange ? "inside-range" : "",
              ].filter(Boolean).join(" ")}
              disabled={disabled}
              aria-pressed={isStart || isEnd}
              aria-label={`${date.getDate()} ${title}, ${canBeCheckout ? "אפשרי כתאריך עזיבה" : state.label}${mode === "business" && min > 1 ? `, מינימום ${min} לילות` : ""}${price ? `, החל מ-${price.toLocaleString("he-IL")} שקלים ל-${liveDay?.priceNights || min} לילות` : ""}`}
              onClick={() => onChoose(date)}
            >
              <span className="demo-day-number">{date.getDate()}</span>
              {price && state.kind !== "past" ? <span className="demo-day-price">מ־<bdi dir="ltr">₪&nbsp;{price.toLocaleString("he-IL")}</bdi></span> : null}
              {mode === "business" && <span className="demo-day-indicators">
                {state.kind !== "past" && !state.unknown && <span className="demo-availability">
                  {canBeCheckout ? "עזיבה" : state.kind === "busy" ? "תפוס" : liveDay?.known && !liveDay.arrivalAllowed ? "אין הגעה" : businessKind === "single" ? "פנוי" : state.units === 1 ? "1 פנויה" : `${state.units} פנויות`}
                </span>}
                {min > 1 && !disabled && <span className="demo-minimum">מינ׳ {min}</span>}
              </span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function CalendarDemo({
  mode,
  businessKind = "multi",
  businessName = "קסם הרימון",
  open,
  embedded = false,
  advanceOnSelection = false,
  scrollMonths = false,
  initialSearch,
  onClose,
  onCancel,
  onSkip,
  onConfirm,
  guests = 2,
  maxGuests = 20,
  onGuestsChange,
  totalUnits,
  availabilityResolver,
  priceResolver,
  liveCalendar,
  calendarRequired = false,
  calendarStatus = "idle",
  onRetryCalendar,
  illustrative = false,
}: {
  mode: CalendarMode;
  businessKind?: BusinessKind;
  businessName?: string;
  open: boolean;
  embedded?: boolean;
  advanceOnSelection?: boolean;
  scrollMonths?: boolean;
  initialSearch?: {
    from: string | null;
    till: string | null;
    flexible: FlexibleVacationSearch | null;
  };
  onClose: () => void;
  onCancel?: () => void;
  onSkip?: () => void;
  onConfirm: (result: CalendarResult) => void;
  guests?: number;
  maxGuests?: number;
  onGuestsChange?: (guests: number) => void;
  totalUnits?: number;
  availabilityResolver?: (date: Date) => Availability;
  priceResolver?: (date: Date) => number | undefined;
  liveCalendar?: StayCalendar | null;
  calendarRequired?: boolean;
  calendarStatus?: "idle" | "loading" | "ready" | "error";
  onRetryCalendar?: () => void;
  illustrative?: boolean;
}) {
  const { language, translate } = useSiteLanguage();
  const compactSearch = mode === "home" && embedded && advanceOnSelection;
  const mobileMonths = compactSearch && scrollMonths;
  const copy = searchDateCopy[language];
  const dateLocale = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" }[language];
  const cancel = onCancel ?? onClose;
  const [checkIn, setCheckIn] = useState(initialSearch?.from ?? null);
  const [checkOut, setCheckOut] = useState(initialSearch?.till ?? null);
  const [flexible, setFlexible] = useState(Boolean(initialSearch?.flexible));
  const [flexStay, setFlexStay] = useState<FlexibleVacationStay>(() => {
    const savedStay = initialSearch?.flexible?.stay ?? "weekend";
    if (!compactSearch || savedStay === "midweek") return savedStay;
    return savedStay === "month" ? "midweek" : "weekend";
  });
  const [flexMonth, setFlexMonth] = useState(() => Math.min(CALENDAR_MONTH_COUNT - 1, calendarMonthOffset(START_MONTH, initialSearch?.flexible ? `${initialSearch.flexible.month}-01` : null)));
  const [flexMonthPage, setFlexMonthPage] = useState(() => Math.floor(flexMonth / FLEX_MONTH_PAGE_SIZE));
  const [flexDays, setFlexDays] = useState(initialSearch?.flexible?.days ?? 3);
  const pagedMonths = compactSearch || mode === "business";
  const lastMonthIndex = CALENDAR_MONTH_COUNT - (pagedMonths ? 1 : 2);
  const firstVisibleMonth = Math.min(lastMonthIndex, calendarMonthOffset(START_MONTH, initialSearch?.from ?? null));
  const [visibleMonthIndex, setVisibleMonthIndex] = useState(firstVisibleMonth);
  const [notice, setNotice] = useState(checkIn && checkOut ? "הטווח מוכן לחיפוש" : "בחרו תאריך הגעה");
  const calendarBodyRef = useRef<HTMLDivElement>(null);
  const flexMonthsRef = useRef<HTMLDivElement>(null);

  useOverlayScrollbar(calendarBodyRef, open && mode === "business" && !flexible);
  useOverlayScrollbar(flexMonthsRef, Boolean(open && compactSearch && flexible), "horizontal");
  useEffect(() => {
    const rail = flexMonthsRef.current;
    const month = rail?.querySelector('button[aria-pressed="true"]') ?? rail?.querySelector("button");
    if (!rail || !month || rail.scrollWidth <= rail.clientWidth) return;
    const edge = rail.getBoundingClientRect();
    const card = month.getBoundingClientRect();
    const offset = card.left < edge.left ? card.left - edge.left : Math.max(0, card.right - edge.right);
    if (offset) rail.scrollBy({ left: offset, behavior: "instant" });
  }, [flexible, flexMonth, flexMonthPage, open]);

  const visibleMonths = useMemo(() => Array.from({ length: CALENDAR_MONTH_COUNT }, (_, index) => addMonths(START_MONTH, index)), []);
  const shownMonths = pagedMonths ? visibleMonths.slice(visibleMonthIndex, visibleMonthIndex + 2) : visibleMonths;
  const monthPageStart = flexMonthPage * FLEX_MONTH_PAGE_SIZE;
  const monthTitles = useMemo(() => visibleMonths.map((month) => monthLabel(month, dateLocale)), [visibleMonths, dateLocale]);
  const weekdays = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(dateLocale, { weekday: "narrow" });
    return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(2026, 7, 2 + index)));
  }, [dateLocale]);
  const nights = checkIn && checkOut ? dateDiff(checkIn, checkOut) : 0;
  const selectedMin = mode === "business" && checkIn ? sourceMinimum(dateFromKey(checkIn), liveCalendar, illustrative) : 1;
  const selectedStayRules = checkIn && checkOut && liveCalendar ? assessCalendarStay(liveCalendar, checkIn, checkOut) : null;
  const selectedAvailableUnits = selectedStayRules?.allowed
    ? Object.values(selectedStayRules.availableUnitCounts).reduce((sum, count) => sum + count, 0)
    : null;
  // A calendar outage must not dead-end booking. While loading we avoid a
  // premature choice; on error dates remain selectable as unknown and the
  // authoritative stay quote validates them immediately after confirmation.
  const calendarBlocked = calendarRequired && calendarStatus === "loading";
  const ready = !calendarBlocked && (flexible || Boolean(checkIn && checkOut && nights >= selectedMin && canRequestCalendarStay(selectedStayRules)));
  const effectiveResolver = availabilityResolver ?? ((date: Date) => sourceAvailability(date, mode, businessKind, liveCalendar ? stayCalendarDay(liveCalendar, keyOf(date)) : null, illustrative));

  useEffect(() => {
    if (!open || embedded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") cancel();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cancel, embedded, open]);

  useEffect(() => {
    if (!open || pagedMonths) return;
    const frame = window.requestAnimationFrame(() => {
      const body = calendarBodyRef.current;
      const firstMonth = body?.querySelectorAll<HTMLElement>(".demo-month")[firstVisibleMonth];
      if (body) body.scrollTop = firstVisibleMonth && firstMonth
        ? firstMonth.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop
        : 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [firstVisibleMonth, open, pagedMonths]);

  if (!open) return null;

  function chooseDate(date: Date) {
    const key = keyOf(date);
    if (calendarBlocked) return;
    if (liveCalendar && (!checkIn || checkOut || key <= checkIn)) {
      const day = stayCalendarDay(liveCalendar, key);
      if (day.known && !day.arrivalAllowed) return;
    }
    if (!checkIn || checkOut) {
      setCheckIn(key);
      setCheckOut(null);
      const min = mode === "business" ? sourceMinimum(date, liveCalendar, illustrative) : 1;
      setNotice(min > 1 ? `בתאריך הזה נדרשים לפחות ${min} לילות` : "עכשיו בחרו תאריך עזיבה");
      return;
    }
    if (key <= checkIn) {
      setCheckIn(key);
      setCheckOut(null);
      setNotice("תאריך ההגעה עודכן, עכשיו בחרו עזיבה");
      return;
    }
    if (liveCalendar && !canRequestCalendarStay(assessCalendarStay(liveCalendar, checkIn, key))) return;
    if (mode === "business" && rangeHasBusyDate(checkIn, key, businessKind, effectiveResolver)) {
      setNotice("יש יום תפוס בתוך הטווח, בחרו טווח אחר");
      return;
    }
    const selectedNights = dateDiff(checkIn, key);
    const min = mode === "business" ? sourceMinimum(dateFromKey(checkIn), liveCalendar, illustrative) : 1;
    if (advanceOnSelection && selectedNights >= min) {
      confirmFixedDates(checkIn, key);
      return;
    }
    setCheckOut(key);
    setNotice(selectedNights < min ? `נדרשים לפחות ${min} לילות` : "הטווח מוכן להמשך");
  }

  function applyQuickStay(id: (typeof QUICK_STAYS)[number]["id"]) {
    const quick = QUICK_STAYS.find((item) => item.id === id);
    if (!quick) return;
    if (calendarBlocked) return;
    const range = findQuickRange(mode, quick.nights, quick.preferredDay, businessKind, effectiveResolver, liveCalendar, illustrative);
    if (!range) return;
    if (advanceOnSelection) {
      confirmFixedDates(range.start, range.end);
      return;
    }
    setCheckIn(range.start);
    setCheckOut(range.end);
    setFlexible(false);
    if (mode === "business") setVisibleMonthIndex(Math.min(lastMonthIndex, calendarMonthOffset(START_MONTH, range.start)));
    setNotice(mode === "business" ? "נמצא טווח פנוי שעומד בתנאי המקום" : "הטווח מוכן לחיפוש");
  }

  function reset() {
    setCheckIn(null);
    setCheckOut(null);
    setNotice("בחרו תאריך הגעה");
  }

  function continueWithoutDates() {
    reset();
    setFlexible(false);
    onSkip?.();
  }

  function confirmFixedDates(from: string | null, till: string | null) {
    onConfirm({
      checkIn: from,
      checkOut: till,
      flexible: false,
      summary: `${shortDate(from, dateLocale)} ${translate("עד")} ${shortDate(till, dateLocale)}`,
      flexibleStay: null,
      flexibleMonth: null,
      flexibleDays: null,
    });
    onClose();
  }

  function confirm() {
    if (!ready) return;
    if (!flexible) return confirmFixedDates(checkIn, checkOut);
    const selectedStay = flexibleStayLabels[language][flexStay];
    const selectedMonth = addMonths(START_MONTH, flexMonth);
    const period = `${selectedStay} · ${monthLabel(selectedMonth, dateLocale)}`;
    const summary = compactSearch ? period : `${period} · ${flexDays === 0 ? translate("ללא גמישות") : `±${flexDays} ${translate(flexDays === 1 ? "יום" : "ימים")}`}`;
    onConfirm({
      checkIn: null,
      checkOut: null,
      flexible: true,
      summary,
      flexibleStay: flexStay,
      flexibleMonth: keyOf(selectedMonth).slice(0, 7),
      flexibleDays: compactSearch ? 0 : flexDays,
    });
    onClose();
  }

  const calendar = (
      <section className={`calendar-dialog mode-${mode}${compactSearch ? " calendar-date-stage" : ""}`} role={embedded ? "region" : "dialog"} aria-modal={embedded ? undefined : true} aria-label={compactSearch ? copy.label : undefined} aria-labelledby={compactSearch ? undefined : "calendar-dialog-title"}>
        {!compactSearch && <header className="calendar-dialog-header">
          <div>
            <span className="dialog-kicker">{translate(mode === "home" ? "חיפוש בכל האתר" : "זמינות במקום אחד")}</span>
            <h2 id="calendar-dialog-title">
              {translate(mode === "home" ? "מתי תרצו לצאת לחופשה?" : `בדיקת זמינות ב${businessName}`)}
            </h2>
            <p>
              {translate(mode === "home"
                ? "בחרו תאריכי הגעה ויציאה, או עברו לחיפוש עם גמישות בתאריכים."
                : businessKind === "single"
                  ? "בחרו תאריך הגעה ולאחריו תאריך עזיבה."
                  : "בחרו תאריכים לבדיקת היחידות שמתאימות לכם.")}
            </p>
          </div>
          {!embedded && <button type="button" className="dialog-close calendar-dialog-close" onClick={cancel} aria-label="סגירת חלון התאריכים" autoFocus={mode === "home"}>×</button>}
        </header>}

        {mode === "home" && !embedded && <div className="search-dialog-worlds"><SearchWorldTabs active="vacation" onNavigate={cancel} /></div>}

        {mode === "home" && !compactSearch && (
          <div className="date-mode-tabs" role="tablist" aria-label="אופן בחירת תאריכים">
            <button type="button" role="tab" aria-selected={!flexible} className={!flexible ? "active" : ""} onClick={() => setFlexible(false)}>{translate("תאריכים מדויקים")}</button>
            <button type="button" role="tab" aria-selected={flexible} className={flexible ? "active" : ""} onClick={() => setFlexible(true)}>{translate("גמישות בתאריכים")}</button>
          </div>
        )}

        {mode === "business" ? <div className="dialog-date-summary" aria-label="סיכום בחירת התאריכים">
          <div className={checkIn ? "selected" : ""}>
            <span>הגעה</span>
            <strong>{shortDate(checkIn, dateLocale)}</strong>
            <small>{checkIn ? effectiveResolver(dateFromKey(checkIn)).label : "בחרו את הלילה הראשון"}</small>
          </div>
          <span className="date-arrow" aria-hidden="true">←</span>
          <div className={checkOut ? "selected" : ""}>
            <span>עזיבה</span>
            <strong>{shortDate(checkOut, dateLocale)}</strong>
            <small>{checkOut ? nights === 1 ? "לילה אחד" : `${nights} לילות` : selectedMin === 1 ? "לפחות לילה אחד" : `לפחות ${selectedMin} לילות`}</small>
          </div>
          <span className="night-count">{checkIn && checkOut ? nights === 1 ? "לילה אחד" : `${nights} לילות` : selectedMin > 1 ? `מינימום ${selectedMin} לילות` : "בחירת טווח"}</span>
        </div> : null}

        {compactSearch && <div className="calendar-date-stage__modes">
          <div className="calendar-date-stage__segments" role="group" aria-label={copy.label}>
            <button type="button" aria-pressed={!flexible} onClick={() => setFlexible(false)}>{copy.exact}</button>
            <button type="button" aria-pressed={flexible} onClick={() => setFlexible(true)}>{copy.flexible}</button>
          </div>
          {onSkip && <button type="button" className="calendar-date-stage__skip" onClick={continueWithoutDates}>
            {copy.skip}
          </button>}
        </div>}

        {flexible && compactSearch ? (
          <div className="calendar-date-stage__flex">
            <fieldset>
              <legend className="sr-only">{copy.stay}</legend>
              <div className="calendar-date-stage__choices">{SEARCH_STAYS.map(stay =>
                <button type="button" key={stay} aria-pressed={flexStay === stay} onClick={() => setFlexStay(stay)}>
                  {flexibleStayLabels[language][stay]}
                </button>)}</div>
            </fieldset>
            <div className="calendar-date-stage__flex-month" role="group" aria-label={copy.month}>
              <div className="calendar-date-stage__month-heading">
                <button type="button" disabled={flexMonthPage === 0} onClick={() => setFlexMonthPage(page => page - 1)} aria-label={translate("הצגת החודשים הקודמים")}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span>{copy.month}</span>
                <button type="button" disabled={monthPageStart + FLEX_MONTH_PAGE_SIZE >= visibleMonths.length} onClick={() => setFlexMonthPage(page => page + 1)} aria-label={translate("הצגת החודשים הבאים")}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>
              <span className="sr-only" aria-live="polite">{monthTitles[monthPageStart]} · {monthTitles[Math.min(visibleMonths.length - 1, monthPageStart + FLEX_MONTH_PAGE_SIZE - 1)]}</span>
              <div className="calendar-date-stage__months" ref={flexMonthsRef}>
                {visibleMonths.slice(monthPageStart, monthPageStart + FLEX_MONTH_PAGE_SIZE).map((month, index) => {
                  const monthIndex = monthPageStart + index;
                  return <button type="button" key={keyOf(month)} aria-label={monthTitles[monthIndex]} aria-pressed={flexMonth === monthIndex} onClick={() => setFlexMonth(monthIndex)}>
                    <CalendarIcon />
                    <span>{compactMonth(month, dateLocale)}</span>
                    <bdi>{month.getFullYear()}</bdi>
                  </button>;
                })}
              </div>
            </div>
          </div>
        ) : flexible ? (
          <div className="flexible-content">
            <p className="flexible-content__intro">{translate("לא חייבים לבחור ימים מדויקים. בחרו משך, חודש וטווח גמישות, ואנחנו נחפש את האפשרויות המתאימות.")}</p>
            <section className="flexible-section flexible-section--stay" aria-labelledby="flexible-stay-title">
              <div className="flexible-section__heading">
                <span>{translate("1. משך")}</span>
                <h3 id="flexible-stay-title">{translate("מה אורך השהייה?")}</h3>
              </div>
              <div className="choice-row flexible-stay-choices">
                {FLEX_STAYS.map((stay) => (
                  <button type="button" key={stay.id} className={flexStay === stay.id ? "selected" : ""} aria-pressed={flexStay === stay.id} onClick={() => setFlexStay(stay.id)}>
                    <strong>{translate(stay.label)}</strong>
                    <small>{translate(`${stay.nights} לילות`)}</small>
                  </button>
                ))}
              </div>
            </section>
            <section className="flexible-section flexible-section--month" aria-labelledby="flexible-month-title">
              <div className="flexible-section__heading">
                <span>{translate("2. חודש")}</span>
                <h3 id="flexible-month-title">{translate("מתי תרצו לנסוע?")}</h3>
              </div>
              <div className="choice-row month-choice-row">
                {Array.from({ length: 5 }, (_, index) => addMonths(START_MONTH, index)).map((month, index) => (
                  <button type="button" key={keyOf(month)} className={flexMonth === index ? "selected" : ""} aria-pressed={flexMonth === index} onClick={() => setFlexMonth(index)}>
                    <CalendarIcon />
                    <strong>{compactMonth(month, dateLocale)}</strong>
                    <small>{month.getFullYear()}</small>
                  </button>
                ))}
              </div>
            </section>
            <section className="flexible-section flexible-section--days" aria-labelledby="flexible-days-title">
              <div className="flexible-section__heading">
                <span>{translate("3. גמישות")}</span>
                <h3 id="flexible-days-title">{translate("כמה גמישות מתאימה לכם?")}</h3>
              </div>
              <div className="choice-row compact-choices">
                {[0, 1, 3, 7].map((days) => (
                  <button type="button" key={days} className={flexDays === days ? "selected" : ""} aria-pressed={flexDays === days} onClick={() => setFlexDays(days)}>
                    {days === 0 ? translate("ללא גמישות") : `±${days} ${translate(days === 1 ? "יום" : "ימים")}`}
                  </button>
                ))}
              </div>
            </section>
          </div>
        ) : (
          <div ref={calendarBodyRef} className="calendar-body" tabIndex={mode === "business" ? 0 : undefined}
            role={mode === "business" ? "region" : undefined} aria-label={mode === "business" ? translate("בחירת תאריכים") : undefined}>
            {calendarRequired && calendarStatus !== "ready" ? <div role="status" aria-live="polite">
              <p>{({ he: calendarStatus === "error" ? "אפשר לבחור תאריכים. הזמינות והמחיר ייבדקו מיד לאחר הבחירה." : "טוענים תאריכים פנויים ותנאי שהייה", en: calendarStatus === "error" ? "You can choose dates. Availability and price will be checked immediately afterwards." : "Loading available dates and stay requirements", ru: calendarStatus === "error" ? "Можно выбрать даты. Наличие и цена будут проверены сразу после выбора." : "Загружаем свободные даты и условия проживания", fr: calendarStatus === "error" ? "Vous pouvez choisir des dates. La disponibilité et le prix seront vérifiés juste après." : "Chargement des dates et des conditions de séjour" })[language]}</p>
              {calendarStatus === "error" && onRetryCalendar ? <button type="button" onClick={onRetryCalendar}>{({ he: "ניסיון נוסף", en: "Try again", ru: "Повторить", fr: "Réessayer" })[language]}</button> : null}
            </div> : null}
            {mobileMonths ? checkIn && !checkOut && <div className="calendar-month-nav__hint" role="status">{copy.checkout}</div> : <div className="calendar-toolbar">
              {!compactSearch && <div className="quick-date-buttons" aria-label="בחירת טווח מהירה">
                <span>{translate(mode === "home" ? "חיפוש מהיר" : "מציאת טווח פנוי")}</span>
                {QUICK_STAYS.map((stay) => <button type="button" key={stay.id} onClick={() => applyQuickStay(stay.id)}>{translate(stay.label)}</button>)}
              </div>}
              <div className="month-nav calendar-month-nav" aria-label={translate("ניווט בין חודשים")}>
                <button type="button" onClick={() => setVisibleMonthIndex((index) => Math.max(0, index - 1))} disabled={visibleMonthIndex === 0} aria-label={translate("הצגת החודשים הקודמים")}>{compactSearch ? <ChevronLeft size={18} aria-hidden="true" /> : "‹"}</button>
                {compactSearch
                  ? <span aria-live="polite">
                      <span className="calendar-month-nav__current">{monthTitles[visibleMonthIndex]}</span>
                      {checkIn && !checkOut && <span className="calendar-month-nav__hint">{copy.checkout}</span>}
                    </span>
                  : <span aria-live="polite">{monthTitles[visibleMonthIndex]}{visibleMonthIndex + 1 < monthTitles.length ? <span className={mode === "business" ? "business-calendar__following-month" : undefined}> · {monthTitles[visibleMonthIndex + 1]}</span> : null}</span>}
                <button type="button" onClick={() => setVisibleMonthIndex((index) => Math.min(lastMonthIndex, index + 1))} disabled={visibleMonthIndex >= lastMonthIndex} aria-label={translate("הצגת החודשים הבאים")}>{compactSearch ? <ChevronRight size={18} aria-hidden="true" /> : "›"}</button>
              </div>
            </div>}

            {mobileMonths ? <SearchCalendarMonths
              label={copy.label}
              initialMonth={firstVisibleMonth}
              lastMonth={CALENDAR_MONTH_COUNT - 1}
              renderMonth={monthIndex => <CalendarMonth month={visibleMonths[monthIndex]} mode={mode} businessKind={businessKind} checkIn={checkIn} checkOut={checkOut} onChoose={chooseDate} title={monthTitles[monthIndex]} weekdays={weekdays} calendarBlocked={calendarBlocked} />}
            /> : <div className="dialog-months" aria-label="אופן בחירת תאריכים">
              {shownMonths.map((month, index) => {
                const monthIndex = pagedMonths ? visibleMonthIndex + index : index;
                return <CalendarMonth key={keyOf(month)} month={month} mode={mode} businessKind={businessKind} checkIn={checkIn} checkOut={checkOut} onChoose={chooseDate} title={monthTitles[monthIndex]} weekdays={weekdays} availabilityResolver={availabilityResolver} priceResolver={priceResolver} liveCalendar={liveCalendar} illustrative={illustrative} calendarBlocked={calendarBlocked} desktopVisible={monthIndex === visibleMonthIndex || monthIndex === visibleMonthIndex + 1} />;
              })}
            </div>}

            {!compactSearch && <div className="dialog-legend">
              {mode === "home" || !liveCalendar && !illustrative ? null : (
                <>
                  <span><i className="legend-dot open" /> פנוי</span>
                  {businessKind === "multi" && <span><i className="legend-dot limited" /> יחידה אחרונה</span>}
                  <span><i className="legend-dot busy" /> תפוס</span>
                  <span>מינ׳ = מינימום לילות בהגעה</span>
                </>
              )}
            </div>}
          </div>
        )}

        {compactSearch ? ready && <footer className="calendar-date-stage__actions">
          <button type="button" className="calendar-date-stage__next" onClick={confirm}>{copy.next}</button>
        </footer> : <footer className="calendar-dialog-footer">
          {mode === "business" && onGuestsChange ? <div className="calendar-dialog-guests" role="group" aria-label="כמות אורחים">
            <div><span className={guests >= maxGuests ? "calendar-dialog-guests__limit" : undefined}>{guests >= maxGuests ? `${translate("עד")} ${maxGuests}` : translate("כמות אורחים")}</span><strong aria-live="polite">{translate(`${guests} אורחים`)}</strong></div>
            <div><button type="button" onClick={() => onGuestsChange(Math.max(1, guests - 1))} disabled={guests <= 1} aria-label="הפחתת אורח">−</button><button type="button" onClick={() => onGuestsChange(Math.min(maxGuests, guests + 1))} disabled={guests >= maxGuests} aria-label="הוספת אורח">+</button></div>
          </div> : null}
          <div className="dialog-status" aria-live="polite">
            <span className={ready ? "status-ready" : ""}>{ready ? "✓" : "i"}</span>
            <div>
              <strong className={mode === "business" && checkIn && checkOut ? "business-calendar__long-dates" : undefined}>{flexible ? translate("החיפוש הגמיש מוכן") : checkIn && checkOut ? `${longDate(checkIn, dateLocale)} עד ${longDate(checkOut, dateLocale)}` : checkIn ? `${longDate(checkIn, dateLocale)} · ${notice}` : notice}</strong>
              {mode === "business" && checkIn && checkOut ? <strong className="business-calendar__short-dates">{shortDate(checkIn, dateLocale)} {translate("עד")} {shortDate(checkOut, dateLocale)}</strong> : null}
              <small>{!flexible && checkIn && checkOut ? `${nights === 1 ? "לילה אחד" : `${nights} לילות`} · ` : ""}{mode === "home" ? "הבחירה תחול על כל תוצאות האתר" : selectedAvailableUnits !== null && totalUnits && totalUnits > 1 ? `${Math.min(totalUnits, selectedAvailableUnits)} מתוך ${totalUnits} יחידות פנויות בטווח שנבחר` : businessKind === "single" ? `הבחירה תחול על כל המקום ב${businessName}` : `הבחירה תחול על יחידות ${businessName}`}</small>
            </div>
          </div>
          <div className="dialog-actions">
            {mode === "home" && onSkip && <button type="button" className="mobile-date-skip calendar-without-dates" onClick={continueWithoutDates}>{translate("ללא תאריך")}</button>}
            {!flexible && <button type="button" className="clear-dates" onClick={reset} disabled={!checkIn && !checkOut}>ניקוי</button>}
            <button type="button" className="confirm-dates" onClick={confirm} disabled={!ready}>
              {mode === "home" ? "הבא" : businessKind === "single" ? "בדיקת מחיר וזמינות" : "בדיקת יחידות ומחירים"}
            </button>
          </div>
        </footer>}
      </section>
  );

  return embedded ? calendar : createPortal(
    <div className="calendar-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && cancel()}>{calendar}</div>,
    document.body,
  );
}
