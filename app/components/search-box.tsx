"use client";
import { CurrencyText } from "./currency-text";

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import Link from "next/link";
import { Check, ChevronDown, Coins, Heart, History, UserRound, UsersRound, Waves, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { vacationStayFromSearch } from "../lib/vacation-date-range";
import { flexibleVacationSearchFromParams as flexibleSearchFromParams, type FlexibleVacationSearch as VacationFlexibleSearch } from "../lib/flexible-vacation-search";
import { openPlaceInSameTabOnMobile } from "../lib/mobile-place-navigation";
// Date pickers are interaction-only. Keep the initial search shell small and
// load the relevant picker when the user opens dates, without changing its API.
const DatePickerContext = createContext(() => {});
const DatePickerLoading = ({ error, retry }: { error?: Error | null; retry?: () => void }) => {
  const { language } = useSiteLanguage();
  const close = useContext(DatePickerContext);
  const copy = {
    he: { loading: "טוענים את לוח התאריכים…", error: "לא הצלחנו לפתוח את לוח התאריכים.", retry: "ניסיון חוזר", close: "סגירה" },
    en: { loading: "Loading dates…", error: "We couldn't open the calendar.", retry: "Try again", close: "Close" },
    ru: { loading: "Загрузка календаря…", error: "Не удалось открыть календарь.", retry: "Повторить", close: "Закрыть" },
    fr: { loading: "Chargement du calendrier…", error: "Le calendrier n’a pas pu être ouvert.", retry: "Réessayer", close: "Fermer" },
  }[language];
  return <div className="search-popover search-calendar-status" role={error ? "alert" : "status"} aria-live="polite">
    <span>{error ? copy.error : copy.loading}</span>
    {error && retry && <button className="popover-done" type="button" onClick={retry}>{copy.retry}</button>}
    {error && <button className="popover-done" type="button" onClick={close}>{copy.close}</button>}
  </div>;
};
const loadVacationDates = () => import("../calendar-demo");
const loadEventDates = () => import("./event-date-picker");
const loadSpaDates = () => import("./spa-date-picker");
export function warmSpaSearchCalendar() {
  void loadSpaDates().catch(() => undefined);
}
const CalendarDemo = dynamic(() => loadVacationDates().then((module) => module.CalendarDemo), { ssr: false, loading: DatePickerLoading });
const EventDatePicker = dynamic(() => loadEventDates().then((module) => module.EventDatePicker), { ssr: false, loading: DatePickerLoading });
const SpaDatePicker = dynamic(() => loadSpaDates().then((module) => module.SpaDatePicker), { ssr: false, loading: DatePickerLoading });
const calendarLoaders = { vacation: loadVacationDates, events: loadEventDates, spa: loadSpaDates };
import { type WorldId } from "../data/world-data";
import { isWholeCountrySelection, searchLocationOptions, vacationLocationGroups, type SearchMode } from "../data/search-taxonomy";
import { CalendarIcon, GiftIcon, PeopleIcon, PinIcon, PlaceIcon, SearchIcon } from "./site-icons";
import { QuickChoiceIcon } from "./quick-choice-icon";
import { SearchWorldTabs } from "./world-switcher";
import { WorldEntrySearchContext } from "./world-entry-search-context";
import { useOverlayScrollbar } from "./use-overlay-scrollbar";
import { useSiteLanguage } from "../i18n/locale-provider";
import { languageFromPathname, localizedPath, type SiteLanguage } from "../i18n/locale-routing";
import { cleanVacationPath } from "../data/vacation-landings";
import { cleanAccommodationPath } from "../data/accommodation-landings";
import { spaSearchHref, spaSearchStateFromValues } from "../data/spa-search-landings";
import { isSpaDateOnlyNavigation, warmSpaSearchDate } from "../lib/spa-search-availability-client";
import { canUpdateWorldSearchLocally } from "../lib/local-world-search-navigation";
import { canonicalSearchLocation, uniqueSearchLocations } from "../lib/geographic-names.ts";
import { eventSearchHref, hourlySearchHref, mergeSearchHref } from "../data/world-search-landings";
import "./inline-search.css";
import { trackSearchSubmitted } from "../lib/analytics";
import type { PlaceSearchResult } from "../data/search-place-inventory";
import { discoveryJson, peekFreshDiscoveryJson } from "../lib/discovery-client-cache";
import { useManagedGeography } from "./use-managed-geography";
import { headerSearchTitle, headerWorldCompactLabel } from "../data/world-switcher-labels";
import { OPEN_RESULT_SEARCH, QUICK_CHOICES_DOCUMENT_SEED, usesHeaderSearchForResults } from "../lib/header-search-visibility";
import { destinationInventory, destinationOptionKey, fallbackDestinationLevel, matchingDestinations, matchingNamedPlaces, readRecentSearches, rememberRecentSearch, DESTINATION_PAGE_SIZE, RECENT_SEARCH_PAGE_SIZE, type RecentSearch } from "../lib/destination-picker";
import { builtInQuickDestination, parseQuickChoices, quickChoiceWorlds, type QuickChoice, type QuickChoiceWorld } from "../lib/quick-choices";
import { destinationPickerCopy } from "../i18n/destination-picker-copy";
import { flexibleStayLabels, inlineSearchDateCopy } from "../i18n/inline-search-date-copy";
import { requestNearbyOrigin } from "./use-nearby-sort";
import { latinBusinessAlias, localizedBusinessText } from "../i18n/localized-business-content";
import { useWorldAvailability } from "./world-availability-provider";
import { nearbyDefaultSort, nearbyPageContent } from "../lib/nearby-page-content";
import { semanticNearbyPath } from "../lib/homepage-search-href";
import { NAVIGATION_END_EVENT, NAVIGATION_RECOVERY_DELAY_MS, NAVIGATION_START_EVENT } from "../lib/navigation-recovery";
import { applyVacationBedroomSelection, MAX_VACATION_BEDROOMS, minimumVacationBedrooms } from "../lib/vacation-party";
import { startExactVacationDiscovery } from "../lib/exact-vacation-discovery-client.ts";
import { startVacationHolidayMatch } from "../lib/vacation-holiday-match-client.ts";
import { fetchPublishedSearchCatalog } from "../lib/published-catalog-client-cache.ts";

type SpaAudience = "single" | "couple" | "group" | "day-pass";
const initialQuickDestinationCount = 4;
const quickChoicesUrl = "/api/vii/quick-choices";
const quickChoicesScope = "quick-choices";
type PublishedQuickChoices = { worlds: Record<QuickChoiceWorld, QuickChoice[]> };
let quickChoicesRequest: Promise<PublishedQuickChoices> | null = null;
let documentChoices: (PublishedQuickChoices & { expiresAt: number }) | null | undefined;

function validQuickChoices(value: unknown): value is PublishedQuickChoices {
  const worlds = (value as Partial<PublishedQuickChoices> | null)?.worlds;
  return quickChoiceWorlds.every(world => parseQuickChoices(worlds?.[world])?.every(choice => choice.state === "active"));
}

function getDocumentQuickChoices() {
  if (typeof document === "undefined") return null;
  if (documentChoices === undefined) {
    const text = document.getElementById(QUICK_CHOICES_DOCUMENT_SEED)?.textContent;
    if (!text) return null;
    try {
      const payload = JSON.parse(text);
      const expiresAt = payload?.expiresAt;
      documentChoices = typeof expiresAt === "number" && validQuickChoices(payload) ? { ...payload, expiresAt } : null;
    } catch { documentChoices = null; }
  }
  return documentChoices && documentChoices.expiresAt > Date.now() ? documentChoices : null;
}

function loadQuickChoices() {
  const seed = getDocumentQuickChoices();
  if (seed) return Promise.resolve(seed);
  if (!quickChoicesRequest) {
    quickChoicesRequest = discoveryJson<PublishedQuickChoices>(quickChoicesUrl, quickChoicesScope, {
      cache: "no-store", freshMs: 30_000, staleMs: 30_000, timeoutMs: 3_200, retries: 0,
      validateResponse: validQuickChoices,
    }).finally(() => { quickChoicesRequest = null; });
  }
  return quickChoicesRequest;
}

export function warmQuickChoices() {
  void loadQuickChoices().catch(() => undefined);
}

type VacationParty = {
  adults: number;
  children: number;
  infants: number;
  pets: number;
  rooms: number;
};

function flexibleDateLabel(search: VacationFlexibleSearch, language: SiteLanguage) {
  const locale = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" }[language];
  const month = new Date(`${search.month}-01T12:00:00`);
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month);
  const label = `${flexibleStayLabels[language][search.stay]} · ${monthLabel}`;
  if (!search.days || search.stay === "midweek") return label;
  const unit = { he: search.days === 1 ? "יום" : "ימים", en: search.days === 1 ? "day" : "days", ru: search.days === 1 ? "день" : "дней", fr: search.days === 1 ? "jour" : "jours" }[language];
  return `${label} · ±${search.days} ${unit}`;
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
  { id: "pets", label: "חיות מחמד", description: "", minimum: 0, maximum: 5 },
  { id: "rooms", label: "חדרים", description: "מינימום חדרי שינה", minimum: 1, maximum: MAX_VACATION_BEDROOMS },
];

export function initialVacationParty(searchParams: { get(name: string): string | null }, fallbackGuests: number): VacationParty {
  const adults = Math.max(1, Number(searchParams.get("adults")) || fallbackGuests);
  return {
    adults,
    children: Math.max(0, Number(searchParams.get("children")) || 0),
    infants: Math.max(0, Number(searchParams.get("infants")) || 0),
    pets: Math.max(0, Number(searchParams.get("pets")) || 0),
    rooms: Math.max(1, minimumVacationBedrooms(searchParams)),
  };
}

const SPA_AUDIENCES = [
  { id: "single", label: "יחיד", description: "טיפול או חבילת ספא לאדם אחד", Icon: UserRound },
  { id: "couple", label: "זוגי", description: "חוויה זוגית או שני טיפולים", Icon: Heart },
  { id: "group", label: "קבוצה", description: "שלושה משתתפים ומעלה", Icon: UsersRound },
  { id: "day-pass", label: "יום כיף (ללא טיפולים)", description: "כניסה למתקנים, מאדם אחד ומעלה", Icon: Waves },
] as const;

const searchDateSummaryCopy = {
  he: { events: "בחרו מועד", spa: "בחרו תאריך", stay: "בחרו תאריכים", withoutDate: "בלי תאריך כרגע" },
  en: { events: "Choose an event date", spa: "Choose a date", stay: "Choose dates", withoutDate: "No date yet" },
  ru: { events: "Выберите дату события", spa: "Выберите дату", stay: "Выберите даты", withoutDate: "Пока без даты" },
  fr: { events: "Choisissez la date de l’événement", spa: "Choisissez une date", stay: "Choisissez vos dates", withoutDate: "Pas encore de date" },
};

function defaultDateLabel(mode: SearchMode, language: SiteLanguage) {
  const labels = searchDateSummaryCopy[language];
  if (mode === "events") return labels.events;
  if (mode === "spa") return labels.spa;
  return labels.stay;
}

export function dateLabelFromSearch(searchParams: { get(name: string): string | null }, mode: SearchMode, language: SiteLanguage, includeYear: boolean | "short" = true) {
  const locale = { he: "he-IL", en: "en-GB", ru: "ru-RU", fr: "fr-FR" }[language];
  const separator = { he: "עד", en: "to", ru: "по", fr: "au" }[language];
  const year = includeYear === "short" ? "2-digit" : includeYear ? "numeric" : undefined;
  const formatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year });
  const format = (value: string | null) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.valueOf()) ? "" : formatter.format(date);
  };
  if (mode === "spa") {
    return format(searchParams.get("date")) || defaultDateLabel(mode, language);
  }
  if (mode === "events") {
    const from = searchParams.get("from");
    const till = searchParams.get("to") || from;
    const start = format(from);
    const end = format(till);
    if (!start || !end) return defaultDateLabel(mode, language);
    return from === till ? start : `${start} ${separator} ${end}`;
  }
  const flexibleSearch = flexibleSearchFromParams(searchParams);
  if (flexibleSearch) return flexibleDateLabel(flexibleSearch, language);
  const from = format(searchParams.get("from"));
  const till = format(searchParams.get("till"));
  if (!from || !till) return defaultDateLabel(mode, language);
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
type SearchLocationWindow = Window & { __viiEarlySearchLocation?: { button: HTMLInputElement | HTMLButtonElement; url: string; at: number; event: Event } };
type SearchStep = "location" | "dates" | "guests" | "price";
const mobileDestinationQuery = "(max-width: 700px), (max-width: 1024px) and (hover: none) and (pointer: coarse)";

function normalizeHourlyPrice(value: string | null) {
  const price = Number(value) || 0;
  return HOURLY_PRICE_OPTIONS.includes(price as typeof HOURLY_PRICE_OPTIONS[number]) ? price : 0;
}

const emptyHomeSearchParams = new URLSearchParams();

type SearchBoxProps = { worldEntrySlot?: boolean; homeEntryPath?: string; mode?: SearchMode; compact?: boolean; homePreview?: boolean; forceExpanded?: boolean; showWorlds?: boolean; initialLocation?: string; initialGuests?: number; basePath?: string; vacationType?: string; initialSpaAudience?: string; initialSpaFeatures?: string[]; openDatesRequest?: number; openLocationRequest?: number; onEditorClose?: () => void };

export function SearchBox(props: SearchBoxProps) {
  const entry = useContext(WorldEntrySearchContext);
  const mode = props.mode ?? "vacation";
  if (props.worldEntrySlot && entry?.mode === mode) {
    return <div ref={entry.attach} data-vii-world-search-slot={mode} style={{ display: "contents" }} />;
  }
  return <SearchBoxBody {...props} />;
}

function SearchBoxBody({ homeEntryPath, mode: routeMode = "vacation", compact = false, homePreview = false, forceExpanded = false, showWorlds = true, initialLocation, initialGuests, basePath, vacationType, initialSpaAudience, initialSpaFeatures = [], openDatesRequest = 0, openLocationRequest = 0, onEditorClose }: SearchBoxProps) {
  const router = useRouter();
  const { enabled } = useWorldAvailability();
  const routeSearchParams = useSearchParams();
  const routePathname = usePathname();
  const searchParams = homeEntryPath ? emptyHomeSearchParams : routeSearchParams;
  const pathname = homeEntryPath || routePathname;
  const searchParamsKey = searchParams.toString();
  const [draftMode, setDraftMode] = useState<SearchMode | null>(null);
  const mode = draftMode ?? routeMode;
  const [nearbySelection, setNearbySelection] = useState(nearbyDefaultSort(pathname, searchParams.get("sort")) === "nearest");
  const nearbySelectionRef = useRef(nearbySelection);
  const { language, translate } = useSiteLanguage();
  const dateDisplayLanguage = language;
  const isHourly = mode === "hourly";
  const searchRoute = pathname.replace(/^\/(?:en|ru|fr)(?=\/|$)/, "");
  const compactResults = !forceExpanded && compact && usesHeaderSearchForResults(searchRoute, searchParams);
  const [headerTargets, setHeaderTargets] = useState<{ summary: HTMLElement; editor: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const summary = compactResults && document.querySelector<HTMLElement>("[data-vii-header-results-search]");
    const editor = compactResults && document.querySelector<HTMLElement>("[data-vii-header-search-expansion]");
    setHeaderTargets(summary && editor ? { summary, editor } : null);
  }, [compactResults, pathname]);
  const destinationOptions = useMemo(() => searchLocationOptions(mode), [mode]);
  const [placeInventoryResult, setPlaceInventoryResult] = useState<{ mode: SearchMode; places: PlaceSearchResult[] | null; attempt: number } | null>(null);
  const [placeInventoryRetry, setPlaceInventoryRetry] = useState(0);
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
  const [activeStep, setActiveStep] = useState<SearchStep | null>(null);
  const [advancingStep, setAdvancingStep] = useState<SearchStep | null>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [editingMobileDestination, setEditingMobileDestination] = useState(false);
  const locationOpen = activeStep === "location";
  const focusedDestination = locationOpen && editingMobileDestination;
  const calendarOpen = activeStep === "dates";
  const guestOpen = activeStep === "guests";
  const priceOpen = activeStep === "price";
  const managedGeography = useManagedGeography(locationOpen);
  const locationInputRef = useRef<HTMLInputElement>(null);
  const mobileLocationTriggerRef = useRef<HTMLButtonElement>(null);
  const focusDestinationOnOpen = useRef(false);
  const searchLayoutRef = useRef<HTMLDivElement>(null);
  const stepAccentRef = useRef<HTMLSpanElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const firstAddedDestinationRef = useRef<HTMLElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const handledLocationIntent = useRef<Event | null>(null);
  const [locationQuery, setLocationQuery] = useState("");
  const [quickExpanded, setQuickExpanded] = useState(false);
  const [managedQuickChoices, setManagedQuickChoices] = useState<Record<QuickChoiceWorld, QuickChoice[]> | null>(null);
  const [quickChoicesError, setQuickChoicesError] = useState(false);
  const [quickRetry, setQuickRetry] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(RECENT_SEARCH_PAGE_SIZE);
  const [datePickerRevision, setDatePickerRevision] = useState(0);
  const [activeSuggestion, setActiveSuggestion] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  const pickerCopy = destinationPickerCopy[language];
  useEffect(() => {
    if (homePreview) warmQuickChoices();
  }, [homePreview]);
  useOverlayScrollbar(resultsRef, locationOpen);
  useOverlayScrollbar(searchLayoutRef, editingMobileDestination);
  useEffect(() => {
    if (!locationOpen) return;
    if (mode !== "hourly") void calendarLoaders[mode]().catch(() => undefined);
    try { setRecentSearches(readRecentSearches(localStorage)); } catch { /* Private browsing may block access to storage. */ }
  }, [locationOpen, mode]);
  useEffect(() => {
    if (!locationOpen) {
      setManagedQuickChoices(null);
      setQuickChoicesError(false);
      return;
    }
    let listening = true;
    setQuickChoicesError(false);
    void loadQuickChoices().then(payload => {
      if (listening) setManagedQuickChoices(payload.worlds);
    }).catch(() => {
      if (listening) setQuickChoicesError(true);
    });
    return () => { listening = false; };
  }, [locationOpen, quickRetry]);
  function recordRecentSearch(entry: RecentSearch) {
    try { setRecentSearches(rememberRecentSearch(localStorage, entry)); } catch { /* Keep navigation available. */ }
  }

  const hasLocationQuery = locationQuery.trim().length > 0;
  const showLocationMatches = locationOpen && hasLocationQuery && !showHistory;
  const currentPlaceInventory = placeInventoryResult?.mode === mode && placeInventoryResult.attempt === placeInventoryRetry ? placeInventoryResult : null;
  const placeInventoryLoading = showLocationMatches && !currentPlaceInventory;
  const placeInventoryError = showLocationMatches && currentPlaceInventory?.places === null;
  const placeInventory = currentPlaceInventory?.places ?? [];
  useEffect(() => {
    if (!showLocationMatches) return;
    const controller = new AbortController();
    const world = { vacation: "vacations", events: "events", spa: "spa", hourly: "rooms" }[mode];
    void discoveryJson<{ world: string; places: PlaceSearchResult[] }>(`/api/catalog?world=${world}&view=lookup`, "search-place-lookup-v1", {
      signal: controller.signal,
      freshMs: 60_000,
      staleMs: 60_000,
      timeoutMs: 8_000,
      retries: 0,
      validateResponse: value => {
        const payload = value as { world?: string; places?: unknown } | null;
        return payload?.world === world && Array.isArray(payload.places) && payload.places.every(place =>
          place && ["id", "name", "location", "area", "kind", "href"].every(key => typeof place[key] === "string"),
        );
      },
    }).then(payload => {
      if (!controller.signal.aborted) setPlaceInventoryResult({ mode, attempt: placeInventoryRetry, places: payload.places });
    }).catch(() => {
      if (!controller.signal.aborted) setPlaceInventoryResult({ mode, attempt: placeInventoryRetry, places: null });
    });
    return () => controller.abort();
  }, [mode, placeInventoryRetry, showLocationMatches]);
  const [locationStatus, setLocationStatus] = useState("");
  const [locating, setLocating] = useState(false);
  const nearbyRequestRef = useRef(0);
  const nearbyPointerStarted = useRef<number | null>(null);
  const clearedSearchRef = useRef(false);
  const id = useId();
  const searchEditorId = `search-editor-${id}`;
  const extraDestinationsId = `quick-destinations-${id}`;
  const destinationContentId = `destination-content-${id}`;
  const priceOptionsId = `price-${id}`;
  const suggestionsId = `suggestions-${id}`;
  const datePanelId = `dates-${id}`;
  const guestsPanelId = `guests-${id}`;
  const handledPriceIntent = useRef<Event | null>(null);
  const [maximumPrice, setMaximumPrice] = useState(() => routeMode === "hourly" ? normalizeHourlyPrice(searchParams.get("maxPrice")) : 0);
  const maximumPriceRef = useRef(maximumPrice);
  const [isSearching, setIsSearching] = useState(false);
  const isSearchingRef = useRef(false);
  const searchNavigationOrigin = useRef<string | null>(null);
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
  const searchSurfaceRef = useRef<HTMLDivElement>(null);
  const handledEditSearchRef = useRef(false);
  useEffect(() => {
    if (onEditorClose && !editingMobileDestination) searchLayoutRef.current?.focus({ preventScroll: true });
  }, [editingMobileDestination, onEditorClose]);
  const openEditor = useCallback((step: SearchStep, advancing = false) => {
    if (step !== "location") {
      nearbyRequestRef.current += 1;
      setLocating(false);
      setLocationStatus("");
      if (document.activeElement === locationInputRef.current) locationInputRef.current?.blur();
    }
    setEditingMobileDestination(window.matchMedia(mobileDestinationQuery).matches);
    setEditorExpanded(true);
    setAdvancingStep(advancing ? step : null);
    setActiveStep(step);
  }, []);

  useLayoutEffect(() => {
    const layout = searchLayoutRef.current;
    const accent = stepAccentRef.current;
    if (!layout || !accent?.animate || !advancingStep || advancingStep !== activeStep
      || window.matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)").matches) return;

    const next = layout.querySelector(`[data-search-field="${advancingStep}"] > svg`);
    const previous = layout.querySelector(advancingStep === "guests"
      ? '[data-search-field="dates"] > svg'
      : editingMobileDestination ? '.inline-search__destination-trigger > svg' : '.inline-search__location label > svg');
    if (!next || !previous) return;

    const frame = layout.getBoundingClientRect();
    const to = next.getBoundingClientRect();
    const from = previous.getBoundingClientRect();
    const x = to.left + to.width / 2 - frame.left;
    const y = to.top + to.height / 2 - frame.top;
    // Keep the accent near the next field, even when closing the full-screen
    // mobile destination picker or when the desktop fields are far apart.
    const dx = Math.max(-100, Math.min(100, from.left + from.width / 2 - frame.left - x));
    const dy = Math.max(-32, Math.min(32, from.top + from.height / 2 - frame.top - y));
    const at = (left: number, top: number, scale: number) =>
      `translate(${left}px, ${top}px) translate(-50%, -50%) scale(${scale})`;
    const motion = accent.animate([
      { transform: at(x + dx, y + dy, .65), opacity: 0 },
      { transform: at(x + dx * .66, y + dy * .66, .83), opacity: .76, offset: .24 },
      { transform: at(x, y, 1), opacity: .8, offset: .63 },
      { transform: at(x, y, 1.3), opacity: 0 },
    ], { duration: 350, easing: "cubic-bezier(.22, .64, .3, 1)" });
    return () => motion.cancel();
  }, [activeStep, advancingStep, editingMobileDestination]);

  useEffect(() => {
    if (locationOpen) return;
    setQuickExpanded(false);
    setShowHistory(false);
    nearbyPointerStarted.current = null;
  }, [locationOpen]);

  useLayoutEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }, [showHistory]);

  const editDestination = useCallback(() => {
    openEditor("location");
  }, [openEditor]);

  function activateDestination(event: Event) {
    if (handledLocationIntent.current === event) return;
    const browser = window as SearchLocationWindow;
    if (browser.__viiEarlySearchLocation?.event === event) delete browser.__viiEarlySearchLocation;
    if (homePreview && !focusedDestination && window.matchMedia(mobileDestinationQuery).matches) {
      // Mount and focus the input within the tap so iOS can open the keyboard.
      focusDestinationOnOpen.current = !editingMobileDestination;
      flushSync(editDestination);
      if (editingMobileDestination) locationInputRef.current?.focus({ preventScroll: true });
      return;
    }
    editDestination();
  }

  const openSearchEditor = useCallback(() => {
    if (window.matchMedia(mobileDestinationQuery).matches) {
      editDestination();
      return;
    }
    warmQuickChoices();
    setEditorExpanded(true);
    window.requestAnimationFrame(() => searchLayoutRef.current?.focus({ preventScroll: true }));
  }, [editDestination]);

  useLayoutEffect(() => {
    // Standalone header search has no in-page editor to delegate to.
    if (onEditorClose && window.matchMedia(mobileDestinationQuery).matches) editDestination();
  }, [editDestination, onEditorClose]);

  const leaveDestination = useCallback(() => {
    locationInputRef.current?.blur();
    nearbyRequestRef.current += 1;
    setLocating(false);
    setActiveSuggestion(null);
    setLocationQuery("");
    setLocationStatus("");
    setEditingMobileDestination(false);
    setActiveStep(null);
  }, []);

  useLayoutEffect(() => {
    const surface = searchSurfaceRef.current;
    if (!editingMobileDestination || !surface) return;
    const breakpoint = window.matchMedia(mobileDestinationQuery);
    const viewport = window.visualViewport;
    if (!breakpoint.matches) {
      setEditingMobileDestination(false);
      return;
    }
    let width = window.innerWidth;
    let fullHeight = Math.max(window.innerHeight, viewport?.height ?? 0);
    const syncViewport = () => {
      const height = viewport?.height ?? window.innerHeight;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        fullHeight = Math.max(window.innerHeight, height);
      } else {
        fullHeight = Math.max(fullHeight, height);
      }
      surface.style.setProperty("--destination-top", `${Math.max(0, viewport?.offsetTop ?? 0)}px`);
      surface.style.setProperty("--destination-height", `${height}px`);
      surface.toggleAttribute("data-mobile-keyboard", fullHeight - height > 100);
    };
    const syncBreakpoint = () => {
      if (!breakpoint.matches) setEditingMobileDestination(false);
      else syncViewport();
    };
    if (typeof surface.showPopover === "function") {
      surface.setAttribute("popover", "manual");
      surface.showPopover();
    }
    syncViewport();
    const initialFocus = focusDestinationOnOpen.current
      ? locationInputRef.current
      : surface.querySelector<HTMLButtonElement>(".inline-search__mobile-close");
    focusDestinationOnOpen.current = false;
    initialFocus?.focus({ preventScroll: true });
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    breakpoint.addEventListener("change", syncBreakpoint);
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      breakpoint.removeEventListener("change", syncBreakpoint);
      if (typeof surface.hidePopover === "function" && surface.matches(":popover-open")) surface.hidePopover();
      surface.removeAttribute("popover");
      surface.removeAttribute("data-mobile-keyboard");
      surface.style.removeProperty("--destination-top");
      surface.style.removeProperty("--destination-height");
    };
  }, [editingMobileDestination]);

  useEffect(() => {
    const browser = window as SearchLocationWindow;
    const intent = browser.__viiEarlySearchLocation;
    const input = locationInputRef.current;
    if (!intent || (intent.button !== input && intent.button !== mobileLocationTriggerRef.current)) return;
    delete browser.__viiEarlySearchLocation;
    if (intent.url !== location.pathname + location.search || Date.now() - intent.at >= 15_000) return;
    handledLocationIntent.current = intent.event;
    if (intent.button === input && input.value !== input.defaultValue) setLocationQuery(input.value);
    if (homePreview && intent.button === mobileLocationTriggerRef.current && window.matchMedia(mobileDestinationQuery).matches) {
      focusDestinationOnOpen.current = true;
    }
    editDestination();
  }, [editDestination, homePreview, pathname]);
  useEffect(() => {
    if (!isHourly) return;
    const replay = () => {
      const browser = window as HourlyPriceWindow;
      const intent = browser.__viiEarlyHourlyPrice;
      const button = document.getElementById(priceOptionsId);
      if (!intent || intent.id !== priceOptionsId || !button) return;
      delete browser.__viiEarlyHourlyPrice;
      if (intent.url !== location.pathname + location.search || Date.now() - intent.at >= 15_000) return;
      handledPriceIntent.current = intent.event;
      openEditor("price");
    };
    window.addEventListener("vii:hourly-price-intent", replay);
    replay();
    return () => window.removeEventListener("vii:hourly-price-intent", replay);
  }, [isHourly, openEditor, pathname, priceOptionsId]);
  useEffect(() => {
    if (handledEditSearchRef.current || mode !== "vacation") return;
    if (new URLSearchParams(window.location.search).get("editSearch") !== "dates") return;
    handledEditSearchRef.current = true;
    openEditor("dates");
  }, [mode, openEditor]);
  useEffect(() => {
    if (openDatesRequest && mode === "vacation") openEditor("dates");
  }, [openDatesRequest, mode, openEditor]);
  useEffect(() => {
    if (openLocationRequest) editDestination();
  }, [openLocationRequest, editDestination]);
  const dateSummaryParams = {
    get: (name: string) => mode === "spa" && name === "date" ? spaDate.date
      : mode === "events" && name === "from" ? eventDateRange.from
      : mode === "events" && name === "to" ? eventDateRange.to
      : mode === "vacation" && name === "from" ? vacationDateRange.from
      : mode === "vacation" && name === "till" ? vacationDateRange.till
      : null,
  };
  const dateOverride = mode === "vacation" && vacationFlexibleSearch
    ? flexibleDateLabel(vacationFlexibleSearch, dateDisplayLanguage)
    : mode === "spa" && spaDate.withoutDate ? searchDateSummaryCopy[dateDisplayLanguage].withoutDate : null;
  const visibleDates = dateOverride ?? dateLabelFromSearch(dateSummaryParams, mode, dateDisplayLanguage);
  const compactDates = dateOverride ?? dateLabelFromSearch(dateSummaryParams, mode, dateDisplayLanguage, "short");

  const restoreCommittedSearchState = useCallback((clear = false, recent?: RecentSearch) => {
    clearedSearchRef.current = clear;
    const recentUrl = recent ? new URL(recent.href, "https://vii.invalid") : null;
    const stateMode = recent?.mode ?? routeMode;
    const committedParams = recentUrl?.searchParams ?? new URLSearchParams(clear ? "" : searchParamsKey);
    const requestedLocation = committedParams.get("location");
    const committedLocation = recent ? recent.location : requestedLocation
      ? (isWholeCountrySelection(requestedLocation) ? "כל הארץ" : requestedLocation)
      : (!clear && initialLocation) || "כל הארץ";
    const committedStay = stateMode === "vacation" ? vacationStayFromSearch(committedParams, activeRouteLanguage(language)) : null;
    const committedVacationRange = { from: committedStay?.from || null, till: committedStay?.till || null };
    const committedFlexibleSearch = stateMode === "vacation" ? flexibleSearchFromParams(committedParams) : null;
    const committedEventRange = { from: stateMode === "events" ? committedParams.get("from") : null, to: stateMode === "events" ? committedParams.get("to") : null };
    const committedSpaDate = { date: stateMode === "spa" ? committedParams.get("date") : null, withoutDate: stateMode === "spa" && committedParams.get("withoutDate") === "1" };
    const inheritDefaults = !clear && !recent;
    const committedParty = stateMode === "vacation" ? initialVacationParty(committedParams, Number(committedParams.get("guests")) || (inheritDefaults && initialGuests) || 2) : initialVacationParty(new URLSearchParams(), 2);
    nearbySelectionRef.current = !clear && nearbyDefaultSort(recentUrl?.pathname ?? pathname, committedParams.get("sort")) === "nearest";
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
    setSpaAudience(parseSpaAudience(committedParams.get("spaFor") || (inheritDefaults && initialSpaAudience) || null));
    setGuests(stateMode === "events" ? Number(committedParams.get("guests")) || (inheritDefaults && initialGuests) || 0 : 0);
    setVacationParty(committedParty);
    const committedMaximumPrice = stateMode === "hourly" ? normalizeHourlyPrice(committedParams.get("maxPrice")) : 0;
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

  const closeEditor = useCallback(() => {
    searchNavigationOrigin.current = null;
    nearbyRequestRef.current += 1;
    setLocating(false);
    setDraftMode(null);
    setActiveStep(null);
    setEditingMobileDestination(false);
    setEditorExpanded(false);
    setLocationQuery("");
    setLocationStatus("");
    setActiveSuggestion(null);
    onEditorClose?.();
  }, [onEditorClose]);

  const cancelEditor = useCallback(() => {
    restoreCommittedSearchState();
    closeEditor();
  }, [closeEditor, restoreCommittedSearchState]);

  useLayoutEffect(() => {
    const target = headerTargets?.summary;
    const button = target?.closest("button");
    if (!target || !button) return;
    const toggle = (event: Event) => {
      event.preventDefault();
      if (editorExpanded) cancelEditor();
      else openSearchEditor();
    };
    button.setAttribute("aria-expanded", String(editorExpanded));
    target.addEventListener(OPEN_RESULT_SEARCH, toggle);
    return () => {
      button.setAttribute("aria-expanded", "false");
      target.removeEventListener(OPEN_RESULT_SEARCH, toggle);
    };
  }, [cancelEditor, editorExpanded, headerTargets, openSearchEditor]);

  useEffect(() => {
    const origin = searchNavigationOrigin.current;
    if (origin !== null && origin !== location.pathname + location.search) closeEditor();
  }, [pathname, searchParamsKey, closeEditor]);

  function clearSearch() {
    nearbyRequestRef.current += 1;
    setLocating(false);
    restoreCommittedSearchState(true);
    setLocationQuery("");
    setLocationStatus("");
    setActiveSuggestion(null);
    locationInputRef.current?.blur();
    setActiveStep(editingMobileDestination ? "location" : null);
    if (editingMobileDestination) searchSurfaceRef.current?.querySelector<HTMLButtonElement>(".inline-search__mobile-close")?.focus({ preventScroll: true });
  }

  function selectEditorWorld(world: SearchMode) {
    if (world === mode) return;
    nearbyRequestRef.current += 1;
    setLocating(false);
    setDraftMode(world === routeMode ? null : world);
    setShowHistory(false);
    setLocationQuery("");
    setLocationStatus("");
    setActiveSuggestion(null);
    openEditor("location");
  }

  function selectRecentSearch(entry: RecentSearch) {
    selectEditorWorld(entry.mode);
    restoreCommittedSearchState(false, entry);
    setLocationStatus("");
    const next = entry.mode === "hourly" ? "price" : "dates";
    openEditor(next);
    focusStep(next);
  }

  const closeDatePicker = useCallback(() => {
    setActiveStep(step => step === "dates" ? null : step);
  }, []);

  useEffect(() => {
    restoreCommittedSearchState();
  }, [restoreCommittedSearchState]);

  useEffect(() => {
    if (!activeStep && !((compactResults || homePreview) && editorExpanded) && !onEditorClose) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || searchSurfaceRef.current?.contains(target) || headerTargets?.summary.closest("button")?.contains(target)) return;
      if (onEditorClose && target instanceof Element && target.closest("[data-vii-header-search]")) return;
      if (compactResults || onEditorClose) cancelEditor();
      else if (activeStep === "location") leaveDestination();
      else if (homePreview && !activeStep) closeEditor();
      else {
        setActiveStep(null);
        setActiveSuggestion(null);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [activeStep, cancelEditor, closeEditor, compactResults, editorExpanded, headerTargets, homePreview, leaveDestination, onEditorClose]);

  function search() {
    if (hasLocationQuery || isSearchingRef.current) return;
    isSearchingRef.current = true;
    setIsSearching(true);
    const keepRouteFilters = !clearedSearchRef.current && mode === routeMode;
    const retainedParams = new URLSearchParams(keepRouteFilters ? searchParamsKey : "");
    const selectedVacationType = keepRouteFilters ? vacationType : undefined;
    const selectedSpaFeatures = keepRouteFilters ? initialSpaFeatures : [];
    const selectedLocation = locationValueRef.current;
    const fallbackPath = keepRouteFilters && !selectedVacationType && selectedLocation === initialLocation ? basePath : undefined;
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
        if (selectedEventGuests > 0 || selectedEventDateRange.from) params.set("guests", String(selectedEventGuests || 20));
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
      nearbyDestination.searchParams.delete("location");
      if (mode === "vacation" && nearbyDestination.searchParams.get("guests") === "2") nearbyDestination.searchParams.delete("guests");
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
        closeEditor();
        reportSearch();
        document.querySelector<HTMLElement>("[data-search-results], .results-heading, .search-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
        searchTimeout.current = window.setTimeout(finishSearch, 240);
        return;
      }
      if (mode === "spa" || mode === "events" || mode === "hourly") {
        const mountedResults = document.querySelector<HTMLElement>(`main [data-vii-${mode === "spa" ? "spa-calendar" : mode + "-search"}-results]`);
        const currentUrl = new URL(current + (window.location.hash || ""), window.location.origin);
        const targetUrl = new URL(target, window.location.origin);
        const localUpdate = mode === "spa" ? isSpaDateOnlyNavigation(currentUrl, targetUrl)
          : canUpdateWorldSearchLocally(currentUrl, targetUrl, mode);
        if (mountedResults && localUpdate) {
          window.history.pushState(window.history.state, "", target);
          closeEditor();
          reportSearch();
          window.requestAnimationFrame(() => {
            if (!mountedResults.isConnected || window.location.pathname + window.location.search !== target) return;
            mountedResults.focus({ preventScroll: true });
            mountedResults.scrollIntoView({ block: "start" });
          });
          finishSearch();
          return;
        }
      }
      // Keep search transitions inside the app router. A document-level
      // navigation reloads the header, locale runtime, styles and route data,
      // which made every search feel like a cold page load.
      searchNavigationOrigin.current = current;
      searchTimeout.current = window.setTimeout(finishSearch, NAVIGATION_RECOVERY_DELAY_MS);
      window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href: target, retry: "manual" } }));
      if (mode === "vacation") {
        // Preloading is optional. Let the destination load its own data if it fails.
        void Promise.resolve().then(() => {
          const params = new URL(target, window.location.origin).searchParams;
          startExactVacationDiscovery(params, language);
          startVacationHolidayMatch(params, language);
          return fetchPublishedSearchCatalog("vacations");
        }).catch(() => {});
      }
      router.push(target);
      reportSearch();
    } catch {
      searchNavigationOrigin.current = null;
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
    setActiveStep(null);
    focusSearchSubmit();
  }

  function selectSpaAudience(audience: SpaAudience | null) {
    setSpaAudience(audience);
    saveGuests();
  }

  function advanceSearchToGuests() {
    openEditor("guests", true);
    focusStep("guests", true);
  }

  function clearDestination() {
    nearbyRequestRef.current += 1;
    nearbySelectionRef.current = false;
    locationValueRef.current = "כל הארץ";
    setLocating(false);
    setNearbySelection(false);
    setLocationValue("כל הארץ");
    setLocationQuery("");
    setShowHistory(false);
    setLocationStatus("");
    setActiveSuggestion(null);
    if (focusedDestination || hasLocationQuery) locationInputRef.current?.focus({ preventScroll: true });
  }

  function clearDates() {
    const vacation = { from: null, till: null };
    const event = { from: null, to: null };
    const spa = { date: null, withoutDate: false };
    vacationDateRangeRef.current = vacation;
    vacationFlexibleSearchRef.current = null;
    eventDateRangeRef.current = event;
    spaDateRef.current = spa;
    setVacationDateRange(vacation);
    setVacationFlexibleSearch(null);
    setEventDateRange(event);
    setSpaDate(spa);
    setDatePickerRevision(revision => revision + 1);
    if (!calendarOpen) focusStep("dates");
  }

  function clearGuests() {
    const party = initialVacationParty(new URLSearchParams(), 2);
    vacationPartyRef.current = party;
    setVacationParty(party);
    setGuests(0);
    setSpaAudience(null);
    focusStep("guests");
  }

  function submitSearch() {
    if (hasLocationQuery || calendarOpen) return;
    search();
  }

  function focusStep(step: SearchStep, advancing = false) {
    window.requestAnimationFrame(() => {
      const layout = searchLayoutRef.current;
      if (advancing && layout?.dataset.searchStep !== step) return;
      const field = layout?.querySelector<HTMLElement>(`[data-search-field="${step}"]`);
      field?.focus({ preventScroll: true });
      if (field && window.matchMedia(mobileDestinationQuery).matches) {
        // Let Safari finish resizing when the destination keyboard is still closing.
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
        const viewportTop = window.visualViewport?.offsetTop ?? 0;
        const fieldBounds = field.getBoundingClientRect();
        const panelBounds = layout?.querySelector(`.inline-search__panel[data-step="${step}"]`)?.getBoundingClientRect();
        const startPanel = step !== "location" && !!panelBounds
          && panelBounds.top + Math.min(170, panelBounds.height) > viewportTop + viewportHeight - 18;
        if (advancing && !startPanel && fieldBounds.top >= viewportTop && fieldBounds.bottom <= viewportTop + viewportHeight) return;
        const keyboardClosing = viewportHeight < window.innerHeight * 0.8;
        const smooth = advancing && !keyboardClosing && window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
        field.scrollIntoView({ block: startPanel ? "start" : "nearest", behavior: smooth ? "smooth" : "instant" });
      }
    });
  }

  function focusSearchSubmit() {
    window.requestAnimationFrame(() => searchSurfaceRef.current?.querySelector<HTMLButtonElement>(".inline-search__submit")?.focus({ preventScroll: true }));
  }

  function chooseLocation(place: string, nearest = false) {
    nearbySelectionRef.current = nearest;
    setNearbySelection(nearest);
    const selectedLocation = canonicalSearchLocation(place);
    locationValueRef.current = selectedLocation;
    setLocationValue(selectedLocation);
    setLocationQuery("");
    setLocationStatus("");
    setActiveSuggestion(null);
    const next = isHourly ? "price" : "dates";
    openEditor(next, true);
    focusStep(next, true);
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
  const catalogGeography = useMemo(() => ({
    areas: placeInventory.map(place => place.area).filter(Boolean),
    locations: placeInventory.map(place => place.location).filter(Boolean),
  }), [placeInventory]);
  const destinations = useMemo(() => locationOpen
    ? destinationInventory(managedGeography, uniqueSearchLocations([...destinationOptions, ...vacationLocationGroups.flatMap(group => [...group.options]), ...catalogGeography.areas]), catalogGeography.locations)
    : [], [locationOpen, catalogGeography, managedGeography, destinationOptions]);
  const matchingLocations = matchingDestinations(destinations, locationQuery, translate);
  const visibleNamedPlaces = useMemo(() => matchingNamedPlaces(placeInventory, locationQuery, Math.max(3, DESTINATION_PAGE_SIZE - matchingLocations.length), translate), [placeInventory, locationQuery, matchingLocations.length, translate]);
  const visibleDestinations = matchingLocations.slice(0, DESTINATION_PAGE_SIZE - visibleNamedPlaces.length);
  const suggestionIds = [
    ...visibleDestinations.map(place => `${suggestionsId}-destination-${destinationOptionKey(place)}`),
    ...visibleNamedPlaces.map(place => `${suggestionsId}-place-${place.id}`),
  ];
  const focusedSuggestion = activeSuggestion && suggestionIds.includes(activeSuggestion) ? activeSuggestion : undefined;

  function handleLocationKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || showHistory) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (locationOpen && focusedSuggestion) document.getElementById(focusedSuggestion)?.click();
      else if (!hasLocationQuery && !locationOpen) openEditor("location");
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    if (!locationOpen) {
      event.preventDefault();
      openEditor("location");
      return;
    }
    if (!suggestionIds.length) return;
    event.preventDefault();
    const current = focusedSuggestion ? suggestionIds.indexOf(focusedSuggestion) : -1;
    const next = event.key === "ArrowDown" ? (current + 1) % suggestionIds.length : current <= 0 ? suggestionIds.length - 1 : current - 1;
    setActiveSuggestion(suggestionIds[next]);
    document.getElementById(suggestionIds[next])?.scrollIntoView({ block: "nearest" });
  }

  function dismissFromKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (editingMobileDestination && event.key === "Tab") {
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), summary'
      )].filter(control => control.tabIndex >= 0 && control.getClientRects().length);
      const first = controls[0];
      const last = controls.at(-1);
      if (first && last && (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (locationOpen && showHistory) {
      event.preventDefault();
      setShowHistory(false);
      historyButtonRef.current?.focus({ preventScroll: true });
      return;
    }
    if (editingMobileDestination) {
      event.preventDefault();
      dismissSearch();
      return;
    }
    if (activeStep) {
      event.preventDefault();
      if (activeStep === "location") leaveDestination();
      else {
        setActiveStep(null);
        setActiveSuggestion(null);
        setLocationQuery("");
      }
      focusStep(activeStep);
    } else if (compactResults || onEditorClose || (homePreview && editorExpanded)) {
      event.preventDefault();
      dismissSearch();
    }
  }

  function dismissSearch() {
    if (compactResults || onEditorClose) {
      cancelEditor();
      headerTargets?.summary.closest("button")?.focus({ preventScroll: true });
    } else {
      if (editingMobileDestination) cancelEditor();
      else closeEditor();
      window.requestAnimationFrame(() => {
        const trigger = mobileLocationTriggerRef.current;
        if (trigger?.getClientRects().length) trigger.focus({ preventScroll: true });
        else searchLayoutRef.current?.focus({ preventScroll: true });
      });
    }
  }

  const publishedQuickChoices = managedQuickChoices
    || (locationOpen ? (getDocumentQuickChoices() || peekFreshDiscoveryJson<PublishedQuickChoices>(quickChoicesUrl, quickChoicesScope))?.worlds : null);
  const quickChoices = publishedQuickChoices?.[mode] || [];
  const moreDestinations = !quickExpanded && quickChoices.length > initialQuickDestinationCount && <button type="button" className="inline-search__quick-toggle" aria-controls={extraDestinationsId}
    onClick={() => {
      setQuickExpanded(true);
      window.requestAnimationFrame(() => {
        const viewport = resultsRef.current;
        const firstAdded = firstAddedDestinationRef.current;
        if (!firstAdded || !viewport) return;
        firstAdded.focus({ preventScroll: true });
        const row = firstAdded.getBoundingClientRect();
        const list = viewport.getBoundingClientRect();
        if (row.bottom > list.bottom || row.top < list.top) viewport.scrollTop += row.top - list.top;
      });
    }}>
    {pickerCopy.moreDestinations}<ChevronDown aria-hidden="true" />
  </button>;
  const quickOption = (choice: QuickChoice, index: number) => {
    const place = builtInQuickDestination(choice.id);
    const nearby = choice.id === "nearby" && !choice.href;
    const label = choice.label === "קרוב אליי" ? pickerCopy.nearby : translate(choice.label);
    const selected = !choice.href && (nearby ? nearbySelection : !nearbySelection && canonicalSearchLocation(place) === locationValue);
    const level = place ? fallbackDestinationLevel(place) : undefined;
    const content = <><QuickChoiceIcon name={choice.icon} /><span>{label}</span>{selected && <Check className="inline-search__destination-selected" aria-hidden="true" />}</>;
    const ref = index === initialQuickDestinationCount ? (node: HTMLElement | null) => { firstAddedDestinationRef.current = node; } : undefined;
    if (choice.href.startsWith("/")) return <Link key={choice.id} ref={ref} className="inline-search__option"
      href={localizedPath(choice.href, language)} prefetch={false}>{content}</Link>;
    if (choice.href) return <a key={choice.id} ref={ref} className="inline-search__option" href={choice.href}>{content}</a>;
    return <button type="button" key={choice.id} ref={ref} className="inline-search__option"
      data-destination-level={level} aria-pressed={selected} disabled={nearby && locating}
      onPointerDown={nearby ? event => { nearbyPointerStarted.current = event.isTrusted && event.isPrimary && event.button === 0 ? event.timeStamp : null; } : undefined}
      onPointerCancel={nearby ? () => { nearbyPointerStarted.current = null; } : undefined}
      onClick={event => {
        if (place) { chooseLocation(place); return; }
        if (nearby) {
          const startedHere = nearbyPointerStarted.current;
          nearbyPointerStarted.current = null;
          if (event.isTrusted && (event.detail === 0 || (startedHere !== null && event.timeStamp - startedHere < 2500))) void chooseNearbyLocation();
        }
      }}>
      {content}
    </button>;
  };
  const visibleRecent = recentSearches.filter(({ mode: world }) => enabled(world));
  function toggleHistory() {
    if (!showHistory && locating) {
      nearbyRequestRef.current += 1;
      setLocating(false);
      setLocationStatus("");
    }
    if (!showHistory) setHistoryLimit(RECENT_SEARCH_PAGE_SIZE);
    setActiveSuggestion(null);
    historyButtonRef.current?.focus({ preventScroll: true });
    setShowHistory(value => !value);
  }
  function showMoreHistory() {
    setHistoryLimit(historyLimit + RECENT_SEARCH_PAGE_SIZE);
    window.requestAnimationFrame(() => {
      resultsRef.current?.querySelectorAll<HTMLButtonElement>("[data-search-history-entry]")[historyLimit]?.focus();
    });
  }
  const recentWorldLabels = { vacation: "נופש", events: "אירועים", spa: "ספא", hourly: "חדרים לפי שעה" };
  const destinationKinds = { city: pickerCopy.city, country: pickerCopy.country, district: pickerCopy.region, area: pickerCopy.subregion };

  const datePicker = (
    <DatePickerContext.Provider key={datePickerRevision} value={closeDatePicker}>
      <div hidden={!calendarOpen} data-date-picker-container>
        {calendarOpen && (mode === "events" ? <EventDatePicker
          open={calendarOpen} embedded advanceOnSelection scrollMonths={editingMobileDestination} initialRange={eventDateRange} onClose={closeDatePicker}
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
          open={calendarOpen} embedded advanceOnSelection scrollMonths={editingMobileDestination} initialSelection={spaDate} onClose={closeDatePicker}
          onSkip={() => {
            const selection = { date: null, withoutDate: true };
            spaDateRef.current = selection;
            setSpaDate(selection);
            advanceSearchToGuests();
          }}
          onConfirm={({ date, withoutDate }) => {
            if (date && document.querySelector("main [data-vii-spa-calendar-results]")) warmSpaSearchDate(date);
            const selection = { date, withoutDate };
            spaDateRef.current = selection;
            setSpaDate(selection);
            advanceSearchToGuests();
          }}
        /> : !isHourly ? <CalendarDemo
          mode="home" open={calendarOpen} embedded advanceOnSelection scrollMonths={editingMobileDestination} initialSearch={{ ...vacationDateRange, flexible: vacationFlexibleSearch }}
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

  const locationPanel = locationOpen && <div className="inline-search__destination-panel" role="region" aria-label={translate("חיפוש יעד")}>
    <div className="inline-search__destination-toolbar">
      {(showHistory || (!hasLocationQuery && quickChoices.length > 0)) && <h3>{showHistory ? pickerCopy.recent : pickerCopy.quick}</h3>}
      {visibleRecent.length > 0 && <button type="button" ref={historyButtonRef} className="inline-search__history-toggle"
        aria-controls={destinationContentId} aria-expanded={showHistory}
        aria-label={showHistory ? pickerCopy.backToDestinations : undefined} onClick={toggleHistory}>
        {!showHistory && pickerCopy.history}
        <span className="inline-search__history-icon">{showHistory ? <X aria-hidden="true" /> : <History aria-hidden="true" />}</span>
      </button>}
    </div>
    <div id={destinationContentId} className="inline-search__destination-scroll" ref={resultsRef} data-overlayscrollbars-initialize>
          {showHistory ? (
            <section className="inline-search__history-list" aria-label={pickerCopy.recent}>
              {visibleRecent.slice(0, historyLimit).map(entry => {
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
                const recentMaxPrice = params.get("maxPrice");
                return <button key={entry.href} type="button" className="inline-search__option" data-search-history-entry onClick={() => selectRecentSearch(entry)}>
                  <History aria-hidden="true" />
                  <span><strong>{nearby ? pickerCopy.nearby : translate(entry.location)}</strong><small>{details.map(detail => <span key={detail}><bdi>{detail}</bdi></span>)}{Number(recentMaxPrice) > 0 && <span><CurrencyText text={`₪ ${recentMaxPrice}`} /></span>}</small></span>
                </button>;
              })}
              {visibleRecent.length > historyLimit && <button type="button" className="inline-search__quick-toggle inline-search__history-more" onClick={showMoreHistory}>
                {pickerCopy.moreHistory}<ChevronDown aria-hidden="true" />
              </button>}
            </section>
          ) : hasLocationQuery ? (
            <>
              {placeInventoryLoading && visibleDestinations.length === 0 ? <p role="status">{translate("מחפשים מקומות...")}</p> : null}
              <div id={suggestionsId} role="listbox" aria-label={translate("חיפוש יעד")} className="inline-search__matches">
              {visibleDestinations.map((place) => {
                const key = destinationOptionKey(place);
                const optionId = `${suggestionsId}-destination-${key}`;
                return <button type="button" role="option" id={optionId} tabIndex={-1} key={key} className="inline-search__option" data-destination-level={place.level} aria-selected={activeSuggestion === optionId} onClick={() => chooseLocation(place.value)}>
                  <QuickChoiceIcon name={place.level} /><span><strong>{translate(place.value)}</strong><small>{destinationKinds[place.level]}</small></span>
                </button>;
              })}
              {visibleNamedPlaces.map((place) => {
                const placeLabel = { he: "מקום", en: "Place", ru: "Место", fr: "Lieu" }[language];
                const name = localizedBusinessText(place.name, language, translate, latinBusinessAlias(place.name) || placeLabel);
                const kind = localizedBusinessText(place.kind, language, translate, placeLabel);
                const location = localizedBusinessText(place.location, language, translate, latinBusinessAlias(place.location) || ({ he: "ישראל", en: "Israel", ru: "Израиль", fr: "Israël" }[language]));
                const placeHref = localizedPath(place.href, language);
                const optionId = `${suggestionsId}-place-${place.id}`;
                return <Link key={`${mode}-${place.id}`} role="option" id={optionId} tabIndex={-1} aria-selected={activeSuggestion === optionId} className="inline-search__option" href={placeHref} prefetch={false} target="_blank" rel="noopener noreferrer" onClick={event => openPlaceInSameTabOnMobile(event, placeHref)}>
                  <PlaceIcon /><span><strong>{name}</strong><small>{kind} · {location}</small></span>
                </Link>;
              })}
              </div>
              {placeInventoryError && <div className="inline-search__lookup-error"><p role="alert">{translate("לא ניתן לטעון את המקומות כרגע.")}</p><button className="inline-search__quick-toggle" type="button" onClick={() => setPlaceInventoryRetry(attempt => attempt + 1)}>{translate("ניסיון חוזר")}</button></div>}
              {!placeInventoryLoading && !placeInventoryError && visibleDestinations.length === 0 && visibleNamedPlaces.length === 0 ? <p>{translate("לא מצאנו יעד או מקום מתאים.")}</p> : null}
            </>
          ) : (
            <div className="inline-search__discovery">
              <section className="inline-search__destination-group">
                {locationStatus && <p role="status">{translate(locationStatus)}</p>}
                {!publishedQuickChoices && !quickChoicesError && <p role="status" aria-label={pickerCopy.quick}>{pickerCopy.loadingQuick}</p>}
                {quickChoicesError && <div className="inline-search__lookup-error"><p role="alert">{pickerCopy.quickUnavailable}</p><button type="button" className="inline-search__quick-toggle" onClick={() => setQuickRetry(value => value + 1)}>{translate("ניסיון חוזר")}</button></div>}
                <div id={extraDestinationsId}>
                  {(quickExpanded ? quickChoices : quickChoices.slice(0, initialQuickDestinationCount)).map(quickOption)}
                </div>
                {!focusedDestination && moreDestinations}
              </section>
            </div>
          )}
    </div>
    {focusedDestination && !showHistory && !hasLocationQuery && moreDestinations}
  </div>;

  const pricePanel = priceOpen && <div id={`options-${priceOptionsId}`} className="search-popover search-price-list" role="group" aria-label={translate("מחיר לשעתיים עד")}>
            {HOURLY_PRICE_OPTIONS.map((price) => <button type="button" key={price} className={price === maximumPrice ? "selected" : ""} aria-pressed={price === maximumPrice} onClick={() => {
              maximumPriceRef.current = price;
              setMaximumPrice(price);
              setActiveStep(null);
              focusSearchSubmit();
            }}><span><CurrencyText text={price ? `עד ₪ ${price}` : "ללא הגבלת מחיר"} /></span>{price === maximumPrice && <Check aria-hidden="true" />}</button>)}
          </div>;

  const guestPanel = guestOpen && (mode === "spa"
            ? <div className="spa-audience-picker" role="group" aria-label={translate(peopleLabel)}>
                <div className="spa-audience-picker__header">
                  <button type="button" className="calendar-date-stage__skip" onClick={() => selectSpaAudience(null)}>{inlineSearchDateCopy[language].skip}</button>
                </div>
                <div className="spa-audience-picker__options">
                  {SPA_AUDIENCES.map(({ id, label, description, Icon }) => (
                    <button type="button" key={id} className={spaAudience === id ? "spa-audience-picker__option selected" : "spa-audience-picker__option"} aria-pressed={spaAudience === id} onClick={() => selectSpaAudience(id)}>
                      <Icon className="spa-audience-picker__icon" aria-hidden="true" />
                      <span className="spa-audience-picker__copy">
                        <strong>{translate(label)}</strong>
                        <small>{translate(description)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            : mode === "vacation"
              ? <div className="search-popover vacation-party-picker" aria-label="בחירת הרכב אורחים וחדרים">
                  <div className="vacation-party-picker__rows">
                    {VACATION_PARTY_ROWS.map((row) => <div className="vacation-party-row" key={row.id}>
                      <span><strong>{row.label}</strong>{row.description && <small>{row.description}</small>}</span>
                      <div className="vacation-party-counter" aria-label={row.label}>
                        <button type="button" disabled={vacationParty[row.id] <= row.minimum} onClick={() => changeVacationParty(row.id, -1)} aria-label={`הפחתת ${row.label}`}>−</button>
                        <b aria-live="polite">{vacationParty[row.id]}</b>
                        <button type="button" disabled={vacationParty[row.id] >= row.maximum} onClick={() => changeVacationParty(row.id, 1)} aria-label={`הוספת ${row.label}`}>+</button>
                      </div>
                    </div>)}
                  </div>
                  <button type="button" className="popover-done inline-search__save-party" onClick={saveGuests}>{translate("שמירת ההרכב")}</button>
                </div>
              : <div className="search-popover guest-picker" role="group" aria-label={translate(peopleLabel)}>
                  <div className="inline-search__event-party">
                    <div className="vacation-party-counter">
                      <button type="button" disabled={guests <= 0} onClick={() => setGuests((value) => Math.max(0, value - 5))} aria-label={translate("הפחתת משתתפים")}>−</button>
                      <label className="guest-picker__number"><input type="number" inputMode="numeric" min="0" max="1000" step="5" value={guests || ""} placeholder="0" aria-label={translate("כמות משתתפים")} onChange={(event) => { const value = Number(event.target.value); setGuests(Number.isFinite(value) ? Math.min(1000, Math.max(0, Math.round(value))) : 0); }} /></label>
                      <button type="button" disabled={guests >= 1000} onClick={() => setGuests((value) => Math.min(1000, value + 5))} aria-label={translate("הוספת משתתפים")}>+</button>
                    </div>
                  </div>
                  <button type="button" className="popover-done inline-search__save-party" onClick={saveGuests}>{translate("סיום")}</button>
                </div>);

  const headerEditor = compactResults || Boolean(onEditorClose);
  const locationLabel = mode === "events" ? "אזור או מקום" : isHourly ? "עיר או אזור" : "לאן נוסעים";
  const dateLabel = mode === "events" ? "מתי האירוע?" : mode === "spa" ? "מתי מגיעים?" : "מתי יוצאים";
  const clearLabels = {
    he: { destination: "ניקוי יעד", dates: "ניקוי תאריכים", guests: "איפוס הרכב", price: "ניקוי מחיר" },
    en: { destination: "Clear destination", dates: "Clear dates", guests: "Reset guests", price: "Clear price" },
    ru: { destination: "Сбросить направление", dates: "Очистить даты", guests: "Сбросить гостей", price: "Сбросить цену" },
    fr: { destination: "Effacer la destination", dates: "Effacer les dates", guests: "Réinitialiser les voyageurs", price: "Effacer le prix" },
  }[language];
  const clearField = (label: string, onClick: () => void) =>
    <button type="button" className="inline-search__clear" aria-label={label} onClick={onClick}><X aria-hidden="true" /></button>;
  const hasDates = mode === "vacation" ? Boolean(vacationDateRange.from || vacationFlexibleSearch)
    : mode === "events" ? Boolean(eventDateRange.from) : Boolean(spaDate.date || spaDate.withoutDate);
  const showDateSummary = !calendarOpen || (visibleDates !== defaultDateLabel(mode, dateDisplayLanguage) && !(mode === "spa" && spaDate.withoutDate));
  const hasParty = mode === "vacation" ? vacationParty.adults !== 2 || vacationParty.children > 0 || vacationParty.infants > 0 || vacationParty.pets > 0 || vacationParty.rooms > 1
    : mode === "spa" ? spaAudience !== null : guests > 0;
  const editorLabel = translate(mode === "events" ? "חיפוש מקום לאירוע" : mode === "spa" ? "חיפוש מתחם ספא" : isHourly ? "חיפוש חדרים לפי שעה" : "חיפוש חופשה");
  const closeLabel = { he: "סגירת החיפוש", en: "Close search", ru: "Закрыть поиск", fr: "Fermer la recherche" }[language];
  const keepsHeaderDestinationVisible = focusedDestination && headerEditor && !isWholeCountrySelection(displayedLocation);
  const locationPlaceholder = locationOpen && !keepsHeaderDestinationVisible ? "הקלידו עיר, אזור או שם מקום" : displayedLocation;
  const locationField = (
          <div className="inline-search__field inline-search__location" data-open={locationOpen || undefined}>
            {!focusedDestination && <button ref={mobileLocationTriggerRef} type="button" data-vii-search-location className="inline-search__destination-trigger" aria-haspopup="dialog" onClick={(event) => activateDestination(event.nativeEvent)}><PinIcon /><span><small>{translate(locationLabel)}</small><strong>{translate(displayedLocation)}</strong></span></button>}
            <label htmlFor={`destination-${id}`}>
              {focusedDestination ? <SearchIcon /> : <PinIcon />}
              <span>
                <small className={focusedDestination ? "sr-only" : undefined}>{translate(locationLabel)}</small>
              <input ref={locationInputRef} id={`destination-${id}`} data-vii-search-location data-search-field="location" type="text" role="combobox" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" aria-autocomplete="list" aria-expanded={showLocationMatches} aria-controls={showLocationMatches ? suggestionsId : undefined} aria-activedescendant={showLocationMatches ? focusedSuggestion : undefined} value={locationOpen || hasLocationQuery ? locationQuery : translate(displayedLocation)} placeholder={translate(locationPlaceholder)}
                onClick={(event) => activateDestination(event.nativeEvent)}
                onChange={(event) => {
                  if (locating) {
                    nearbyRequestRef.current += 1;
                    setLocating(false);
                    setLocationStatus("");
                  }
                  setLocationQuery(event.target.value);
                  setShowHistory(false);
                  setActiveSuggestion(null);
                  editDestination();
                }}
                onFocus={(event) => {
                  if (!locationOpen && !hasLocationQuery) event.currentTarget.select();
                }}
                onKeyDown={handleLocationKeys} />
              </span>
            </label>
            {(hasLocationQuery || nearbySelection || !isWholeCountrySelection(locationValue)) && clearField(locationOpen && hasLocationQuery ? pickerCopy.clear : clearLabels.destination, clearDestination)}
          </div>
  );
  const locationChoices = locationOpen && <div className="inline-search__panel" data-step="location">{locationPanel}</div>;
  const searchSurface = (
    <div ref={searchSurfaceRef} className="inline-search" data-search-surface="inline" data-header-editor={headerEditor || undefined} data-mode={mode} data-mobile-editor={editingMobileDestination || undefined} role={editingMobileDestination ? "dialog" : undefined} aria-modal={editingMobileDestination || undefined} aria-label={editingMobileDestination ? editorLabel : undefined} onKeyDown={dismissFromKeyboard}>
      {editingMobileDestination && <button type="button" className="inline-search__mobile-close" aria-label={closeLabel} onClick={dismissSearch}><X aria-hidden="true" /></button>}
      {showWorlds && <SearchWorldTabs active={activeWorld} location={locationValue} onNavigate={closeEditor} onSelectWorld={headerEditor || editorExpanded ? selectEditorWorld : undefined} />}
      <div ref={searchLayoutRef} id={searchEditorId} tabIndex={-1} className="inline-search__layout" data-search-step={activeStep ?? undefined} data-step-advance={advancingStep !== null && activeStep === advancingStep || undefined} data-mobile-location={focusedDestination || undefined} role="search" aria-label={editorLabel}>
          {advancingStep && activeStep === advancingStep && <span ref={stepAccentRef} className="inline-search__step-accent" aria-hidden="true" />}
          {focusedDestination
            ? <section className="inline-search__destination-card" aria-label={translate(locationLabel)}><h2>{translate(locationLabel)}</h2>{locationField}{locationChoices}</section>
            : <>{locationField}{locationChoices}</>}
          {isHourly ? <div className="inline-search__field-wrap inline-search__dates" data-open={priceOpen || undefined}><button id={priceOptionsId} data-vii-hourly-price data-search-field="price" type="button" className="inline-search__field" aria-expanded={priceOpen} aria-controls={priceOpen ? `options-${priceOptionsId}` : undefined} onClick={(event) => {
            if (handledPriceIntent.current === event.nativeEvent) return;
            const browser = window as HourlyPriceWindow;
            if (browser.__viiEarlyHourlyPrice?.event === event.nativeEvent) delete browser.__viiEarlyHourlyPrice;
            if (priceOpen) setActiveStep(null);
            else {
              openEditor("price");
              focusStep("price");
            }
          }}><Coins aria-hidden="true" /><span><small>{translate("מחיר לשעתיים עד")}</small><strong><CurrencyText text={hourlyPrice} /></strong></span></button>{maximumPrice > 0 && clearField(clearLabels.price, () => {
            maximumPriceRef.current = 0;
            setMaximumPrice(0);
            focusStep("price");
          })}</div> : <>
            <div className="inline-search__field-wrap inline-search__dates" data-open={calendarOpen || undefined}>
            <button data-search-field="dates" type="button" className="inline-search__field" aria-label={showDateSummary ? `${translate(dateLabel)} ${visibleDates}` : translate(dateLabel)} aria-expanded={calendarOpen} aria-controls={calendarOpen ? datePanelId : undefined} onClick={() => {
              if (calendarOpen) closeDatePicker();
              else {
                openEditor("dates");
                focusStep("dates");
              }
            }}>
              <CalendarIcon />
              <span>
                <small>{translate(dateLabel)}</small>
                {showDateSummary && <strong title={visibleDates}>{compactDates === visibleDates ? visibleDates : <><span className="inline-search__date-full">{visibleDates}</span><span className="inline-search__date-compact">{compactDates}</span></>}</strong>}
              </span>
            </button>
            {(hasDates || calendarOpen) && clearField(clearLabels.dates, clearDates)}
            </div>
            {calendarOpen && <div className="inline-search__panel" data-step="dates" id={datePanelId}>
              {datePicker}
            </div>}
            <div className="inline-search__field-wrap inline-search__guests" data-open={guestOpen || undefined}>
            <button data-search-field="guests" type="button" className="inline-search__field" aria-expanded={guestOpen} aria-controls={guestOpen ? guestsPanelId : undefined} onClick={() => {
              if (guestOpen) setActiveStep(null);
              else { openEditor("guests"); focusStep("guests"); }
            }}><PeopleIcon /><span><small>{translate(peopleLabel)}</small><strong>{translate(peopleValue)}</strong></span></button>
            {(hasParty || guestOpen) && clearField(clearLabels.guests, clearGuests)}
            </div>
            {guestOpen && <div className="inline-search__panel" data-step="guests" id={guestsPanelId}>{guestPanel}</div>}
          </>}
          {priceOpen && <div className="inline-search__panel" data-step="price">{pricePanel}</div>}
          <div className="inline-search__actions" data-date-step={calendarOpen || undefined}>
            {!editingMobileDestination && (headerEditor || (homePreview && editorExpanded)) && <button type="button" className="inline-search__close"
              aria-label={closeLabel}
              onClick={dismissSearch}><X aria-hidden="true" /></button>}
            {headerEditor && enabled("gift-card") && <Link className="search-gift-card-link" prefetch={false} href={localizedPath("/gift-card", language)} onClick={closeEditor} aria-label={translate("קנה שובר מתנה")}><GiftIcon /><span>{translate("קנה שובר מתנה")}</span></Link>}
            {(headerEditor || editorExpanded) && <button type="button" className="inline-search__reset" onClick={clearSearch}>
              <X aria-hidden="true" /><span>{{ he: "ניקוי", en: "Clear", ru: "Сбросить", fr: "Effacer" }[language]}</span>
            </button>}
            <button type="button" className="inline-search__submit" onClick={submitSearch} disabled={isSearching || hasLocationQuery || calendarOpen} aria-busy={isSearching}><span>{translate("חיפוש")}</span><SearchIcon /></button>
          </div>
      </div>
    </div>
  );

  return (
    <>
      {headerTargets ? createPortal(
        <span className="header-results-search__copy">
          <strong className="header-results-search__title">{headerTitle}</strong>
          <span className="header-results-search__summary">
            {headerDates && <bdi className="header-results-search__dates">{headerDates}</bdi>}
            {headerParty && <span className="header-results-search__party">{headerParty}</span>}
            {!headerDates && !headerParty && <span>{defaultDateLabel(mode, language)}</span>}
          </span>
        </span>, headerTargets.summary) : null}
      {compactResults && <span hidden data-vii-header-search-anchor />}
      {compactResults
        ? headerTargets && editorExpanded && createPortal(searchSurface, headerTargets.editor)
        : searchSurface}
    </>
  );
}
