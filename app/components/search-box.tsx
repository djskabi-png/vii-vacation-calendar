"use client";
import { CurrencyText } from "./currency-text";

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { History, Pencil, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { vacationStayFromSearch } from "../lib/vacation-date-range";
import { openPlaceInSameTabOnMobile } from "../lib/mobile-place-navigation";
// Date pickers are interaction-only. Keep the initial search shell small and
// load the relevant picker when the user opens dates, without changing its API.
const DatePickerContext = createContext({ close: () => {}, embedded: false });
const DatePickerLoading = ({ error, retry }: { error?: Error | null; retry?: () => void }) => {
  const { language } = useSiteLanguage();
  const { close, embedded } = useContext(DatePickerContext);
  const copy = {
    he: { loading: "טוענים את לוח התאריכים…", error: "לא הצלחנו לפתוח את לוח התאריכים.", retry: "ניסיון חוזר", close: "סגירה" },
    en: { loading: "Loading dates…", error: "We couldn't open the calendar.", retry: "Try again", close: "Close" },
    ru: { loading: "Загрузка календаря…", error: "Не удалось открыть календарь.", retry: "Повторить", close: "Закрыть" },
    fr: { loading: "Chargement du calendrier…", error: "Le calendrier n’a pas pu être ouvert.", retry: "Réessayer", close: "Fermer" },
  }[language];
  return <div className="search-popover search-calendar-status" role={error ? "alert" : "status"} aria-live="polite">
    <span>{error ? copy.error : copy.loading}</span>
    {error && retry && <button className="popover-done" type="button" onClick={retry}>{copy.retry}</button>}
    {!embedded && <button className="popover-done" type="button" onClick={close}>{copy.close}</button>}
  </div>;
};
const loadVacationDates = () => import("../calendar-demo");
const loadEventDates = () => import("./event-date-picker");
const loadSpaDates = () => import("./spa-date-picker");
const CalendarDemo = dynamic(() => loadVacationDates().then((module) => module.CalendarDemo), { ssr: false, loading: DatePickerLoading });
const EventDatePicker = dynamic(() => loadEventDates().then((module) => module.EventDatePicker), { ssr: false, loading: DatePickerLoading });
const SpaDatePicker = dynamic(() => loadSpaDates().then((module) => module.SpaDatePicker), { ssr: false, loading: DatePickerLoading });
const calendarLoaders = { vacation: loadVacationDates, events: loadEventDates, spa: loadSpaDates };
import { type WorldId } from "../data/world-data";
import { isWholeCountrySelection, searchLocationOptions, vacationLocationGroups, type SearchMode } from "../data/search-taxonomy";
import { CalendarIcon, GiftIcon, PeopleIcon, PinIcon, PlaceIcon, SearchIcon } from "./site-icons";
import { SearchWorldTabs } from "./world-switcher";
import { useSiteLanguage } from "../i18n/locale-provider";
import { languageFromPathname, localizedPath, type SiteLanguage } from "../i18n/locale-routing";
import { cleanVacationPath } from "../data/vacation-landings";
import { cleanAccommodationPath } from "../data/accommodation-landings";
import { spaSearchHref, spaSearchStateFromValues } from "../data/spa-search-landings";
import { canonicalSearchLocation, uniqueSearchLocations } from "../lib/geographic-names.ts";
import { eventSearchHref, hourlySearchHref, mergeSearchHref } from "../data/world-search-landings";
import { fetchPublishedSearchCatalog } from "../lib/published-catalog-client-cache";
import { trackSearchSubmitted } from "../lib/analytics";
import type { PlaceSearchResult } from "../data/search-place-inventory";
import { useManagedGeography } from "./use-managed-geography";
import { headerSearchTitle, headerWorldCompactLabel } from "../data/world-switcher-labels";
import { OPEN_RESULT_SEARCH, usesHeaderSearchForResults } from "../lib/header-search-visibility";
import { destinationInventory, matchingDestinations, readRecentSearches, rememberRecentSearch, QUICK_DESTINATIONS, DESTINATION_PAGE_SIZE, type RecentSearch } from "../lib/destination-picker";
import { destinationPickerCopy } from "../i18n/destination-picker-copy";
import { requestNearbyOrigin } from "./use-nearby-sort";
import { latinBusinessAlias, localizedBusinessText } from "../i18n/localized-business-content";
import { useWorldAvailability } from "./world-availability-provider";
import { nearbyDefaultSort, nearbyPageContent } from "../lib/nearby-page-content";
import { semanticNearbyPath } from "../lib/homepage-search-href";
import { NAVIGATION_END_EVENT, NAVIGATION_RECOVERY_DELAY_MS, NAVIGATION_START_EVENT } from "../lib/navigation-recovery";
import { applyVacationBedroomSelection, MAX_VACATION_BEDROOMS, minimumVacationBedrooms } from "../lib/vacation-party";

type SpaAudience = "single" | "couple" | "group" | "day-pass";

type VacationParty = {
  adults: number;
  children: number;
  infants: number;
  pets: number;
  rooms: number;
};

type VacationFlexibleSearch = {
  stay: "weekend" | "long-weekend" | "week" | "month";
  month: string;
  days: number;
};

const FLEXIBLE_STAYS = new Set<VacationFlexibleSearch["stay"]>(["weekend", "long-weekend", "week", "month"]);
const FLEXIBLE_DAYS = new Set([0, 1, 3, 7]);

function flexibleSearchFromParams(searchParams: { get(name: string): string | null }): VacationFlexibleSearch | null {
  if (searchParams.get("dateMode") !== "flexible") return null;
  const stay = searchParams.get("stay") as VacationFlexibleSearch["stay"] | null;
  const month = searchParams.get("month");
  const days = Number(searchParams.get("flexDays"));
  if (!stay || !FLEXIBLE_STAYS.has(stay) || !month || !/^\d{4}-\d{2}$/.test(month) || !FLEXIBLE_DAYS.has(days)) return null;
  return { stay, month, days };
}

function flexibleDateLabel(search: VacationFlexibleSearch, language: SiteLanguage) {
  const locale = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" }[language];
  const stayLabels: Record<SiteLanguage, Record<VacationFlexibleSearch["stay"], string>> = {
    he: { weekend: "סוף שבוע", "long-weekend": "סוף שבוע ארוך", week: "שבוע", month: "חודש" },
    en: { weekend: "Weekend", "long-weekend": "Long weekend", week: "Week", month: "Month" },
    ru: { weekend: "Выходные", "long-weekend": "Длинные выходные", week: "Неделя", month: "Месяц" },
    fr: { weekend: "Week-end", "long-weekend": "Long week-end", week: "Semaine", month: "Mois" },
  };
  const month = new Date(`${search.month}-01T12:00:00`);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month);
  const flexibility = search.days === 0
    ? { he: "ללא גמישות", en: "No flexibility", ru: "Без гибкости", fr: "Sans flexibilité" }[language]
    : `±${search.days} ${{ he: search.days === 1 ? "יום" : "ימים", en: search.days === 1 ? "day" : "days", ru: search.days === 1 ? "день" : "дней", fr: search.days === 1 ? "jour" : "jours" }[language]}`;
  return `${stayLabels[language][search.stay]} · ${monthLabel} · ${flexibility}`;
}

const VACATION_PARTY_ROWS: Array<{
  id: keyof VacationParty;
  label: string;
  description: string;
  minimum: number;
  maximum: number;
}> = [
  { id: "adults", label: "מבוגרים", description: "מגיל 13 ומעלה", minimum: 1, maximum: 30 },
  { id: "children", label: "ילדים", description: "בגיל 2 עד 12", minimum: 0, maximum: 20 },
  { id: "infants", label: "תינוקות", description: "מתחת לגיל שנתיים", minimum: 0, maximum: 10 },
  { id: "pets", label: "חיות מחמד", description: "מביאים אתכם חיית מחמד?", minimum: 0, maximum: 5 },
  { id: "rooms", label: "חדרים", description: "מספר חדרי השינה הדרוש", minimum: 1, maximum: MAX_VACATION_BEDROOMS },
];

function initialVacationParty(searchParams: { get(name: string): string | null }, fallbackGuests: number): VacationParty {
  const adults = Math.max(1, Number(searchParams.get("adults")) || fallbackGuests);
  return {
    adults,
    children: Math.max(0, Number(searchParams.get("children")) || 0),
    infants: Math.max(0, Number(searchParams.get("infants")) || 0),
    pets: Math.max(0, Number(searchParams.get("pets")) || 0),
    rooms: Math.max(1, minimumVacationBedrooms(searchParams)),
  };
}

const SPA_AUDIENCES: Array<{ id: SpaAudience; label: string; description: string; guests: number }> = [
  { id: "single", label: "יחיד", description: "טיפול או חבילת ספא לאדם אחד", guests: 1 },
  { id: "couple", label: "זוגי", description: "חוויה זוגית או שני טיפולים", guests: 2 },
  { id: "group", label: "קבוצה", description: "שלושה משתתפים ומעלה", guests: 3 },
  { id: "day-pass", label: "יום כיף (ללא טיפולים)", description: "כניסה למתקנים, מאדם אחד ומעלה", guests: 1 },
];

function defaultDateLabel(mode: SearchMode) {
  if (mode === "events") return "בחרו מועד";
  if (mode === "spa") return "בחרו תאריך או המשיכו בלי";
  return "בחרו תאריכים";
}

function dateLabelFromSearch(searchParams: { get(name: string): string | null }, mode: SearchMode, language: SiteLanguage, includeYear = true) {
  const locale = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" }[language];
  const separator = { he: "עד", en: "to", ru: "по", fr: "au" }[language];
  const formatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: includeYear ? "numeric" : undefined });
  const format = (value: string | null) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.valueOf()) ? "" : formatter.format(date);
  };
  if (mode === "spa") {
    return format(searchParams.get("date")) || defaultDateLabel(mode);
  }
  if (mode === "events") {
    const from = searchParams.get("from");
    const till = searchParams.get("to") || from;
    const start = format(from);
    const end = format(till);
    if (!start || !end) return defaultDateLabel(mode);
    return from === till ? start : `${start} ${separator} ${end}`;
  }
  const flexibleSearch = flexibleSearchFromParams(searchParams);
  if (flexibleSearch) return flexibleDateLabel(flexibleSearch, language);
  const from = format(searchParams.get("from"));
  const till = format(searchParams.get("till"));
  if (!from || !till) return defaultDateLabel(mode);
  return `${from} ${separator} ${till}`;
}

function activeRouteLanguage(fallback: SiteLanguage): SiteLanguage {
  return typeof window === "undefined" ? fallback : languageFromPathname(window.location.pathname);
}

function parseSpaAudience(value: string | null): SpaAudience | null {
  return SPA_AUDIENCES.some((option) => option.id === value) ? value as SpaAudience : null;
}

const HOURLY_PRICE_OPTIONS = [0, 250, 400, 600] as const;
type HourlyPriceWindow = Window & { __viiEarlyHourlyPrice?: { id: string; url: string; at: number; event: Event } };
type SearchLocationWindow = Window & { __viiEarlySearchLocation?: { button: HTMLButtonElement; url: string; at: number; event: Event } };

function isDesktopSearchViewport() {
  return window.matchMedia("(min-width: 821px)").matches;
}

function subscribeToDesktopSearch(listener: () => void) {
  const viewport = window.matchMedia("(min-width: 821px)");
  viewport.addEventListener("change", listener);
  return () => viewport.removeEventListener("change", listener);
}

function normalizeHourlyPrice(value: string | null) {
  const price = Number(value) || 0;
  return HOURLY_PRICE_OPTIONS.includes(price as typeof HOURLY_PRICE_OPTIONS[number]) ? price : 0;
}

export function SearchBox({ mode: routeMode = "vacation", compact = false, forceExpanded = false, showWorlds = true, initialLocation, initialGuests, basePath, vacationType, initialSpaAudience, initialSpaFeatures = [], openDatesRequest = 0, openLocationRequest = 0, onEditorClose }: { mode?: SearchMode; compact?: boolean; forceExpanded?: boolean; showWorlds?: boolean; initialLocation?: string; initialGuests?: number; basePath?: string; vacationType?: string; initialSpaAudience?: string; initialSpaFeatures?: string[]; openDatesRequest?: number; openLocationRequest?: number; onEditorClose?: () => void }) {
  const router = useRouter();
  const { enabled } = useWorldAvailability();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const searchParamsKey = searchParams.toString();
  const [draftMode, setDraftMode] = useState<SearchMode | null>(null);
  const mode = draftMode ?? routeMode;
  const [nearbySelection, setNearbySelection] = useState(nearbyDefaultSort(pathname, searchParams.get("sort")) === "nearest");
  const nearbySelectionRef = useRef(nearbySelection);
  const { language, translate } = useSiteLanguage();
  const dateDisplayLanguage = language;
  const isHourly = mode === "hourly";
  const [searchCommitted, setSearchCommitted] = useState(() => compact || Boolean(searchParamsKey) || Boolean(initialLocation) || Boolean(initialSpaAudience) || initialSpaFeatures.length > 0);
  const shouldCollapse = forceExpanded ? false : compact || searchCommitted;
  const searchRoute = pathname.replace(/^\/(?:en|ru|fr)(?=\/|$)/, "");
  const compactResults = shouldCollapse && usesHeaderSearchForResults(searchRoute, searchParams);
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null>(null);
  const headerTriggerRef = useRef<HTMLButtonElement>(null);
  const inHeader = compactResults && headerTarget !== null;
  useLayoutEffect(() => {
    setHeaderTarget(compactResults ? document.querySelector<HTMLElement>("[data-vii-header-results-search]") : null);
  }, [compactResults, pathname]);
  const destinationOptions = useMemo(() => searchLocationOptions(mode), [mode]);
  const [placeInventoryResult, setPlaceInventoryResult] = useState<{ mode: SearchMode; places: PlaceSearchResult[] } | null>(null);
  const [placeInventoryError, setPlaceInventoryError] = useState(false);
  const [locationValue, setLocationValue] = useState(() => {
    const requestedLocation = searchParams.get("location");
    return requestedLocation
      ? (isWholeCountrySelection(requestedLocation) ? "כל הארץ" : requestedLocation)
      : initialLocation || "כל הארץ";
  });
  const [vacationDateRange, setVacationDateRange] = useState<{ from: string | null; till: string | null }>(() => {
    const selectedStay = routeMode === "vacation" ? vacationStayFromSearch(searchParams, language) : null;
    return { from: selectedStay?.from || null, till: selectedStay?.till || null };
  });
  const [vacationFlexibleSearch, setVacationFlexibleSearch] = useState<VacationFlexibleSearch | null>(() => routeMode === "vacation" ? flexibleSearchFromParams(searchParams) : null);
  const [eventDateRange, setEventDateRange] = useState<{ from: string | null; to: string | null }>(() => ({ from: routeMode === "events" ? searchParams.get("from") : null, to: routeMode === "events" ? searchParams.get("to") : null }));
  const [spaDate, setSpaDate] = useState<{ date: string | null; withoutDate: boolean }>(() => ({ date: routeMode === "spa" ? searchParams.get("date") : null, withoutDate: routeMode === "spa" && searchParams.get("withoutDate") === "1" }));
  const [spaAudience, setSpaAudience] = useState<SpaAudience | null>(() => parseSpaAudience(searchParams.get("spaFor") || initialSpaAudience || null));
  const [guests, setGuests] = useState(() => routeMode === "events" ? Number(searchParams.get("guests")) || initialGuests || 0 : 0);
  const [vacationParty, setVacationParty] = useState<VacationParty>(() => routeMode === "vacation" ? initialVacationParty(searchParams, Number(searchParams.get("guests")) || initialGuests || 2) : initialVacationParty(new URLSearchParams(), 2));
  const locationValueRef = useRef(locationValue);
  const vacationDateRangeRef = useRef(vacationDateRange);
  const vacationFlexibleSearchRef = useRef(vacationFlexibleSearch);
  const eventDateRangeRef = useRef(eventDateRange);
  const spaDateRef = useRef(spaDate);
  const vacationPartyRef = useRef(vacationParty);
  locationValueRef.current = locationValue;
  vacationDateRangeRef.current = vacationDateRange;
  vacationFlexibleSearchRef.current = vacationFlexibleSearch;
  eventDateRangeRef.current = eventDateRange;
  spaDateRef.current = spaDate;
  vacationPartyRef.current = vacationParty;
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(() => Boolean(onEditorClose) && isDesktopSearchViewport());
  const managedGeography = useManagedGeography(locationOpen);
  const locationButtonRef = useRef<HTMLButtonElement>(null);
  const handledLocationIntent = useRef<Event | null>(null);
  const locationInputRef = useRef<HTMLInputElement>(null);
  const [locationQuery, setLocationQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  const pickerCopy = destinationPickerCopy[language];
  useEffect(() => {
    if (!locationOpen) return;
    if (isDesktopSearchViewport()) locationInputRef.current?.focus({ preventScroll: true });
    if (mode !== "hourly") void calendarLoaders[mode]().catch(() => undefined);
    try { setRecentSearches(readRecentSearches(localStorage)); } catch { /* Private browsing may block access to storage. */ }
    if (mode === "vacation") void fetchPublishedSearchCatalog("vacations").catch(() => undefined);
  }, [locationOpen, mode]);
  function recordRecentSearch(entry: RecentSearch) {
    try { setRecentSearches(rememberRecentSearch(localStorage, entry)); } catch { /* Keep navigation available. */ }
  }

  const hasLocationQuery = locationQuery.trim().length > 0;
  const shouldLoadPlaceInventory = hasLocationQuery;
  const placeInventoryLoading = shouldLoadPlaceInventory && placeInventoryResult?.mode !== mode;
  const placeInventory = placeInventoryResult?.mode === mode ? placeInventoryResult.places : [];
  useEffect(() => {
    if (!shouldLoadPlaceInventory) return;
    const controller = new AbortController();
    const world = { vacation: "vacations", events: "events", spa: "spa", hourly: "rooms" }[mode];
    setPlaceInventoryResult(null);
    setPlaceInventoryError(false);
    void fetch(`/api/catalog?world=${world}&view=lookup`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("catalog_unavailable");
        const payload = await response.json() as { places?: PlaceSearchResult[] };
        if (!Array.isArray(payload.places)) throw new Error("catalog_unavailable");
        if (!controller.signal.aborted) setPlaceInventoryResult({ mode, places: payload.places });
      })
      .catch(() => {
        if (!controller.signal.aborted) { setPlaceInventoryResult({ mode, places: [] }); setPlaceInventoryError(true); }
      });
    return () => controller.abort();
  }, [mode, shouldLoadPlaceInventory]);
  const [locationStatus, setLocationStatus] = useState("");
  const [locating, setLocating] = useState(false);
  const nearbyRequestRef = useRef(0);
  const clearedSearchRef = useRef(false);
  const [guestOpen, setGuestOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [priceMenuAbove, setPriceMenuAbove] = useState(false);
  const priceOptionsId = useId();
  const handledPriceIntent = useRef<Event | null>(null);
  const [maximumPrice, setMaximumPrice] = useState(() => routeMode === "hourly" ? normalizeHourlyPrice(searchParams.get("maxPrice")) : 0);
  const maximumPriceRef = useRef(maximumPrice);
  const [isSearching, setIsSearching] = useState(false);
  const isSearchingRef = useRef(false);
  const desktopSearchOrigin = useRef<string | null>(null);
  const searchTimeout = useRef<number | undefined>(undefined);
  const finishSearch = useCallback(() => {
    window.clearTimeout(searchTimeout.current);
    searchTimeout.current = undefined;
    isSearchingRef.current = false;
    setIsSearching(false);
  }, []);
  useEffect(() => {
    finishSearch();
  }, [pathname, searchParamsKey, finishSearch]);
  useEffect(() => {
    window.addEventListener(NAVIGATION_END_EVENT, finishSearch);
    return () => {
      window.removeEventListener(NAVIGATION_END_EVENT, finishSearch);
      window.clearTimeout(searchTimeout.current);
    };
  }, [finishSearch]);
  const [mobileExpanded, setMobileExpanded] = useState(Boolean(onEditorClose));
  const desktopSearch = useSyncExternalStore(subscribeToDesktopSearch, isDesktopSearchViewport, () => false);
  const desktopEditor = desktopSearch && mobileExpanded;
  const insideEditor = mobileExpanded || forceExpanded;
  const headerEditor = inHeader || Boolean(onEditorClose) || desktopEditor;
  const datePanelId = useId();

  const searchSurfaceRef = useRef<HTMLDivElement>(null);
  const searchStepRef = useRef<HTMLDivElement>(null);
  const editorDateSelection = useRef<(() => boolean) | null>(null);
  const submittingDateDraft = useRef(false);
  const [incompleteDateDraft, setIncompleteDateDraft] = useState(false);
  useLayoutEffect(() => {
    const viewport = searchStepRef.current;
    if (!viewport) return;
    const step = viewport.querySelector(".search-editor-step");
    if (desktopSearch || !step || !(calendarOpen || guestOpen || priceOpen)) {
      viewport.scrollTop = 0;
      return;
    }
    const showStep = () => {
      viewport.scrollTop += step.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    };
    showStep();
    // A lazy calendar can grow after the first layout clamp. Reveal the newly
    // mounted step once instead of dragging the visitor back on later scrolls.
    if (!calendarOpen || step.querySelector('.calendar-dialog, .event-date-dialog, .spa-date-dialog') || typeof ResizeObserver === "undefined") return;
    const calendarObserver = new ResizeObserver(() => {
      if (!step.querySelector('.calendar-dialog, .event-date-dialog, .spa-date-dialog')) return;
      calendarObserver.disconnect();
      showStep();
    });
    calendarObserver.observe(step);
    return () => calendarObserver.disconnect();
  }, [mobileExpanded, desktopSearch, locationOpen, calendarOpen, guestOpen, priceOpen]);

  useEffect(() => {
    if (!mobileExpanded || window.matchMedia("(forced-colors: active)").matches) return;
    const viewport = searchStepRef.current;
    if (!viewport) return;

    let disposed = false;
    let destroy: (() => void) | undefined;
    void Promise.all([
      import("overlayscrollbars"),
      import("overlayscrollbars/overlayscrollbars.css"),
    ]).then(([{ OverlayScrollbars }]) => {
      if (disposed) return;
      const scrollbar = OverlayScrollbars(
        { target: viewport, elements: { viewport }, cancel: { nativeScrollbarsOverlaid: true } },
        { overflow: { x: "hidden", y: "scroll" }, scrollbars: {
          theme: "os-theme-vii",
          autoHide: "scroll",
          autoHideDelay: 700,
          autoHideSuspend: true,
          dragScroll: true,
        } },
      );
      destroy = () => scrollbar.destroy();
    }).catch(() => { /* Keep the browser's own scrolling if enhancement cannot load. */ });

    return () => {
      disposed = true;
      destroy?.();
    };
  }, [mobileExpanded]);

  const handledEditSearchRef = useRef(false);
  const [mobileStep, setMobileStep] = useState<"overview" | "location" | "dates" | "guests">("overview");
  const openSearchEditor = useCallback(() => {
    const desktop = isDesktopSearchViewport();
    setMobileStep(desktop ? "location" : "overview");
    setMobileExpanded(true);
    setLocationOpen(desktop);
    setCalendarOpen(false);
    setGuestOpen(false);
    setPriceOpen(false);
  }, []);

  useLayoutEffect(() => {
    const button = headerTarget?.closest("button");
    if (!headerTarget || !button) return;
    headerTriggerRef.current = button;
    const open = (event: Event) => {
      event.preventDefault();
      openSearchEditor();
    };
    headerTarget.addEventListener(OPEN_RESULT_SEARCH, open);
    return () => {
      headerTarget.removeEventListener(OPEN_RESULT_SEARCH, open);
      headerTriggerRef.current = null;
    };
  }, [headerTarget, openSearchEditor]);

  useLayoutEffect(() => {
    const button = headerTriggerRef.current;
    if (!button) return;
    button.setAttribute("aria-expanded", String(mobileExpanded));
    return () => button.setAttribute("aria-expanded", "false");
  }, [headerTarget, mobileExpanded]);
  useEffect(() => {
    const browser = window as SearchLocationWindow;
    const intent = browser.__viiEarlySearchLocation;
    const button = locationButtonRef.current;
    if (!intent || !button || intent.button !== button) return;
    delete browser.__viiEarlySearchLocation;
    if (intent.url !== location.pathname + location.search || Date.now() - intent.at >= 15_000) return;
    handledLocationIntent.current = intent.event;
    if (button.getAttribute("aria-expanded") !== "true") button.click();
  }, [pathname]);
  const openHourlyPrice = useCallback((button: HTMLElement) => {
    const field = button.getBoundingClientRect();
    const spaceBelow = window.innerHeight - field.bottom;
    setPriceMenuAbove(spaceBelow < 240 && field.top > spaceBelow);
    setMobileStep("overview");
    if (!forceExpanded) setMobileExpanded(true);
    setLocationOpen(false);
    setPriceOpen(true);
  }, [forceExpanded]);
  useEffect(() => {
    if (!isHourly) return;
    const replay = () => {
      const browser = window as HourlyPriceWindow;
      const intent = browser.__viiEarlyHourlyPrice;
      if (!intent || intent.id !== priceOptionsId) return;
      delete browser.__viiEarlyHourlyPrice;
      const button = document.getElementById(priceOptionsId);
      if (!button || intent.url !== location.pathname + location.search || Date.now() - intent.at >= 15_000) return;
      handledPriceIntent.current = intent.event;
      if (button.getAttribute("aria-expanded") === "true") setPriceOpen(false);
      else openHourlyPrice(button);
    };
    window.addEventListener("vii:hourly-price-intent", replay);
    replay();
    return () => window.removeEventListener("vii:hourly-price-intent", replay);
  }, [isHourly, openHourlyPrice, pathname, priceOptionsId]);
  useEffect(() => {
    if (handledEditSearchRef.current || mode !== "vacation") return;
    if (new URLSearchParams(window.location.search).get("editSearch") !== "dates") return;
    handledEditSearchRef.current = true;
    setLocationOpen(false);
    setGuestOpen(false);
    setMobileStep("dates");
    setMobileExpanded(true);
    setCalendarOpen(true);
  }, [mode]);
  useEffect(() => {
    if (!openDatesRequest || mode !== "vacation") return;
    setLocationOpen(false);
    setGuestOpen(false);
    setMobileStep("dates");
    setMobileExpanded(true);
    setCalendarOpen(true);
  }, [openDatesRequest, mode]);
  useEffect(() => {
    if (!openLocationRequest) return;
    const frame = window.requestAnimationFrame(() => {
      setCalendarOpen(false);
      setGuestOpen(false);
      setPriceOpen(false);
      setMobileStep("location");
      setMobileExpanded(true);
      setLocationOpen(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [openLocationRequest]);
  const visibleDates = mode === "vacation" && vacationFlexibleSearch
    ? flexibleDateLabel(vacationFlexibleSearch, dateDisplayLanguage)
    : mode === "spa" && spaDate.withoutDate
      ? "בלי תאריך כרגע"
      : dateLabelFromSearch({
        get: (name) => mode === "spa" && name === "date" ? spaDate.date
          : mode === "events" && name === "from" ? eventDateRange.from
          : mode === "events" && name === "to" ? eventDateRange.to
          : mode === "vacation" && name === "from" ? vacationDateRange.from
          : mode === "vacation" && name === "till" ? vacationDateRange.till
          : null,
      }, mode, dateDisplayLanguage);

  const restoreCommittedSearchState = useCallback((clear = false) => {
    clearedSearchRef.current = clear;
    const committedParams = new URLSearchParams(clear ? "" : searchParamsKey);
    const requestedLocation = committedParams.get("location");
    const committedLocation = requestedLocation
      ? (isWholeCountrySelection(requestedLocation) ? "כל הארץ" : requestedLocation)
      : (!clear && initialLocation) || "כל הארץ";
    const committedStay = routeMode === "vacation" ? vacationStayFromSearch(committedParams, activeRouteLanguage(language)) : null;
    const committedVacationRange = { from: committedStay?.from || null, till: committedStay?.till || null };
    const committedFlexibleSearch = routeMode === "vacation" ? flexibleSearchFromParams(committedParams) : null;
    const committedEventRange = { from: routeMode === "events" ? committedParams.get("from") : null, to: routeMode === "events" ? committedParams.get("to") : null };
    const committedSpaDate = { date: routeMode === "spa" ? committedParams.get("date") : null, withoutDate: routeMode === "spa" && committedParams.get("withoutDate") === "1" };
    const committedParty = routeMode === "vacation" ? initialVacationParty(committedParams, Number(committedParams.get("guests")) || (!clear && initialGuests) || 2) : initialVacationParty(new URLSearchParams(), 2);
    nearbySelectionRef.current = !clear && nearbyDefaultSort(pathname, committedParams.get("sort")) === "nearest";
    setNearbySelection(nearbySelectionRef.current);
    locationValueRef.current = committedLocation;
    vacationDateRangeRef.current = committedVacationRange;
    vacationFlexibleSearchRef.current = committedFlexibleSearch;
    eventDateRangeRef.current = committedEventRange;
    spaDateRef.current = committedSpaDate;
    vacationPartyRef.current = committedParty;
    setLocationValue(committedLocation);
    setVacationDateRange(committedVacationRange);
    setVacationFlexibleSearch(committedFlexibleSearch);
    setEventDateRange(committedEventRange);
    setSpaDate(committedSpaDate);
    setSpaAudience(parseSpaAudience(committedParams.get("spaFor") || (!clear && initialSpaAudience) || null));
    setGuests(routeMode === "events" ? Number(committedParams.get("guests")) || (!clear && initialGuests) || 0 : 0);
    setVacationParty(committedParty);
    const committedMaximumPrice = routeMode === "hourly" ? normalizeHourlyPrice(committedParams.get("maxPrice")) : 0;
    maximumPriceRef.current = committedMaximumPrice;
    setMaximumPrice(committedMaximumPrice);
  }, [initialGuests, initialLocation, initialSpaAudience, language, pathname, routeMode, searchParamsKey]);

  useEffect(() => {
    if (mode !== "vacation" || !searchParams.has("dates") || window.location.pathname !== pathname
      || new URLSearchParams(window.location.search).toString() !== searchParamsKey) return;
    const params = new URLSearchParams(searchParamsKey);
    const recoveredStay = vacationStayFromSearch(params, activeRouteLanguage(language));
    params.delete("dates");
    if (recoveredStay) {
      if (!params.has("from")) params.set("from", recoveredStay.from);
      if (!params.has("till")) params.set("till", recoveredStay.till);
    }
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
  }, [language, mode, pathname, router, searchParams, searchParamsKey]);

  const closeMobileSearch = useCallback(() => {
    desktopSearchOrigin.current = null;
    setDraftMode(null);
    setCalendarOpen(false);
    setLocationOpen(false);
    setGuestOpen(false);
    setPriceOpen(false);
    setMobileExpanded(false);
    setMobileStep("overview");
    onEditorClose?.();
  }, [onEditorClose]);

  useEffect(() => {
    const origin = desktopSearchOrigin.current;
    if (origin !== null && origin !== location.pathname + location.search) closeMobileSearch();
  }, [pathname, searchParamsKey, closeMobileSearch]);

  const cancelMobileSearch = useCallback(() => {
    nearbyRequestRef.current += 1;
    setLocating(false);
    restoreCommittedSearchState();
    closeMobileSearch();
  }, [closeMobileSearch, restoreCommittedSearchState]);

  function clearMobileSearch() {
    nearbyRequestRef.current += 1;
    setLocating(false);
    restoreCommittedSearchState(true);
    setLocationQuery("");
    setLocationStatus("");
    setLocationOpen(false);
    setCalendarOpen(false);
    setIncompleteDateDraft(false);
    setGuestOpen(false);
    setPriceOpen(false);
    setMobileStep("overview");
  }

  function selectEditorWorld(world: SearchMode) {
    if (world === mode) return;
    nearbyRequestRef.current += 1;
    setLocating(false);
    setDraftMode(world === routeMode ? null : world);
    setLocationQuery("");
    setLocationStatus("");
    setCalendarOpen(false);
    setIncompleteDateDraft(false);
    setGuestOpen(false);
    setPriceOpen(false);
    setMobileStep("location");
    setLocationOpen(true);
  }

  const closeGuestPicker = useCallback(() => {
    setGuestOpen(false);
    setMobileStep("overview");
    if (!forceExpanded && window.matchMedia("(max-width: 820px)").matches) setMobileExpanded(true);
  }, [forceExpanded]);

  const closeDatePicker = useCallback(() => {
    setCalendarOpen(false);
    setIncompleteDateDraft(false);
    setMobileStep(step => step === "dates" ? "overview" : step);
    window.requestAnimationFrame(() => {
      const surface = searchSurfaceRef.current;
      const field = surface?.querySelector<HTMLElement>('.search-step--guests > button[aria-expanded="true"]')
        ?? surface?.querySelector<HTMLElement>(".search-step--dates");
      field?.focus({ preventScroll: true });
    });
  }, []);

  const closeLocationPicker = useCallback(() => {
    setLocationOpen(false);
    setMobileStep("overview");
    if (!forceExpanded && window.matchMedia("(max-width: 820px)").matches) setMobileExpanded(true);
  }, [forceExpanded]);

  const closeActiveMobileSection = useCallback(() => {
    if (calendarOpen) {
      closeDatePicker();
      return;
    }
    if (guestOpen) {
      closeGuestPicker();
      return;
    }
    if (locationOpen) {
      closeLocationPicker();
      return;
    }
    if (priceOpen) {
      setPriceOpen(false);
      setMobileStep("overview");
      setMobileExpanded(true);
      return;
    }
    cancelMobileSearch();
  }, [calendarOpen, cancelMobileSearch, closeDatePicker, closeGuestPicker, closeLocationPicker, guestOpen, locationOpen, priceOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      restoreCommittedSearchState();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [restoreCommittedSearchState]);

  useEffect(() => {
    if (!mobileExpanded) return;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    const surface = searchSurfaceRef.current;
    const initialFocus = isDesktopSearchViewport() && locationInputRef.current
      ? locationInputRef.current
      : surface?.querySelector<HTMLButtonElement>(".search-mobile-sheet-head button");
    initialFocus?.focus({ preventScroll: true });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (surface && getComputedStyle(surface).visibility === "hidden") return;
      // The separate date dialog owns its keys while it is above this sheet.
      const otherDialog = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (otherDialog && otherDialog !== surface && !surface?.contains(otherDialog)) return;
      if (event.key === "Escape") {
        const expanded = surface?.querySelector<HTMLButtonElement>('.search-field[aria-expanded="true"]');
        if (expanded) {
          expanded.click();
          expanded.focus({ preventScroll: true });
        } else cancelMobileSearch();
      }
      if (event.key !== "Tab" || !surface) return;
      const controls = [...surface.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]')]
        .filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!surface.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      window.removeEventListener("keydown", closeOnEscape);
      window.requestAnimationFrame(() => {
        const trigger = headerTriggerRef.current ?? searchSurfaceRef.current?.querySelector<HTMLElement>(".search-mobile-summary, .search-field");
        trigger?.focus({ preventScroll: true });
      });
    };
  }, [cancelMobileSearch, mobileExpanded]);

  useEffect(() => {
    if (mobileExpanded || (!locationOpen && !guestOpen && !priceOpen)) return;
    const closeDesktopPopover = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setLocationOpen(false);
      setGuestOpen(false);
      setPriceOpen(false);
      setMobileStep("overview");
    };
    window.addEventListener("keydown", closeDesktopPopover);
    return () => window.removeEventListener("keydown", closeDesktopPopover);
  }, [guestOpen, locationOpen, mobileExpanded, priceOpen]);

  function search() {
    if (isSearchingRef.current) return;
    isSearchingRef.current = true;
    setIsSearching(true);
    setSearchCommitted(true);
    if (!desktopEditor) closeMobileSearch();
    const keepRouteFilters = !clearedSearchRef.current && mode === routeMode;
    const retainedParams = new URLSearchParams(keepRouteFilters ? searchParamsKey : "");
    const selectedVacationType = keepRouteFilters ? vacationType : undefined;
    const selectedSpaFeatures = keepRouteFilters ? initialSpaFeatures : [];
    const fallbackPath = keepRouteFilters && !selectedVacationType ? basePath : undefined;
    const selectedLocation = locationValueRef.current;
    const selectedMaximumPrice = maximumPriceRef.current;
    const selectedSpaAudience = spaAudience;
    const selectedSpaDate = spaDateRef.current;
    const selectedEventGuests = guests;
    const selectedEventDateRange = eventDateRangeRef.current;
    const selectedVacationParty = vacationPartyRef.current;
    const selectedVacationDateRange = vacationDateRangeRef.current;
    const selectedVacationFlexibleSearch = vacationFlexibleSearchRef.current;
    const cleanVacationRoute = mode === "vacation" ? (selectedVacationType ? cleanAccommodationPath(selectedVacationType, selectedLocation) : cleanVacationPath(selectedLocation)) : null;
    const cleanSpaRoute = mode === "spa" ? spaSearchHref(spaSearchStateFromValues(selectedLocation, selectedSpaAudience || undefined, selectedSpaFeatures)) : null;
    const cleanEventRoute = mode === "events" ? eventSearchHref(selectedLocation) : null;
    const cleanHourlyRoute = mode === "hourly" ? hourlySearchHref(selectedLocation) : null;
    const route = cleanVacationRoute || cleanSpaRoute || cleanEventRoute || cleanHourlyRoute || (fallbackPath && mode === "vacation" ? fallbackPath : "/search/");
    let destination: string;
    const applyVacationDates = (params: URLSearchParams) => {
      params.delete("dates");
      params.delete("dateMode");
      params.delete("stay");
      params.delete("month");
      params.delete("flexDays");
      if (selectedVacationDateRange.from && selectedVacationDateRange.till) {
        params.set("from", selectedVacationDateRange.from);
        params.set("till", selectedVacationDateRange.till);
      } else {
        params.delete("from");
        params.delete("till");
        if (selectedVacationFlexibleSearch) {
          params.set("dateMode", "flexible");
          params.set("stay", selectedVacationFlexibleSearch.stay);
          params.set("month", selectedVacationFlexibleSearch.month);
          params.set("flexDays", String(selectedVacationFlexibleSearch.days));
        }
      }
    };
    if (isHourly) {
      const params = new URLSearchParams();
      if (selectedMaximumPrice > 0) params.set("maxPrice", String(selectedMaximumPrice));
      destination = mergeSearchHref(route, params);
    } else if (mode === "vacation" && cleanVacationRoute) {
      const params = new URLSearchParams();
      applyVacationDates(params);
      if (retainedParams.get("online") === "1") params.set("online", "1");
      if (selectedVacationParty.adults !== 2) params.set("adults", String(selectedVacationParty.adults));
      if (selectedVacationParty.children) params.set("children", String(selectedVacationParty.children));
      if (selectedVacationParty.infants) params.set("infants", String(selectedVacationParty.infants));
      if (selectedVacationParty.pets) params.set("pets", String(selectedVacationParty.pets));
      applyVacationBedroomSelection(params, retainedParams, selectedVacationParty.rooms);
      destination = mergeSearchHref(route, params);
    } else {
      const params = new URLSearchParams();
      if (mode === "vacation" && !fallbackPath) {
        params.set("location", isWholeCountrySelection(selectedLocation) && language !== "he" ? "all-country" : selectedLocation || "כל הארץ");
      } else if (mode !== "events" && mode !== "spa" && !(fallbackPath && mode === "vacation" && selectedLocation === initialLocation) && selectedLocation !== "כל הארץ") {
        params.set("location", selectedLocation);
      }
      if (mode === "events") {
        if (selectedEventDateRange.from) params.set("from", selectedEventDateRange.from);
        if (selectedEventDateRange.to) params.set("to", selectedEventDateRange.to);
        if (selectedEventGuests > 0) params.set("guests", String(selectedEventGuests));
        const selectedEventSlot = retainedParams.get("slot");
        if (selectedEventSlot === "morning" || selectedEventSlot === "evening") params.set("slot", selectedEventSlot);
      } else if (mode === "spa") {
        if(/^\/(?:en\/|fr\/|ru\/)?spas(?:\/|$)/.test(window.location.pathname))for(const key of ['minPrice','maxPrice','sort']){const value=retainedParams.get(key);if(value)params.set(key,value);}
        if (selectedSpaDate.date) params.set("date", selectedSpaDate.date);
        if (selectedSpaDate.withoutDate) params.set("withoutDate", "1");
      } else {
        applyVacationDates(params);
        if (mode === "vacation" && selectedVacationType) params.set("types", selectedVacationType);
        if (mode === "vacation" && retainedParams.get("online") === "1") params.set("online", "1");
        if (mode === "vacation" && selectedVacationParty.adults === 2 && selectedVacationParty.children === 0) params.set("guests", "2");
        if (selectedVacationParty.adults !== 2) params.set("adults", String(selectedVacationParty.adults));
        if (selectedVacationParty.children) params.set("children", String(selectedVacationParty.children));
        if (selectedVacationParty.infants) params.set("infants", String(selectedVacationParty.infants));
        if (selectedVacationParty.pets) params.set("pets", String(selectedVacationParty.pets));
        if (mode === "vacation") applyVacationBedroomSelection(params, retainedParams, selectedVacationParty.rooms);
      }
      destination = mergeSearchHref(route, params);
    }
    if (nearbySelectionRef.current) {
      const nearbyDestination = new URL(destination, window.location.origin);
      nearbyDestination.pathname = semanticNearbyPath(nearbyDestination.pathname, mode);
      // Clean category paths encode these selections in the pathname. Carry
      // them explicitly when moving to the permanent nearby landing page.
      if (mode === "vacation" && selectedVacationType) nearbyDestination.searchParams.set("type", selectedVacationType);
      if (mode === "spa") {
        if (selectedSpaAudience) nearbyDestination.searchParams.set("spaFor", selectedSpaAudience);
        if (selectedSpaFeatures.length) nearbyDestination.searchParams.set("features", selectedSpaFeatures.join(","));
      }
      // The semantic nearby page owns nearest ordering by default. Keeping the
      // redundant query produced a duplicate parameter URL instead of the
      // approved indexable destination.
      nearbyDestination.searchParams.delete("sort");
      destination = `${nearbyDestination.pathname}${nearbyDestination.search}`;
    }
    try {
      const target = localizedPath(destination, language);
      const current = `${window.location.pathname}${window.location.search}`;
      const reportSearch = () => {
        trackSearchSubmitted({ world: mode, location: selectedLocation, hasDate: Boolean(mode === "spa" ? selectedSpaDate.date : mode === "events" ? selectedEventDateRange.from : selectedVacationDateRange.from) });
        recordRecentSearch({ mode, location: selectedLocation, href: destination });
      };
      if (current === target || `${current}/` === target || current === `${target}/`) {
        if (desktopEditor) closeMobileSearch();
        reportSearch();
        document.querySelector<HTMLElement>("[data-search-results], .results-heading, .search-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
        searchTimeout.current = window.setTimeout(finishSearch, 240);
        return;
      }
      // Keep search transitions inside the app router. A document-level
      // navigation reloads the header, locale runtime, styles and route data,
      // which made every search feel like a cold page load.
      if (desktopEditor) desktopSearchOrigin.current = current;
      searchTimeout.current = window.setTimeout(finishSearch, NAVIGATION_RECOVERY_DELAY_MS);
      window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href: target, retry: "manual" } }));
      router.push(target);
      reportSearch();
    } catch {
      desktopSearchOrigin.current = null;
      finishSearch();
    }
  }

  function changeVacationParty(id: keyof VacationParty, difference: number) {
    setVacationParty((current) => {
      const row = VACATION_PARTY_ROWS.find((item) => item.id === id);
      if (!row) return current;
      const next = {
        ...current,
        [id]: Math.min(row.maximum, Math.max(row.minimum, current[id] + difference)),
      };
      vacationPartyRef.current = next;
      return next;
    });
  }

  function saveGuests() {
    closeGuestPicker();
    focusSearchSubmit();
  }

  function selectSpaAudience(audience: SpaAudience | null) {
    setSpaAudience(audience);
    saveGuests();
  }

  function advanceSearchToGuests() {
    closeDatePicker();
    if (submittingDateDraft.current) return;
    setMobileStep("guests");
    setGuestOpen(true);
  }

  function submitSearch() {
    if (mobileExpanded && calendarOpen && editorDateSelection.current) {
      submittingDateDraft.current = true;
      const canSearch = editorDateSelection.current();
      submittingDateDraft.current = false;
      if (!canSearch) {
        setIncompleteDateDraft(true);
        return;
      }
    }
    search();
  }

  function focusSearchSubmit() {
    window.requestAnimationFrame(() => searchSurfaceRef.current?.querySelector<HTMLButtonElement>(".search-submit")?.focus({ preventScroll: true }));
  }

  function chooseLocation(place: string, nearest = false) {
    nearbySelectionRef.current = nearest;
    setNearbySelection(nearest);
    const selectedLocation = canonicalSearchLocation(place);
    locationValueRef.current = selectedLocation;
    setLocationValue(selectedLocation);
    setLocationOpen(false);
    setLocationQuery("");
    setLocationStatus("");
    if (isHourly) {
      const priceButton = document.getElementById(priceOptionsId);
      if (priceButton) openHourlyPrice(priceButton);
      return;
    }
    setMobileStep("dates");
    expandSearchEditor();
    setCalendarOpen(true);
    if (isDesktopSearchViewport()) {
      window.requestAnimationFrame(() => searchSurfaceRef.current?.querySelector<HTMLButtonElement>(".search-step--dates")?.focus({ preventScroll: true }));
    }
  }

  async function chooseNearbyLocation() {
    if (locating) return;
    const request = ++nearbyRequestRef.current;
    setLocating(true);
    setLocationStatus("מאתרים את המיקום שלך...");
    try {
      await requestNearbyOrigin();
      if (request !== nearbyRequestRef.current) return;
      // Do not turn precise coordinates into a city-only filter. The complete
      // country inventory is ranked by the retained browser point.
      chooseLocation("כל הארץ", true);
    } catch {
      if (request === nearbyRequestRef.current) setLocationStatus("לא הצלחנו לקבל מיקום מהדפדפן. אפשר לאפשר גישה למיקום ולנסות שוב, או לבחור עיר ואזור.");
    } finally { if (request === nearbyRequestRef.current) setLocating(false); }
  }
  function expandSearchEditor() {
    if (!forceExpanded) setMobileExpanded(true);
  }

  const activeWorld = (mode === "spa" ? "spa" : mode === "hourly" ? "hourly" : mode) as WorldId;
  const peopleLabel = mode === "events" ? "כמות משתתפים" : mode === "spa" ? "למי מזמינים" : "מי מגיע";
  const vacationGuestCount = vacationParty.adults + vacationParty.children;
  const vacationRoomLabel = vacationParty.rooms === 1 ? "חדר אחד" : `${vacationParty.rooms} חדרים`;
  const peopleValue = mode === "events"
    ? (guests ? `${guests} משתתפים` : "בחרו כמות משתתפים")
    : mode === "spa"
      ? (SPA_AUDIENCES.find((option) => option.id === spaAudience)?.label ?? "לא חובה")
      : `${vacationGuestCount} אורחים · ${vacationRoomLabel}`;
  const nearbyLabel = mode in nearbyPageContent ? nearbyPageContent[mode as keyof typeof nearbyPageContent].title : "קרוב אליי";
  const displayedLocation = nearbySelection ? nearbyLabel : locationValue;
  const hourlyPrice = maximumPrice ? `₪ ${maximumPrice}` : "ללא הגבלת מחיר";
  const worldLabel = headerWorldCompactLabel(activeWorld, language);
  const searchParty = mode === "vacation" ? translate(`${vacationGuestCount} אורחים`) : mode === "events" && !guests ? "" : peopleValue;
  const headerTitle = nearbySelection
    ? translate(displayedLocation)
    : headerSearchTitle(worldLabel, translate(displayedLocation), language);
  const committedDates = new URLSearchParams();
  if (mode === "vacation" && vacationDateRange.from && vacationDateRange.till) {
    committedDates.set("from", vacationDateRange.from);
    committedDates.set("till", vacationDateRange.till);
  } else if (mode === "events" && eventDateRange.from) {
    committedDates.set("from", eventDateRange.from);
    if (eventDateRange.to) committedDates.set("to", eventDateRange.to);
  } else if (mode === "spa" && spaDate.date) {
    committedDates.set("date", spaDate.date);
  }
  const headerDates = committedDates.size
    ? dateLabelFromSearch(committedDates, mode, dateDisplayLanguage, false)
    : mode === "vacation" && vacationFlexibleSearch ? visibleDates : "";
  const headerParty = isHourly
    ? (maximumPrice > 0 ? <CurrencyText text={hourlyPrice} /> : translate("ללא הגבלת מחיר"))
    : searchParty;
  const mobileSummary = [translate(displayedLocation), ...(isHourly ? [translate(hourlyPrice)] : [visibleDates, peopleValue])].join(" · ");
  const mobileSheetTitle = "עריכת חיפוש";
  const normalizedLocationQuery = locationQuery.trim().toLocaleLowerCase();
  const catalogDestinations = useMemo(() => placeInventory.flatMap((place) => [place.area, place.location]).filter(Boolean), [placeInventory]);
  const destinations = useMemo(() => locationOpen
    ? destinationInventory(managedGeography, uniqueSearchLocations([...destinationOptions, ...vacationLocationGroups.flatMap(group => [...group.options]), ...catalogDestinations]))
    : [], [locationOpen, catalogDestinations, managedGeography, destinationOptions]);
  const visibleDestinations = matchingDestinations(destinations, locationQuery, translate);
  const visibleNamedPlaces = normalizedLocationQuery
    ? placeInventory.filter((place) => [place.name, place.location, place.area, translate(place.name), translate(place.location), translate(place.area)].some((value) => value.toLocaleLowerCase().includes(normalizedLocationQuery))).slice(0, DESTINATION_PAGE_SIZE - visibleDestinations.length)
    : [];
  const visibleRecent = recentSearches.filter(({ mode: world }) => enabled(world));
  const recentWorldLabels = { vacation: "נופש", events: "אירועים", spa: "ספא", hourly: "חדרים לפי שעה" };
  const destinationKind = (level: string) => level === "city" ? pickerCopy.city : level === "country" ? pickerCopy.country : pickerCopy.region;

  const datePicker = (
    <DatePickerContext.Provider value={{ close: closeDatePicker, embedded: mobileExpanded }}>
      <div hidden={!calendarOpen} data-date-picker-container>
        {calendarOpen && (mode === "events" ? <EventDatePicker
          open={calendarOpen} embedded={mobileExpanded} editorSelectionRef={editorDateSelection} initialRange={eventDateRange} onClose={closeDatePicker}
          onSkip={() => {
            const selection = { from: null, to: null };
            eventDateRangeRef.current = selection;
            setEventDateRange(selection);
            advanceSearchToGuests();
          }}
          onConfirm={({ from, to }) => {
            const selection = { from, to };
            eventDateRangeRef.current = selection;
            setEventDateRange(selection);
            advanceSearchToGuests();
          }}
        /> : mode === "spa" ? <SpaDatePicker
          open={calendarOpen} embedded={mobileExpanded} editorSelectionRef={editorDateSelection} initialSelection={spaDate} onClose={closeDatePicker}
          onSkip={() => {
            const selection = { date: null, withoutDate: true };
            spaDateRef.current = selection;
            setSpaDate(selection);
            advanceSearchToGuests();
          }}
          onConfirm={({ date, withoutDate }) => {
            const selection = { date, withoutDate };
            spaDateRef.current = selection;
            setSpaDate(selection);
            advanceSearchToGuests();
          }}
        /> : !isHourly ? <CalendarDemo
          mode="home" open={calendarOpen} embedded={mobileExpanded} editorSelectionRef={editorDateSelection} initialSearch={{ ...vacationDateRange, flexible: vacationFlexibleSearch }}
          onClose={closeDatePicker}
          onSkip={() => {
            const selection = { from: null, till: null };
            vacationDateRangeRef.current = selection;
            vacationFlexibleSearchRef.current = null;
            setVacationDateRange(selection);
            setVacationFlexibleSearch(null);
            advanceSearchToGuests();
          }}
          onConfirm={(result) => {
            const selection = { from: result.checkIn, till: result.checkOut };
            const flexibleSelection = result.flexible && result.flexibleStay && result.flexibleMonth && result.flexibleDays !== null ? { stay: result.flexibleStay, month: result.flexibleMonth, days: result.flexibleDays } : null;
            vacationDateRangeRef.current = selection;
            vacationFlexibleSearchRef.current = flexibleSelection;
            setVacationDateRange(selection);
            setVacationFlexibleSearch(flexibleSelection);
            advanceSearchToGuests();
          }}
        /> : null)}
      </div>
    </DatePickerContext.Provider>
  );

  const locationPanel = locationOpen && <div className={`search-popover location-list location-list--progressive${insideEditor ? " location-list--inline" : ""}`} id={`location-options-${mode}`} role={insideEditor ? "region" : "dialog"} aria-modal={insideEditor ? undefined : true} aria-label={insideEditor ? translate("חיפוש יעד") : undefined} aria-labelledby={insideEditor ? undefined : `location-dialog-title-${mode}`}>
          {!insideEditor && <header className="location-list__header">
            <div><h2 id={`location-dialog-title-${mode}`}>{translate("חיפוש יעד")}</h2><small>{translate("הקלידו עיר, אזור או שם מקום")}</small></div>
            <button type="button" className="location-list__close search-editor-dismiss" onClick={closeLocationPicker} aria-label={translate("סגירת אפשרויות החיפוש")}><X aria-hidden="true" /></button>
          </header>}
          {!insideEditor && showWorlds && <div className="search-dialog-worlds search-desktop-worlds"><SearchWorldTabs active={activeWorld} location={locationValue} onNavigate={closeMobileSearch} /></div>}
          <div className="location-list__body">
          <div className="location-list__input-row"><label className="location-list__search"><input ref={locationInputRef} aria-label={translate("חיפוש יעד")} value={locationQuery} onChange={(event) => setLocationQuery(event.target.value)} placeholder={translate("הקלידו עיר, אזור או שם מקום")} autoFocus={!mobileExpanded} /></label>{locationQuery ? <button type="button" className="location-clear search-editor-dismiss" aria-label={pickerCopy.clear} onClick={() => { setLocationQuery(""); locationInputRef.current?.focus(); }}><X aria-hidden="true" /></button> : null}</div>
          <div className="location-list__content">
          {locationQuery.trim() ? (
            <div className="location-search-results">
              {placeInventoryLoading ? <p role="status">{translate("מחפשים מקומות...")}</p> : null}
              {visibleDestinations.map((place) => {
                const selected = place.value === locationValue;
                return <button type="button" key={place.key} className={`location-result${selected ? " selected" : ""}`} aria-pressed={selected} onClick={() => chooseLocation(place.value)}>
                  <PinIcon /><span><strong>{translate(place.value)}</strong><small>{destinationKind(place.level)}</small></span>
                </button>;
              })}
              {visibleNamedPlaces.map((place) => {
                const placeLabel = { he: "מקום", en: "Place", ru: "Место", fr: "Lieu" }[language];
                const name = localizedBusinessText(place.name, language, translate, latinBusinessAlias(place.name) || placeLabel);
                const kind = localizedBusinessText(place.kind, language, translate, placeLabel);
                const location = localizedBusinessText(place.location, language, translate, latinBusinessAlias(place.location) || ({ he: "ישראל", en: "Israel", ru: "Израиль", fr: "Israël" }[language]));
                const placeHref = localizedPath(place.href, language);
                return <Link key={`${mode}-${place.id}`} className="location-result" href={placeHref} target="_blank" rel="noopener noreferrer" onClick={(event) => openPlaceInSameTabOnMobile(event, placeHref)}>
                  <PlaceIcon /><span><strong>{name}</strong><small>{kind} · {location}</small></span>
                </Link>;
              })}
              {placeInventoryError ? <p role="alert">{translate("לא ניתן לטעון את המקומות כרגע.")}</p> : null}
              {!placeInventoryLoading && !placeInventoryError && visibleDestinations.length === 0 && visibleNamedPlaces.length === 0 ? <p>{translate("לא מצאנו יעד או מקום מתאים.")}</p> : null}
            </div>
          ) : (
            <div className="location-discovery">
              <section className="location-group location-group--primary">
                <h3>{pickerCopy.quick}</h3>
                <p className="location-status" role="status">{locationStatus ? translate(locationStatus) : ""}</p>
                <div>
                  <button type="button" className={nearbySelection ? "selected" : ""} aria-pressed={nearbySelection} onClick={chooseNearbyLocation} disabled={locating}>
                    <PinIcon /><span>{pickerCopy.nearby}</span>
                  </button>
                  {QUICK_DESTINATIONS.filter(place => place !== "כל הארץ").map(place => {
                    const selected = !nearbySelection && place === locationValue;
                    return <button type="button" key={place} className={selected ? "selected" : ""} aria-pressed={selected} onClick={() => chooseLocation(place)}><PinIcon /><span>{translate(place)}</span></button>;
                  })}
                </div>
              </section>
              {visibleRecent.length > 0 && (
                <details className="location-recent-disclosure">
                  <summary>{pickerCopy.recent}<span className="location-recent-chevron" aria-hidden="true" /></summary>
                  <div className="location-recent">
                    {visibleRecent.map(entry => {
                      const url = new URL(entry.href, "https://vii.invalid");
                      const nearby = url.pathname.endsWith("/near-me");
                      const params = url.searchParams;
                      const hasDates = ["from", "till", "to", "date"].some(key => /^\d{4}-\d{2}-\d{2}$/.test(params.get(key) || ""));
                      const details = [translate(recentWorldLabels[entry.mode])];
                      if (hasDates || params.has("dateMode")) {
                        try { details.push(dateLabelFromSearch(params, entry.mode, language)); } catch { /* Ignore invalid dates already stored. */ }
                      }
                      if (entry.mode === "events" && Number(params.get("guests")) > 0) details.push(`${params.get("guests")} ${translate("משתתפים")}`);
                      if (entry.mode === "spa") {
                        const audience = SPA_AUDIENCES.find(option => option.id === params.get("spaFor"));
                        if (audience) details.push(translate(audience.label));
                      }
                      if (entry.mode === "vacation") {
                        const party = initialVacationParty(params, Number(params.get("guests")) || 2);
                        details.push(`${party.adults + party.children} ${translate("אורחים")}`, `${party.rooms} ${translate("חדרים")}`);
                      }
                      if (Number(params.get("maxPrice")) > 0) details.push(`₪ ${params.get("maxPrice")}`);
                      return <Link key={entry.href} href={localizedPath(entry.href, language)} prefetch={false} onClick={() => { recordRecentSearch(entry); closeMobileSearch(); }}>
                        <History size={16} aria-hidden="true" />
                        <span><strong>{nearby ? pickerCopy.nearby : translate(entry.location)}</strong><small>{details.map(detail => <bdi key={detail}>{detail}</bdi>)}</small></span>
                      </Link>;
                    })}
                  </div>
                </details>
              )}
            </div>
          )}
          </div>
          </div>
        </div>;

  const pricePanel = priceOpen && <div id={`options-${priceOptionsId}`} className={`search-popover search-price-list${priceMenuAbove ? " search-price-list--above" : ""}`} role="group" aria-label={translate("מחיר לשעתיים עד")}>
            {HOURLY_PRICE_OPTIONS.map((price) => <button type="button" key={price} className={price === maximumPrice ? "selected" : ""} aria-pressed={price === maximumPrice} onClick={() => {
              maximumPriceRef.current = price;
              setMaximumPrice(price);
              setPriceOpen(false);
              focusSearchSubmit();
            }}><CurrencyText text={price ? `עד ₪ ${price} לשעתיים` : "ללא הגבלת מחיר"} /></button>)}
          </div>;

  const guestPanel = guestOpen && (mode === "spa"
            ? <div className="search-popover spa-audience-picker"><strong>למי מזמינים?<small>לא חובה</small></strong><button type="button" className={`spa-audience-clear ${spaAudience === null ? "selected" : ""}`} aria-pressed={spaAudience === null} onClick={() => selectSpaAudience(null, 0)}><span>ללא העדפה</span><small>הציגו את כל בתי הספא</small></button><div>{SPA_AUDIENCES.map((option) => <button type="button" key={option.id} className={spaAudience === option.id ? "selected" : ""} aria-pressed={spaAudience === option.id} onClick={() => selectSpaAudience(option.id, option.guests)}><span>{option.label}</span><small>{option.description}</small></button>)}</div></div>
            : mode === "vacation"
              ? <div className="search-popover vacation-party-picker" aria-label="בחירת הרכב אורחים וחדרים">
                  <header><div><strong>מי מגיע?</strong><small>התאימו את ההרכב למקום הנכון</small></div>{!mobileExpanded && <button type="button" className="search-editor-dismiss" onClick={closeGuestPicker} aria-label="סגירת בחירת האורחים"><X aria-hidden="true" /></button>}</header>
                  <div className="vacation-party-picker__rows">
                    {VACATION_PARTY_ROWS.map((row) => <div className="vacation-party-row" key={row.id}>
                      <span><strong>{row.label}</strong><small>{row.description}</small></span>
                      <div className="vacation-party-counter" aria-label={row.label}>
                        <button type="button" disabled={vacationParty[row.id] <= row.minimum} onClick={() => changeVacationParty(row.id, -1)} aria-label={`הפחתת ${row.label}`}>−</button>
                        <b aria-live="polite">{vacationParty[row.id]}</b>
                        <button type="button" disabled={vacationParty[row.id] >= row.maximum} onClick={() => changeVacationParty(row.id, 1)} aria-label={`הוספת ${row.label}`}>+</button>
                      </div>
                    </div>)}
                  </div>
                  <button type="button" className="popover-done" onClick={saveGuests}>שמירת ההרכב</button>
                </div>
              : <div className="search-popover guest-picker"><strong>משתתפים</strong><div><button type="button" disabled={guests <= 0} onClick={() => setGuests((value) => Math.max(0, value - 5))} aria-label="הפחתת משתתפים">−</button><label className="guest-picker__number"><span className="sr-only">כמות משתתפים</span><input type="number" inputMode="numeric" min="0" max="1000" step="5" value={guests || ""} placeholder="0" aria-label="כמות משתתפים" onChange={(event) => { const value = Number(event.target.value); setGuests(Number.isFinite(value) ? Math.min(1000, Math.max(0, Math.round(value))) : 0); }} /></label><button type="button" disabled={guests >= 1000} onClick={() => setGuests((value) => Math.min(1000, value + 5))} aria-label="הוספת משתתפים">+</button></div><button type="button" className="popover-done" onClick={saveGuests}>סיום</button></div>);

  const editorStep = locationPanel || (calendarOpen && datePicker) || guestPanel || pricePanel;
  const fields = (<>
        <div className={`search-field-wrap search-step search-step--location ${mobileStep === "location" ? "active" : ""}`}>
          <button ref={locationButtonRef} data-vii-search-location type="button" className="search-field" aria-expanded={locationOpen} aria-controls={locationOpen ? `location-options-${mode}` : undefined} onClick={(event) => { const browser = window as SearchLocationWindow; if (handledLocationIntent.current === event.nativeEvent) return; if (browser.__viiEarlySearchLocation?.event === event.nativeEvent) delete browser.__viiEarlySearchLocation; if (locationOpen) { closeLocationPicker(); return; } setMobileStep("location"); expandSearchEditor(); setLocationOpen(true); setGuestOpen(false); setPriceOpen(false); setCalendarOpen(false); }}><PinIcon /><span><small>{mode === "events" ? "אזור או מקום" : isHourly ? "עיר או אזור" : "לאן נוסעים"}</small><strong>{translate(displayedLocation)}</strong></span></button>
        </div>
        {isHourly && <div className="search-field-wrap search-field-wrap--price">
          <button id={priceOptionsId} data-vii-hourly-price type="button" className="search-field" aria-expanded={priceOpen} aria-controls={priceOpen ? `options-${priceOptionsId}` : undefined} onClick={(event) => {
            if (handledPriceIntent.current === event.nativeEvent) return;
            const browser = window as HourlyPriceWindow;
            if (browser.__viiEarlyHourlyPrice?.event === event.nativeEvent) delete browser.__viiEarlyHourlyPrice;
            if (priceOpen) setPriceOpen(false);
            else openHourlyPrice(event.currentTarget);
          }}><span><small>מחיר לשעתיים עד</small><strong><CurrencyText text={hourlyPrice} /></strong></span></button>
          {!mobileExpanded && pricePanel}
        </div>}
        {!mobileExpanded && locationPanel}
        {!isHourly && <button type="button" className={`search-field search-step search-step--dates ${mobileStep === "dates" ? "active" : ""}`} aria-expanded={mobileExpanded ? calendarOpen : undefined} aria-controls={mobileExpanded && calendarOpen ? datePanelId : undefined} onClick={() => { if (mobileExpanded && calendarOpen) { closeDatePicker(); return; } setMobileStep("dates"); expandSearchEditor(); setCalendarOpen(true); setLocationOpen(false); setGuestOpen(false); }}><CalendarIcon /><span><small>{mode === "events" ? "מתי האירוע?" : mode === "spa" ? "מתי מגיעים?" : "מתי יוצאים"}</small><strong>{visibleDates}</strong></span></button>}
        {!isHourly && <div className={`search-field-wrap search-step search-step--guests ${mobileStep === "guests" ? "active" : ""}`}>
          <button type="button" className="search-field" aria-expanded={guestOpen} onClick={() => { if (guestOpen) { closeGuestPicker(); return; } setMobileStep("guests"); expandSearchEditor(); setGuestOpen(true); setLocationOpen(false); setCalendarOpen(false); }}><PeopleIcon /><span><small>{peopleLabel}</small><strong>{peopleValue}</strong></span></button>
          {!mobileExpanded && guestPanel}
        </div>}
  </>);

  const searchSurface = (
      <div ref={searchSurfaceRef} className={`search-box-shell ${shouldCollapse ? "search-box-shell--results" : ""} ${compactResults ? "search-box-shell--results-compact" : ""} ${headerEditor ? "search-box-shell--header-editor" : ""} ${mobileExpanded ? "mobile-expanded" : "mobile-collapsed"}`} role={mobileExpanded ? "dialog" : undefined} aria-modal={mobileExpanded ? true : undefined} aria-label={mobileExpanded ? translate(mobileSheetTitle) : undefined} data-search-surface={mobileExpanded ? "portal" : "inline"} data-desktop-search-editor={desktopEditor || undefined}>
        {shouldCollapse && !inHeader && <button type="button" className="search-mobile-summary" onClick={openSearchEditor} aria-expanded={mobileExpanded} aria-label={`שינוי חיפוש. ${mobileSummary}`}>
          <span className="search-mobile-summary__copy"><strong>{translate(displayedLocation)}</strong><small>{isHourly ? <CurrencyText text={hourlyPrice} /> : <><span>{visibleDates}</span><span aria-hidden="true"> · </span><span>{peopleValue}</span></>}</small></span>
          <span className="search-mobile-summary__action">{compactResults ? <Pencil aria-hidden="true" /> : <><SearchIcon /><b>שינוי חיפוש</b></>}</span>
        </button>}
        {mobileExpanded && <button type="button" className="search-mobile-backdrop" onClick={cancelMobileSearch} aria-label="סגירת החיפוש" tabIndex={-1} />}
        {!insideEditor && (locationOpen || guestOpen || priceOpen) && <button type="button" className="search-option-backdrop" onClick={cancelMobileSearch} aria-label="סגירת אפשרויות החיפוש" />}
        <div className={`search-box ${shouldCollapse ? "compact" : ""} ${isHourly ? "search-box--hourly" : ""} mobile-step-${mobileStep}`} role="search" aria-label={mode === "events" ? "חיפוש מקום לאירוע" : mode === "spa" ? "חיפוש מתחם ספא" : isHourly ? "חיפוש חדרים לפי שעה" : "חיפוש חופשה"}>
        {mobileExpanded && <div className="search-mobile-sheet-head"><strong>{translate(mobileSheetTitle)}</strong><div className="search-mobile-sheet-head__actions">{enabled("gift-card") ? <Link className="search-gift-card-link" prefetch={false} href={localizedPath("/gift-card", language)} onClick={closeMobileSearch} aria-label={translate("קנה שובר מתנה")}><GiftIcon /><span>{translate("קנה שובר מתנה")}</span></Link> : null}<button type="button" className="search-editor-dismiss" onClick={desktopEditor ? cancelMobileSearch : closeActiveMobileSection} aria-label={translate("סגירת אפשרויות החיפוש")}><X aria-hidden="true" /></button></div></div>}
        {mobileExpanded && showWorlds && <div className="search-mobile-worlds"><SearchWorldTabs active={activeWorld} location={locationValue} onNavigate={closeMobileSearch} onSelectWorld={selectEditorWorld} /></div>}
        {mobileExpanded ? <div className="search-editor-viewport" ref={searchStepRef} data-overlayscrollbars-initialize>
          <div className="search-editor-fields">{fields}</div>
          {editorStep ? <div className="search-editor-step" id={calendarOpen ? datePanelId : undefined}>{editorStep}</div> : null}
        </div> : fields}
        <div className="search-actions">
          {mobileExpanded && <button type="button" className="search-clear-all" onClick={clearMobileSearch}>{{ he: "ניקוי הכול", en: "Clear all", ru: "Сбросить всё", fr: "Tout effacer" }[language]}</button>}
          <button type="button" className={`search-submit ${isSearching ? "is-searching" : ""}`} onClick={submitSearch} disabled={isSearching} aria-busy={isSearching}><span className="search-submit__label">{translate(isSearching ? "מחפשים..." : "חיפוש")}</span><span className="search-submit__icon" aria-hidden="true">{isSearching ? <i /> : <SearchIcon />}</span></button>
          {mobileExpanded && calendarOpen && incompleteDateDraft && <p className="search-editor-date-message" role="status">{{ he: "בחרו תאריך עזיבה או המשיכו ללא תאריך.", en: "Choose a checkout date or continue without dates.", ru: "Выберите дату выезда или продолжите без дат.", fr: "Choisissez une date de départ ou continuez sans dates." }[language]}</p>}
        </div>
        </div>
        <span className="search-status" role="status" aria-live="polite">{isSearching ? "מחפשים" : ""}</span>
      </div>
  );

  return (
    <>
      {showWorlds && !shouldCollapse && !mobileExpanded && <SearchWorldTabs active={activeWorld} location={locationValue} />}
      {!insideEditor && !inHeader && showWorlds && shouldCollapse && (guestOpen || priceOpen) && <div className="search-context-worlds"><SearchWorldTabs active={activeWorld} location={locationValue} onNavigate={closeMobileSearch} /></div>}
      {inHeader && headerTarget ? createPortal(
        <span className="header-results-search__copy">
          <strong className="header-results-search__title">{headerTitle}</strong>
          <span className="header-results-search__summary">
            {headerDates && <bdi className="header-results-search__dates">{headerDates}</bdi>}
            {headerParty && <span className="header-results-search__party">{headerParty}</span>}
            {!headerDates && !headerParty && <span>{translate(defaultDateLabel(mode))}</span>}
          </span>
        </span>, headerTarget) : null}
      {inHeader ? <span hidden data-vii-header-search-anchor /> : null}
      {mobileExpanded && typeof document !== "undefined" ? createPortal(searchSurface, document.body) : !inHeader ? searchSurface : null}
      {!mobileExpanded && calendarOpen ? datePicker : null}
    </>
  );
}
