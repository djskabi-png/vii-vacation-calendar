"use client";
import { useCatalogNavigationRecovery } from "../lib/use-catalog-navigation-recovery";
import { useNearbySort, NearbySortStatus } from "../components/use-nearby-sort";
import { orderByProximity } from "../lib/proximity-sort";

import "./search-tablet.css";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
type SearchFilterWindow = Window & {
  __viiEarlySearchFilter?: { button: HTMLButtonElement; url: string; at: number };
};
import { HomeQuickSearches } from "../components/home-discovery-sections";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DeferredListingMap, preloadListingMap } from "../components/deferred-listing-map";
import { SelectedResultFilters } from "../components/selected-result-filters";
import { useOverlayScrollbar } from "../components/use-overlay-scrollbar";
import { ModernSelect } from "../components/modern-select";
import { StructuredData } from "../components/structured-data";
import { breadcrumbSchema, collectionSchema } from "../lib/seo";
import { SupplierCapacityNotice } from "../components/supplier-capacity-notice";
import { UnavailablePlaceNotice } from "../components/unavailable-place-notice";
import { PageShell } from "../components/page-shell";
import { availabilityDemoSlugs, isAvailabilityDemoSearch, PropertyCard, resolveAvailabilityForStay } from "../components/property-card";
import { type LegacyAvailabilityState, useLegacyAvailabilityBatch, useLegacyFlexibleAvailabilityBatch } from "../components/use-legacy-availability";
import { legacyAvailabilitySourceFor } from "../lib/legacy-availability-sources";
import { SearchBox } from "../components/search-box";
import { BreadcrumbTrail } from "../components/breadcrumb-trail";
import type { Property } from "../data/site-data";
import { supplierDisplayDescription } from "../data/supplier-display-text";
import { usePublishedCatalog } from "../lib/use-published-catalog";
import { useOnlineCapabilities } from "../lib/use-online-capabilities";
import { hasOnlineCapability } from "../lib/online-booking-capability";
import { useStartingPrices } from "../lib/use-starting-prices";
import { hasSearchDate, supplierStartingPrice } from "../lib/supplier-starting-price";
import { CloseIcon, MapIcon, PinIcon } from "../site-header";
import { useSiteLanguage } from "../i18n/locale-provider";
import { localizedPath } from "../i18n/locale-routing";
import { footerTopicForPropertyType } from "../data/footer-context";
import { cleanAccommodationPath } from "../data/accommodation-landings";
import { isWholeCountrySelection, matchesSearchLocation } from "../data/search-taxonomy";
import { cleanVacationPath, vacationRegionByLabel, vacationBreadcrumbTrail } from "../data/vacation-landings";
import { VacationGeographyNav } from "../components/vacation-geography-nav";
import { managedPresentationHref, managedSearchParams } from "../lib/managed-search-params.ts";
import { buildVacationSearchUrl } from "../lib/vacation-search-url";
import { matchesVacationGuestCapacity, vacationInventorySummary, vacationUnitBedrooms } from "../lib/vacation-inventory";
import { vacationStayFromSearch } from "../lib/vacation-date-range";
import { flexibleVacationCandidates, flexibleVacationSearchFromParams } from "../lib/flexible-vacation-search";
import { useMapViewState } from "../components/map-view-state";
import { MapSplitResultList } from "../components/map-split-result-list";
import { useViiFlexibleLiveSearch, useViiHolidayLiveSearch, useViiLiveSearch } from "../components/use-vii-live-search";
import { FilterControlIcon } from "../components/filter-control-icon";
import type { ContextualSearchSuggestion } from "../components/search-after-results";
import { DeferredSearchContent } from "../components/deferred-search-content";
import { usePublishedCatalogSeed } from "../lib/published-catalog-seed";
import { ResultsViewToggle, useResultsFilterNavigation, useResultsViewMode } from "../components/results-view-toggle";
import { ProgressiveResults } from "../components/progressive-results";
import { trackSearchResults } from "../lib/analytics";
import { matchesVacationSearchFilter } from "../lib/vacation-search-filter-index";
import { supplierAmenityFilters } from "../lib/supplier-amenity-filters.ts";
import { vacationFeatureSelection } from "../lib/vacation-feature-selection.ts";
import { collapseVacationPartyRooms, isWholePropertySupplierUnit, MAX_VACATION_BEDROOMS, minimumVacationBedrooms, vacationBedroomFilterUpdates, vacationRoomGuests, vacationRoomsFromSearchParams } from "../lib/vacation-party";
import { completePlaceSearchResults, nearbySearchRecommendations, PLACE_SEARCH_MINIMUM_RESULTS } from "../lib/nearby-recommendations";
import { NearbySearchNotice } from "../components/nearby-search-notice";
import { useManagedGeography } from "../components/use-managed-geography";
import { matchesVacationOnlineBooking } from "../lib/vacation-online-booking-filter";
import { prioritizeOnlineFirst } from "../lib/vacation-online-first";
import { managedVacationPriority } from "../lib/vacation-priority.ts";
import { RegionalAvailability } from "../components/regional-availability";
import { canShowDatedSearchResult, datedSearchResultTier } from "../lib/dated-availability-eligibility";
import {usePublicPromotionWeights,usePublicPromotionFlags} from "../components/use-public-promotion-weights";
import { RecommendedPlacesBanner } from "../components/recommended-place-banner";
import { turboOrder } from "../lib/promotion-result-policy";
import { useDocumentSeed } from "../components/use-document-seed";
import { useStableResultOrder } from "../components/use-stable-result-order";
import { discoverySeedCompare } from "../lib/discovery-slider-order";
import { discoverySortOptionLabel } from "../lib/discovery-result-sort";
import type { MapPriceQuote } from "../lib/map-price";
import { compareVacationDisplayedPrices, orderVacationResultsByDisplayedPrice, vacationCatalogDisplayedPrice, vacationPriceRangeMaximum } from "../lib/vacation-price-sort";
import { instantSearchHref } from "../lib/instant-search-url";

// The viewport boundary must defer the module as well as its React subtree.
// Default SSR is retained for complete seeds, whose guidance is rendered eagerly.
const SearchAfterResults = dynamic(() => import("../components/search-after-results").then(module => module.SearchAfterResults));

export type SearchLandingContext = {
  path: string;
  title: string;
  description: string;
  breadcrumb: string;
  mobileParent?: { name: string; path: string };
  type: string;
  types?: string[];
  resultNoun?: string;
  resultNounOne?: string;
  area?: string;
  listingSlugs?: string[];
  guideTitle?: string;
  guideParagraphs?: string[];
  guideHasLegacyHeadings?: boolean;
  faqs?: Array<{ question: string; answer: string }>;
  relatedLinks?: Array<{ label: string; href: string }>;
  initialFilters?: Record<string, string | number | boolean>;
  clientCollectionSchema?: boolean;
};

type VacationFilterState = {
  area: string;
  selectedTypes: string[];
  guests: number;
  bedrooms: number;
  minPrice: number;
  maxPrice: number;
  pool: boolean;
  spa: boolean;
  whole: boolean;
  accessibleOnly: boolean;
  onlineOnly: boolean;
  selectedExtras: string[];
  sort: string;
};

const legacyAccommodationTypes = [
  { label: "בקתות עץ", matches: ["בקתת עץ", "בקתות עץ"] },
  { label: "וילות", matches: ["וילה", "וילות"] },
  { label: "דירות נופש", matches: ["דירת נופש", "דירות נופש"] },
  { label: "סוויטות", matches: ["סוויטה", "סוויטות", "סוויטות יוקרה", "מתחם סוויטות"] },
  { label: "מערות", matches: ["מערה", "מערות"] },
  { label: "צימרים מאבן", matches: ["צימר מאבן", "צימרים מאבן"] },
  { label: "צימרים", matches: ["צימר", "צימרים"] },
  { label: "מתחמי אירוח", matches: ["מתחם אירוח", "מתחמי אירוח", "מתחם נופש", "מתחם סוויטות"] },
  { label: "אוהלים אינדיאנים", matches: ["אוהל אינדיאני", "אוהלים אינדיאנים"] },
] as const;

function normalizeAccommodationType(value: string) {
  const option = legacyAccommodationTypes.find((item) => item.label === value || item.matches.some((match) => match === value));
  return option?.label || value;
}

function normalizedLandingType(landing?: SearchLandingContext) {
  if (!landing?.type) return null;
  const normalized = normalizeAccommodationType(landing.type);
  return normalized === "הכל" ? null : normalized;
}

function matchesAnyAccommodationType(propertyTypes: readonly string[], selectedTypes: string[], landing?: SearchLandingContext) {
  if (selectedTypes.length === 0) return true;
  const normalizedPropertyTypes = propertyTypes.map((propertyType) => propertyType.trim().toLocaleLowerCase("he")).filter(Boolean);
  return selectedTypes.some((selectedType) => {
    const legacyType = legacyAccommodationTypes.find((item) => item.label === selectedType);
    const matchingTypes: readonly string[] | undefined = landing?.types?.length && selectedType === landing.type ? landing.types : legacyType?.matches;
    return matchingTypes
      ? matchingTypes.some((candidate) => {
          const normalizedCandidate = candidate.toLocaleLowerCase("he");
          return normalizedPropertyTypes.some((normalizedPropertyType) => normalizedPropertyType === normalizedCandidate
            || normalizedPropertyType.includes(normalizedCandidate)
            || normalizedCandidate.includes(normalizedPropertyType));
        })
      : normalizedPropertyTypes.includes(selectedType.toLocaleLowerCase("he"));
  });
}

function propertyAccommodationTypes(property: Property) {
  return property.types?.length ? property.types : [property.type];
}

const existingExtraFilterGroups = [
  { title: "כללי", options: [
    { id: "accessible", label: "נגישות לנכים", matches: ["נגיש"] },
    { id: "pets", label: "מקבלים בעלי חיים", matches: ["בעלי חיים", "חיות מחמד"] },
    { id: "business-license", label: "רישיון עסק", matches: ["רישיון עסק"] },
    { id: "free-parking", label: "חניה חינם", matches: ["חניה חינם"] },
    { id: "private-units", label: "יחידות", matches: ["יחידות"] },
    { id: "isolated", label: "מבודדת", matches: ["מבודד", "מבודדת"] },
    { id: "religious-complex", label: "מתחמים שומרי שבת", matches: ["שומרי שבת"] },
  ] },
  { title: "מתחם חיצוני", options: [
    { id: "pool", label: "בריכה", matches: ["בריכה"] },
    { id: "covered-heated-pool", label: "בריכת שחייה מחוממת ומקורה", matches: ["בריכה מחוממת ומקורה"] },
    { id: "children-pool", label: "בריכת ילדים", matches: ["בריכת ילדים"] },
    { id: "sauna", label: "סאונה", matches: ["סאונה"] },
    { id: "spa", label: "ספא", matches: ["ספא"] },
    { id: "private-pool", label: "בריכת שחייה פרטית", matches: ["בריכה פרטית"] },
    { id: "current-pool", label: "בריכת זרמים", matches: ["בריכת זרמים"] },
    { id: "jacuzzi", label: "ג׳קוזי", matches: ["ג׳קוזי", "ג'קוזי"] },
    { id: "outdoor-sound", label: "מערכת הגברה", matches: ["מערכת הגברה"] },
    { id: "heated-pool", label: "בריכת שחייה מחוממת", matches: ["בריכה מחוממת"] },
    { id: "fenced-pool", label: "בריכת שחייה מגודרת", matches: ["בריכה מגודרת"] },
    { id: "covered-hot-tub", label: "ג׳קוזי ספא מחומם ומקורה", matches: ["ג׳קוזי ספא מחומם ומקורה", "ג'קוזי ספא מחומם ומקורה"] },
    { id: "barbecue", label: "פינת מנגל", matches: ["מנגל", "ברביקיו"] },
    { id: "steam-sauna", label: "סאונה רטובה", matches: ["סאונה רטובה"] },
  ] },
  { title: "מתחם פנימי", options: [
    { id: "equipped-kitchen", label: "מטבח מאובזר", matches: ["מטבח מאובזר"] },
    { id: "wifi", label: "אינטרנט אלחוטי", matches: ["אינטרנט אלחוטי", "WiFi", "WIFI"] },
    { id: "fireplace", label: "קמין עצים", matches: ["קמין עצים", "קמין"] },
    { id: "projector", label: "מקרן", matches: ["מקרן"] },
    { id: "indoor-jacuzzi", label: "ג׳קוזי", matches: ["ג׳קוזי", "ג'קוזי"] },
    { id: "karaoke", label: "עמדת קריוקי", matches: ["קריוקי"] },
    { id: "indoor-sound", label: "מערכת הגברה", matches: ["מערכת הגברה"] },
    { id: "indoor-spa", label: "ג׳קוזי ספא", matches: ["ג׳קוזי ספא", "ג'קוזי ספא"] },
    { id: "games-room", label: "חדר משחקים", matches: ["חדר משחקים"] },
  ] },
  { title: "קהלי יעד", options: [
    { id: "events", label: "מתאים לאירועים", matches: ["אירועים"] },
    { id: "fun-days", label: "ימי כיף", matches: ["ימי כיף"] },
    { id: "parties", label: "מסיבות", matches: ["מסיבות"] },
    { id: "bachelorette", label: "מסיבות רווקות", matches: ["מסיבת רווקות", "מסיבות רווקות"] },
    { id: "youth", label: "בני נוער", matches: ["בני נוער"] },
    { id: "groom-shabbat", label: "שבתות חתן", matches: ["שבת חתן", "שבתות חתן"] },
    { id: "families", label: "משפחות", matches: ["משפחות", "משפחה"] },
    { id: "team-building", label: "ערבי גיבוש", matches: ["ערבי גיבוש", "יום גיבוש"] },
    { id: "couples-only", label: "סוויטה לזוגות בלבד", matches: ["זוגות בלבד"] },
    { id: "proposals", label: "הצעות נישואין", matches: ["הצעת נישואין", "הצעות נישואין"] },
    { id: "mitzvah", label: "בר או בת מצווה", matches: ["בר מצווה", "בת מצווה"] },
    { id: "groups", label: "קבוצות", matches: ["קבוצות", "קבוצה"] },
    { id: "couples", label: "זוגות", matches: ["זוגות", "זוג"] },
    { id: "birthdays", label: "ימי הולדת", matches: ["יום הולדת", "ימי הולדת"] },
    { id: "bachelor", label: "מסיבת רווקים", matches: ["מסיבת רווקים"] },
    { id: "religious", label: "ציבור דתי", matches: ["ציבור דתי", "שומרי שבת"] },
    { id: "weddings", label: "חתונות", matches: ["חתונה", "חתונות"] },
  ] },
] as const;

type LegacyExtraFilter = { id: string; label: string; matches: readonly string[] };
const legacyExtraFilterGroups: { title: string; options: LegacyExtraFilter[] }[] = existingExtraFilterGroups.map(group => ({ title: group.title, options: [...group.options] }));
const configuredAmenityIds = new Set(legacyExtraFilterGroups.flatMap(group => group.options.map(option => option.id)));
for (const amenity of supplierAmenityFilters) {
  if (configuredAmenityIds.has(amenity.filterId)) continue;
  const title = amenity.category === "קהל יעד" ? "קהלי יעד" : amenity.category;
  let group = legacyExtraFilterGroups.find(item => item.title === title);
  if (!group) { group = { title, options: [] }; legacyExtraFilterGroups.push(group); }
  group.options.push({ id: amenity.filterId, label: amenity.title, matches: [] });
  configuredAmenityIds.add(amenity.filterId);
}
const legacyExtraFilters = legacyExtraFilterGroups.reduce<LegacyExtraFilter[]>((items, group) => [...items, ...group.options], []);

const VACATION_PRICE_MIN = 0;
const VACATION_SORT_VALUES = ["recommended", "nearest", "popular", "price-asc", "price-desc", "rating-desc", "rating-asc", "capacity", "units", "name"] as const;

function compareOptionalNumber(first: number | undefined, second: number | undefined, direction: "asc" | "desc") {
  const firstKnown = typeof first === "number" && Number.isFinite(first);
  const secondKnown = typeof second === "number" && Number.isFinite(second);
  if (!firstKnown && !secondKnown) return 0;
  if (!firstKnown) return 1;
  if (!secondKnown) return -1;
  return direction === "asc" ? first - second : second - first;
}

function compareVacationProperties(a: Property, b: Property, sort: string, order: Property[], seed: string) {
  if (sort === "recommended") return discoverySeedCompare(a.slug, b.slug, `${seed}:vacation-search`);
  if (sort === "popular") return compareOptionalNumber(a.reviews, b.reviews, "desc") || compareOptionalNumber(a.score, b.score, "desc") || discoverySeedCompare(a.slug, b.slug, `${seed}:vacation-popular`);
  if (sort === "price-asc") return compareOptionalNumber(a.price, b.price, "asc") || order.indexOf(a) - order.indexOf(b);
  if (sort === "price-desc") return compareOptionalNumber(a.price, b.price, "desc") || order.indexOf(a) - order.indexOf(b);
  if (sort === "rating-desc") return compareOptionalNumber(a.score, b.score, "desc") || order.indexOf(a) - order.indexOf(b);
  if (sort === "rating-asc") return compareOptionalNumber(a.score, b.score, "asc") || order.indexOf(a) - order.indexOf(b);
  if (sort === "capacity" && order.some((property) => property.capacityScope !== "unit")) return b.guests - a.guests;
  if (sort === "name") return a.name.localeCompare(b.name, "he");
  return order.indexOf(a) - order.indexOf(b);
}
const availabilityDemoCopy = {
  he: { title: "\u05d3\u05d5\u05d2\u05de\u05d0\u05d5\u05ea \u05dc\u05d6\u05de\u05d9\u05e0\u05d5\u05ea \u05d5\u05dc\u05de\u05d7\u05d9\u05e8 \u05d1\u05ea\u05d0\u05e8\u05d9\u05db\u05d9\u05dd \u05e9\u05d1\u05d7\u05e8\u05ea\u05dd", text: "\u05d4\u05ea\u05d5\u05e6\u05d0\u05d5\u05ea \u05de\u05d3\u05d2\u05d9\u05de\u05d5\u05ea \u05d0\u05ea \u05db\u05dc \u05de\u05e6\u05d1\u05d9 \u05d4\u05d6\u05de\u05d9\u05e0\u05d5\u05ea \u05d5\u05d4\u05de\u05d7\u05d9\u05e8 \u05dc\u05e4\u05d9 \u05de\u05d1\u05e0\u05d9 \u05d4\u05ea\u05e6\u05d5\u05d2\u05d4 \u05e9\u05dc V \u05d4\u05d9\u05e9\u05df. \u05d6\u05d4\u05d5 \u05de\u05d9\u05d3\u05e2 \u05dc\u05d4\u05de\u05d7\u05e9\u05d4 \u05d5\u05dc\u05d0 \u05d6\u05de\u05d9\u05e0\u05d5\u05ea \u05d7\u05d9\u05d4." },
  en: { title: "Availability and price examples for your dates", text: "The results demonstrate every availability and price state based on the old V display patterns. This is illustrative information, not live availability." },
  ru: { title: "\u041f\u0440\u0438\u043c\u0435\u0440\u044b \u043d\u0430\u043b\u0438\u0447\u0438\u044f \u0438 \u0446\u0435\u043d \u043d\u0430 \u0432\u044b\u0431\u0440\u0430\u043d\u043d\u044b\u0435 \u0434\u0430\u0442\u044b", text: "\u0420\u0435\u0437\u0443\u043b\u044c\u0442\u0430\u0442\u044b \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440\u0438\u0440\u0443\u044e\u0442 \u0432\u0441\u0435 \u0441\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044f \u043d\u0430\u043b\u0438\u0447\u0438\u044f \u0438 \u0446\u0435\u043d \u043f\u043e \u043e\u0431\u0440\u0430\u0437\u0446\u0443 \u0441\u0442\u0430\u0440\u043e\u0433\u043e V. \u042d\u0442\u043e \u0438\u043b\u043b\u044e\u0441\u0442\u0440\u0430\u0446\u0438\u044f, \u0430 \u043d\u0435 \u043d\u0430\u043b\u0438\u0447\u0438\u0435 \u0432 \u0440\u0435\u0430\u043b\u044c\u043d\u043e\u043c \u0432\u0440\u0435\u043c\u0435\u043d\u0438." },
  fr: { title: "Exemples de disponibilit\u00e9 et de prix pour vos dates", text: "Les r\u00e9sultats pr\u00e9sentent tous les \u00e9tats de disponibilit\u00e9 et de prix inspir\u00e9s de l'ancien V. Il s'agit d'une illustration, pas de disponibilit\u00e9s en direct." },
};

const flexibleAvailabilityCopy = {
  he: { title: "קודם מוצגים סופי שבוע פנויים עם מחיר", text: "בדקנו קודם את סופי השבוע בחודש שבחרתם, ואז תאריכים בטווח הגמישות שבחרתם." },
  en: { title: "Available weekends with a price appear first", text: "We check the weekends in your selected month first, then dates within your flexibility range." },
  ru: { title: "Сначала показываем свободные выходные с ценой", text: "Сначала проверяем выходные в выбранном месяце, затем даты в пределах выбранной гибкости." },
  fr: { title: "Les week-ends disponibles avec un prix s'affichent d'abord", text: "Nous vérifions d'abord les week-ends du mois sélectionné, puis les dates dans votre marge de flexibilité." },
};

const datedPeriodCopy = {
  he: { title: "מקומות פנויים עם מחיר מוצגים ראשונים", text: "בדקנו את התאריכים שמתאימים לבחירה שלכם בחודש שבחרתם." },
  en: { title: "Available stays with a price appear first", text: "We checked dates that match your choice in the selected month." },
  ru: { title: "Сначала доступные варианты с ценой", text: "Мы проверили подходящие даты в выбранном месяце." },
  fr: { title: "Les séjours disponibles avec un prix s’affichent d’abord", text: "Nous avons vérifié les dates correspondant à votre choix dans le mois sélectionné." },
};

function normalizeVacationPrice(value: string | null, fallback: number, maximum: number) {
  if (value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(VACATION_PRICE_MIN, Math.round(parsed)));
}

function formatVacationPrice(value: number) {
  return `₪ ${value.toLocaleString("he-IL")}`;
}

type VacationPriceInputProps = {
  value: number;
  minimum: number;
  maximum: number;
  emptyValue: number;
  ariaLabel: string;
  onValueChange: (value: number) => void;
  onEditingChange?: (editing: boolean) => void;
};

function VacationPriceInput({ value, minimum, maximum, emptyValue, ariaLabel, onValueChange, onEditingChange }: VacationPriceInputProps) {
  const [draftValue, setDraftValue] = useState(String(value));
  const editingRef = useRef(false);
  const initialValueRef = useRef(value);
  const cancelNextBlurRef = useRef(false);
  const selectOnNextClickRef = useRef(false);

  useEffect(() => {
    if (!editingRef.current) setDraftValue(String(value));
  }, [value]);

  function commitDraft() {
    onEditingChange?.(false);
    if (cancelNextBlurRef.current) {
      cancelNextBlurRef.current = false;
      editingRef.current = false;
      setDraftValue(String(initialValueRef.current));
      return;
    }
    const requestedValue = draftValue === "" ? emptyValue : Number(draftValue);
    const committedValue = Math.min(maximum, Math.max(minimum, normalizeVacationPrice(String(requestedValue), emptyValue, maximum)));
    editingRef.current = false;
    setDraftValue(String(committedValue));
    onValueChange(committedValue);
  }

  return (
    <span className="vacation-price-input">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={String(maximum).length}
        role="spinbutton"
        aria-label={ariaLabel}
        aria-valuemin={minimum}
        aria-valuemax={maximum}
        aria-valuenow={draftValue === "" ? undefined : Number(draftValue)}
        aria-valuetext={draftValue === "" ? undefined : formatVacationPrice(Number(draftValue))}
        value={draftValue}
        onFocus={(event) => {
          onEditingChange?.(true);
          editingRef.current = true;
          initialValueRef.current = value;
          selectOnNextClickRef.current = true;
          const input = event.currentTarget;
          window.requestAnimationFrame(() => input.select());
        }}
        onClick={(event) => {
          if (!selectOnNextClickRef.current) return;
          selectOnNextClickRef.current = false;
          event.currentTarget.select();
        }}
        onChange={(event) => {
          const digitsOnly = event.currentTarget.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
          setDraftValue(digitsOnly);
        }}
        onBlur={commitDraft}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancelNextBlurRef.current = true;
            setDraftValue(String(initialValueRef.current));
            event.currentTarget.blur();
          }
        }}
      />
      <b aria-hidden="true">₪</b>
    </span>
  );
}

function runtimeProperty(value: unknown): Property {
  const property = value as Property;
  if (property.type !== "מקום אירוח") return { ...property, description: supplierDisplayDescription(property) };
  const searchable = `${property.name} ${property.description} ${property.features.slice(0, 8).join(" ")}`;
  const inferredType = /וילה/.test(searchable) ? "וילה" : /בקת/.test(searchable) ? "בקתות עץ" : /סוויט/.test(searchable) ? "סוויטות" : /דיר/.test(searchable) ? "דירות נופש" : /צימר/.test(searchable) ? "צימרים" : "מתחם אירוח";
  return { ...property, type: inferredType, description: supplierDisplayDescription(property) };
}

export function SearchExperience({ landing, embedded = false, beforeResults }: { landing?: SearchLandingContext; embedded?: boolean; beforeResults?: ReactNode }) {
  const { items: properties, error: catalogError, loading: catalogLoading } = usePublishedCatalog("vacations", runtimeProperty);
  const { language, translate } = useSiteLanguage();
  const completeInitialCatalog = usePublishedCatalogSeed("vacations")?.complete === true;
  const furtherSearchLabel = { he: "מידע ורעיונות נוספים לחופשה", en: "More information and travel ideas", ru: "Дополнительная информация и идеи для отдыха", fr: "Informations et idées de voyage" }[language];
  const startingPrices = useStartingPrices("vacations", true);
  const supplierTypeFilterAvailable = useMemo(() => properties.some((property) => property.type !== "מקום אירוח"), [properties]);
  const VACATION_PRICE_MAX = useMemo(() => vacationPriceRangeMaximum(properties, startingPrices), [properties, startingPrices]);
  const nearby = useNearbySort();
  const vacationSortOptions = [
    { value: "nearest", label: discoverySortOptionLabel("nearest", language) },
    { value: "recommended", label: discoverySortOptionLabel("recommended", language) },
    { value: "popular", label: discoverySortOptionLabel("popular", language) },
    ...[{ value: "price-asc", label: "מחיר מהנמוך לגבוה" }, { value: "price-desc", label: "מחיר מהגבוה לנמוך" }].map((option) => ({ ...option, label: translate(option.label) })),
    ...[{ value: "rating-desc", label: "דירוג מהגבוה לנמוך" }, { value: "rating-asc", label: "דירוג מהנמוך לגבוה" }].map((option) => ({ ...option, label: translate(option.label) })),
    ...(properties.some((property) => property.capacityScope !== "unit") ? [{ value: "capacity", label: "קיבולת גבוהה" }] : []),
    { value: "name", label: translate("א-ב (סדר עולה)") },
  ];
  const router = useRouter();
  const pathname = usePathname();
  useCatalogNavigationRecovery(landing?.path || pathname, Boolean(landing?.clientCollectionSchema && catalogError && !catalogLoading && properties.length === 0), router.refresh);
  const searchParams = useSearchParams();
  const routerSearchQuery = searchParams.toString();
  const [searchQueryOverride, setSearchQueryOverride] = useState<string | null>(null);
  const searchQuery = searchQueryOverride ?? routerSearchQuery;
  const initialParams = useMemo(() => managedSearchParams(searchQuery, landing?.initialFilters), [searchQuery, landing?.initialFilters]);
  const [onlineOnly, setOnlineOnly] = useState(initialParams.get("online") === "1");
  const [pendingQuickFilter, setPendingQuickFilter] = useState<string | null>(null);
  const [pendingQuickFilterRoute, setPendingQuickFilterRoute] = useState(false);
  const [openDatesRequest, setOpenDatesRequest] = useState(0);
  const [openLocationRequest, setOpenLocationRequest] = useState(0);
  const [onlineSearchRetry, setOnlineSearchRetry] = useState(0);
  const documentSeed = useDocumentSeed();
  const promotionWeight=usePublicPromotionWeights("vacations");
  const promotionFlags=usePublicPromotionFlags("vacations");
  const managedGeography = useManagedGeography();
  const landingType = normalizedLandingType(landing);
  const initialGuestCount = Number(initialParams.get("guests") || (Number(initialParams.get("adults") || 2) + Number(initialParams.get("children") || 0)));
  const initialArea = initialParams.get("location");
  const [sort, setSort] = useState(vacationSortOptions.some((option) => option.value === (initialParams.get("sort") || nearby.defaultSort)) ? (initialParams.get("sort") || nearby.defaultSort) : "recommended");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterDialog = useRef<HTMLElement>(null);
  const filterScroll = useRef<HTMLDivElement>(null);
  useOverlayScrollbar(filterScroll, filtersOpen);
  const filterTrigger = useRef<HTMLElement | null>(null);
  const [priceFieldEditing, setPriceFieldEditing] = useState(false);

  const { mapOpen, mapInteractive, openMap, closeMap } = useMapViewState();
  const { viewMode, setViewMode } = useResultsViewMode("vacation");
  const { navigate: navigateFilters, sortPendingResults } = useResultsFilterNavigation(href => router.push(href, { scroll: false }));
  const [area, setArea] = useState(initialArea && !isWholeCountrySelection(initialArea) ? initialArea : landing?.area && !isWholeCountrySelection(landing.area) ? landing.area : "הכל");
  const [selectedTypes, setSelectedTypes] = useState<string[]>(landingType ? [landingType] : []);
  const [guests, setGuests] = useState(Number.isFinite(initialGuestCount) ? Math.max(1, initialGuestCount) : 2);
  const bedrooms = minimumVacationBedrooms(initialParams);
  const initialMinPrice = normalizeVacationPrice(initialParams.get("minPrice"), VACATION_PRICE_MIN, VACATION_PRICE_MAX);
  const initialMaxPrice = normalizeVacationPrice(initialParams.get("maxPrice"), VACATION_PRICE_MAX, VACATION_PRICE_MAX);
  const [minPrice, setMinPrice] = useState(Math.min(initialMinPrice, initialMaxPrice));
  const [maxPriceLimit, setMaxPriceLimit] = useState<number | null>(
    initialParams.has("maxPrice") ? Math.max(initialMinPrice, initialMaxPrice) : null,
  );
  // The catalog ceiling can grow as prices arrive. An unfiltered search must not inherit the previous ceiling as a filter.
  const maxPrice = maxPriceLimit ?? VACATION_PRICE_MAX;
  const [pool, setPool] = useState(initialParams.get("pool") === "1");
  const [spa, setSpa] = useState(initialParams.get("spa") === "1");
  const [whole, setWhole] = useState(initialParams.get("whole") === "1");
  const [accessibleOnly, setAccessibleOnly] = useState(vacationFeatureSelection(initialParams).accessibleOnly);
  const [selectedExtras, setSelectedExtras] = useState<string[]>(vacationFeatureSelection(initialParams).extras.filter((id) => legacyExtraFilters.some((item) => item.id === id)));
  const [draftFilters, setDraftFilters] = useState<VacationFilterState | null>(null);
  const [, setVisibleMapCount] = useState(0);

  const [mapVisibleIds, setMapVisibleIds] = useState<string[] | null>(null);
  const [activeMapPropertyId, setActiveMapPropertyId] = useState<string | null>(null);

  useEffect(() => {
    const syncBrowserHistory = () => setSearchQueryOverride(window.location.search.replace(/^\?/, ""));
    window.addEventListener("popstate", syncBrowserHistory);
    return () => window.removeEventListener("popstate", syncBrowserHistory);
  }, []);

  useEffect(() => {
    if (!pendingQuickFilter) return;
    const timer = window.setTimeout(() => {
      setPendingQuickFilter(null);
      setPendingQuickFilterRoute(false);
    }, pendingQuickFilterRoute ? 3_000 : 180);
    return () => window.clearTimeout(timer);
  }, [pendingQuickFilter, pendingQuickFilterRoute]);

  const rawHolidayId = Number(searchParams.get("holiday"));
  const explicitHolidaySearchId = Number.isSafeInteger(rawHolidayId) && rawHolidayId > 0 && [2, 6, 20].includes(guests) ? rawHolidayId : null;
  const holidayPart = ["all", "opening", "middle", "ending"].includes(searchParams.get("holidayPart") || "") ? searchParams.get("holidayPart")! : "all";
  const requestedStay = useMemo(() => vacationStayFromSearch(searchParams, language), [language, searchParams]);
  const inferredHolidayCandidate = explicitHolidaySearchId || !requestedStay || ![2, 6, 20].includes(guests) ? null : requestedStay;
  const holidaySupplierSearch = useViiHolidayLiveSearch(explicitHolidaySearchId, guests, holidayPart, onlineSearchRetry, inferredHolidayCandidate);
  const holidaySearchId = explicitHolidaySearchId ?? holidaySupplierSearch.holidayId;
  const holidayDetectionPending = Boolean(inferredHolidayCandidate) && holidaySupplierSearch.status === "loading";
  const selectedStay = holidaySearchId || holidayDetectionPending ? null : requestedStay;
  const flexibleSearch = useMemo(() => flexibleVacationSearchFromParams(searchParams), [searchParams]);
  const flexibleCopy = flexibleSearch?.stay === "weekend" && flexibleSearch.days > 0 ? flexibleAvailabilityCopy[language] : datedPeriodCopy[language];
  const periodSearch = Boolean(flexibleSearch || holidaySearchId);
  const undatedSearch = !selectedStay && !periodSearch && !hasSearchDate(searchParams);
  const onlineCapabilities = useOnlineCapabilities(undatedSearch || onlineOnly, onlineSearchRetry);
  const flexibleCandidates = useMemo(
    () => flexibleVacationCandidates(flexibleSearch, guests),
    [flexibleSearch, guests],
  );
  const requestedRooms = useMemo(() => vacationRoomsFromSearchParams(searchParams), [searchParams]);
  const supplierGuests = vacationRoomGuests(requestedRooms);
  const wholePropertyRooms = useMemo(() => collapseVacationPartyRooms(requestedRooms), [requestedRooms]);
  const supplierSearch = useViiLiveSearch("vacations", selectedStay?.from || null, selectedStay?.till || null, supplierGuests, undefined, requestedRooms, undefined, onlineSearchRetry, false, undefined, Boolean(selectedStay));
  const wholePropertySupplierSearch = useViiLiveSearch("vacations", selectedStay?.from || null, selectedStay?.till || null, supplierGuests, undefined, wholePropertyRooms, undefined, onlineSearchRetry, false, undefined, Boolean(selectedStay));
  const flexibleSupplierSearch = useViiFlexibleLiveSearch(flexibleCandidates, supplierGuests, requestedRooms, onlineSearchRetry);
  const flexibleWholePropertySupplierSearch = useViiFlexibleLiveSearch(flexibleCandidates, supplierGuests, wholePropertyRooms, onlineSearchRetry);
  const wholePropertySlugs = useMemo(() => new Set(properties
    .filter(isWholePropertySupplierUnit)
    .map((property) => property.slug)), [properties]);
  const requestedLocation = searchParams.get("location");
  const availabilityDemoActive = isAvailabilityDemoSearch(selectedStay, requestedLocation);

  useEffect(() => {
    if (!landing || landing.initialFilters || selectedStay || periodSearch) return;
    const canonical = buildVacationSearchUrl(searchQuery, {}, landingType ? [landingType] : selectedTypes, landing.area || area);
    const current = searchQuery ? `${pathname}?${searchQuery}` : pathname;
    if (canonical !== current && canonical.startsWith("/search/vacations/")) router.replace(localizedPath(canonical, language), { scroll: false });
  }, [area, landing, landingType, language, pathname, periodSearch, router, searchQuery, selectedStay, selectedTypes]);

  useEffect(() => {
    if (!selectedStay || (!searchParams.get("dates") && searchParams.get("from") && searchParams.get("till"))) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("dates");
    if (!params.get("from")) params.set("from", selectedStay.from);
    if (!params.get("till")) params.set("till", selectedStay.till);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router, searchParams, selectedStay]);

  function withCurrentResultsView(href: string) {
    const url = new URL(href, window.location.origin);
    if (viewMode === "list") url.searchParams.set("view", "list");
    else url.searchParams.delete("view");
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function updateSearchContext(updates: Record<string, string | null>, nextTypes = selectedTypes, nextArea = area) {
    setSearchQueryOverride(null);
    if (pathname.replace(/\/$/, "").endsWith("/near-me")) {
      const params = new URLSearchParams(initialParams.toString());
      params.delete("dates"); params.delete("type");
      Object.entries(updates).forEach(([key, value]) => value === null ? params.delete(key) : params.set(key, value));
      if (nextArea === "הכל" || nextArea === "כל הארץ") params.delete("location"); else params.set("location", nextArea);
      if (nextTypes.length) params.set("types", nextTypes.join(",")); else params.delete("types");
      navigateFilters(localizedPath(withCurrentResultsView(`${pathname}${params.size ? `?${params}` : ""}`), language));
      return;
    }
    const presentationHref = managedPresentationHref(landing?.initialFilters ? landing.path : undefined, searchQuery, updates);
    if (presentationHref) {
      navigateFilters(localizedPath(withCurrentResultsView(presentationHref), language));
      return;
    }
    const nextUrl = buildVacationSearchUrl(initialParams.toString(), updates, nextTypes, nextArea);
    navigateFilters(localizedPath(withCurrentResultsView(nextUrl), language));
  }

  function updateInstantSearchContext(filterId: string, updates: Record<string, string | null>, control?: HTMLButtonElement) {
    if (pendingQuickFilter) return;
    // Give the pressed control synchronous visual and accessibility feedback.
    // Filtering a large local catalogue can make the following React render
    // expensive, so the indicator must not wait behind that computation.
    const pressedControl = control ?? document.querySelector<HTMLButtonElement>(`[data-quick-filter="${filterId}"]`);
    pressedControl?.classList.add("is-pending");
    pressedControl?.setAttribute("aria-busy", "true");
    pressedControl?.setAttribute("disabled", "");
    const explicitParams = new URLSearchParams(searchQuery);
    const removesImplicitLandingDefault = Object.entries(updates).some(([key, value]) => value === null
      && !explicitParams.has(key)
      && initialParams.get(key) === "1");
    if (removesImplicitLandingDefault) {
      const destination = buildVacationSearchUrl(initialParams.toString(), updates, selectedTypes, area);
      setPendingQuickFilter(filterId);
      setPendingQuickFilterRoute(true);
      setSearchQueryOverride(null);
      window.requestAnimationFrame(() => router.push(localizedPath(withCurrentResultsView(destination), language), { scroll: false }));
      return;
    }
    const nextHref = withCurrentResultsView(instantSearchHref(pathname, searchQuery, landing?.initialFilters, updates));
    const nextQuery = nextHref.includes("?") ? nextHref.slice(nextHref.indexOf("?") + 1) : "";
    const preservedScrollY = window.scrollY;

    setPendingQuickFilter(filterId);
    setPendingQuickFilterRoute(false);
    setSearchQueryOverride(nextQuery);

    // First let React paint the locally filtered result set and its busy state.
    // The lightweight history commit then makes the state shareable without a
    // server route render or the scroll jump caused by router.push.
    window.requestAnimationFrame(() => {
      window.history.pushState(window.history.state, "", nextHref);
      window.requestAnimationFrame(() => {
        if (Math.abs(window.scrollY - preservedScrollY) > 1) window.scrollTo(window.scrollX, preservedScrollY);
      });
    });
  }

  function currentFilterState(): VacationFilterState {
    return { area, selectedTypes, guests, bedrooms, minPrice, maxPrice, pool, spa, whole, accessibleOnly, onlineOnly, selectedExtras, sort };
  }

  // Do not replay a handled tap, an expired tap, or a tap on the previous route.
  useEffect(() => {
    const intent = (window as SearchFilterWindow).__viiEarlySearchFilter;
    if (!intent) return;
    delete (window as SearchFilterWindow).__viiEarlySearchFilter;
    if (intent.button.isConnected && intent.url === window.location.pathname + window.location.search
      && Date.now() - intent.at < 15_000) intent.button.click();
  }, [pathname]);

  function openFiltersPanel(trigger: HTMLElement, section?: "types" | "more") {
    filterTrigger.current = trigger;
    delete (window as SearchFilterWindow).__viiEarlySearchFilter;
    if (section) requestAnimationFrame(() => document.querySelector(section === "types" ? ".vacation-type-options" : ".vacation-more-filters")?.scrollIntoView({ block: "nearest" }));
    setDraftFilters(currentFilterState());
    setFiltersOpen(true);
  }

  function closeFiltersPanel() {
    setPriceFieldEditing(false);
    setDraftFilters(null);
    setFiltersOpen(false);
  }

  function changeArea(nextArea: string) {
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, area: nextArea });
      return;
    }
    setArea(nextArea);
    updateSearchContext({ location: nextArea === "הכל" ? "כל הארץ" : nextArea }, selectedTypes, nextArea);
  }

  function changeGuests(nextGuests: number) {
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, guests: nextGuests });
      return;
    }
    setGuests(nextGuests);
    updateSearchContext({ guests: nextGuests === 2 ? null : String(nextGuests) });
  }

  function changeBedrooms(nextBedrooms: number) {
    const normalizedBedrooms = Math.max(0, Math.min(MAX_VACATION_BEDROOMS, Math.round(nextBedrooms)));
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, bedrooms: normalizedBedrooms });
      return;
    }
    updateSearchContext(vacationBedroomFilterUpdates(initialParams, normalizedBedrooms));
  }

  function changePriceRange(nextMinimum: number, nextMaximum: number) {
    const normalizedMinimum = Math.min(normalizeVacationPrice(String(nextMinimum), VACATION_PRICE_MIN, VACATION_PRICE_MAX), nextMaximum);
    const normalizedMaximum = Math.max(normalizeVacationPrice(String(nextMaximum), VACATION_PRICE_MAX, VACATION_PRICE_MAX), normalizedMinimum);
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, minPrice: normalizedMinimum, maxPrice: normalizedMaximum });
      return;
    }
    setMinPrice(normalizedMinimum);
    setMaxPriceLimit(normalizedMaximum === VACATION_PRICE_MAX ? null : normalizedMaximum);
    updateSearchContext({
      minPrice: normalizedMinimum === VACATION_PRICE_MIN ? null : String(normalizedMinimum),
      maxPrice: normalizedMaximum === VACATION_PRICE_MAX ? null : String(normalizedMaximum),
    });
  }

  function toggleType(nextType: string) {
    if (filtersOpen && draftFilters) {
      const nextTypes = draftFilters.selectedTypes.includes(nextType)
        ? draftFilters.selectedTypes.filter((item) => item !== nextType)
        : [...draftFilters.selectedTypes, nextType];
      setDraftFilters({ ...draftFilters, selectedTypes: nextTypes });
      return;
    }
    const currentTypes = selectedTypes.length
      ? selectedTypes
      : landingType ? [landingType] : [];
    const nextTypes = currentTypes.includes(nextType)
      ? currentTypes.filter((item) => item !== nextType)
      : [...currentTypes, nextType];
    setSelectedTypes(nextTypes);
    updateSearchContext({ type: null, types: nextTypes.length > 1 ? nextTypes.join(",") : null }, nextTypes, area);
  }

  function changeBinaryFilter(key: "pool" | "spa" | "whole" | "accessible", nextValue: boolean, control?: HTMLButtonElement) {
    if (filtersOpen && draftFilters) {
      const field = key === "accessible" ? "accessibleOnly" : key;
      setDraftFilters({ ...draftFilters, [field]: nextValue });
      return;
    }
    if (key === "pool") setPool(nextValue);
    if (key === "spa") setSpa(nextValue);
    if (key === "whole") setWhole(nextValue);
    if (key === "accessible") setAccessibleOnly(nextValue);
    updateInstantSearchContext(key, { [key]: nextValue ? "1" : null,
      ...(key === "accessible" ? { features: selectedExtras.length ? selectedExtras.join(",") : null } : {}),
    }, control);
  }

  function changeOnlineFilter(nextValue: boolean, control?: HTMLButtonElement) {
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, onlineOnly: nextValue });
      return;
    }
    setOnlineOnly(nextValue);
    updateInstantSearchContext("online", { online: nextValue ? "1" : null }, control);
  }

  function toggleExtraFilter(id: string) {
    if (id === "accessible") {
      changeBinaryFilter("accessible", !(filtersOpen && draftFilters ? draftFilters.accessibleOnly : accessibleOnly));
      return;
    }
    if (filtersOpen && draftFilters) {
      const nextExtras = draftFilters.selectedExtras.includes(id) ? draftFilters.selectedExtras.filter((item) => item !== id) : [...draftFilters.selectedExtras, id];
      setDraftFilters({ ...draftFilters, selectedExtras: nextExtras });
      return;
    }
    const nextExtras = selectedExtras.includes(id) ? selectedExtras.filter((item) => item !== id) : [...selectedExtras, id];
    setSelectedExtras(nextExtras);
    updateSearchContext({
      features: nextExtras.length ? nextExtras.join(",") : null,
      ...(id === "pets" && !nextExtras.includes("pets") ? { pets: null } : {}),
    });
  }

  function changeSort(nextSort: string) {
    if (filtersOpen && draftFilters) {
      setDraftFilters({ ...draftFilters, sort: nextSort });
      return;
    }
    setSort(nextSort);
    const nextSortParam = nextSort === "recommended" && !pathname.replace(/\/$/, "").endsWith("/near-me") ? null : nextSort;
    if (!sortPendingResults(nextSortParam)) updateSearchContext({ sort: nextSortParam });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = managedSearchParams(searchQuery, landing?.initialFilters);
      const requestedArea = params.get("location");
      const requestedGuests = Number(params.get("guests") || (Number(params.get("adults") || 2) + Number(params.get("children") || 0)));
      const requestedMinPrice = normalizeVacationPrice(params.get("minPrice"), VACATION_PRICE_MIN, VACATION_PRICE_MAX);
      const requestedMaxPrice = normalizeVacationPrice(params.get("maxPrice"), VACATION_PRICE_MAX, VACATION_PRICE_MAX);
      const requestedType = params.get("type");
      const requestedTypes = (supplierTypeFilterAvailable ? (params.get("types") || requestedType || "") : "")
        .split(",")
        .map(normalizeAccommodationType)
        .filter((label) => legacyAccommodationTypes.some((item) => item.label === label));
      const requestedPath = requestedTypes.length === 1
        ? cleanAccommodationPath(requestedTypes[0], requestedArea || "כל הארץ")
        : cleanVacationPath(requestedArea || "כל הארץ", properties);
      if (!landing && requestedPath) {
        params.delete("location");
        params.delete("type");
        if (requestedTypes.length <= 1) params.delete("types");
        if (requestedGuests === 2) params.delete("guests");
        const query = params.toString();
        router.replace(localizedPath(query ? `${requestedPath}?${query}` : requestedPath, language), { scroll: false });
        return;
      }
      if (requestedArea && !isWholeCountrySelection(requestedArea)) setArea(requestedArea);
      else if (landing?.area && !isWholeCountrySelection(landing.area)) setArea(landing.area);
      else setArea("הכל");
      if (Number.isFinite(requestedGuests)) setGuests(Math.max(1, requestedGuests));
      setMinPrice(Math.min(requestedMinPrice, requestedMaxPrice));
      setMaxPriceLimit(params.has("maxPrice") ? Math.max(requestedMinPrice, requestedMaxPrice) : null);
      if (requestedTypes.length) setSelectedTypes(requestedTypes);
      else if (landingType) setSelectedTypes([landingType]);
      else setSelectedTypes([]);
      setPool(params.get("pool") === "1");
      setWhole(params.get("whole") === "1");
      setSpa(params.get("spa") === "1");
      setAccessibleOnly(vacationFeatureSelection(params).accessibleOnly);
      setSelectedExtras(vacationFeatureSelection(params).extras.filter((id) => legacyExtraFilters.some((item) => item.id === id)));
      setOnlineOnly(params.get("online") === "1");
      setSort(VACATION_SORT_VALUES.includes((params.get("sort") || nearby.defaultSort) as (typeof VACATION_SORT_VALUES)[number]) ? params.get("sort") || nearby.defaultSort : "recommended");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [nearby.defaultSort, VACATION_PRICE_MAX, landing, landingType, language, properties, router, searchQuery, supplierTypeFilterAvailable]);

  useEffect(() => {
    if (!filtersOpen) return;
    const dialog = filterDialog.current;
    if (!dialog) return;
    const entryFocus = window.requestAnimationFrame(() => {
      if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    });
    const handleDialogKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        closeFiltersPanel();
      }
      if (event.key !== "Tab" || event.defaultPrevented) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      )].filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      if (!first || !last) return;
      if (document.activeElement === dialog || !dialog.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", handleDialogKey);
    return () => {
      window.removeEventListener("keydown", handleDialogKey);
      window.cancelAnimationFrame(entryFocus);
      filterTrigger.current?.focus({ preventScroll: true });
    };
  }, [filtersOpen]);

  const shownFilters = filtersOpen && draftFilters ? draftFilters : currentFilterState();

  const mapCandidates = useMemo(() => properties.filter((property) => {
      const matchesType = !supplierTypeFilterAvailable || matchesAnyAccommodationType(propertyAccommodationTypes(property), selectedTypes, landing);
      const matchesGuests = matchesVacationGuestCapacity(property, guests);
      const matchesBedrooms = !bedrooms || vacationUnitBedrooms(property) >= bedrooms;
      const priceFilterActive = minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX;
      const catalogPrice = vacationCatalogDisplayedPrice(property, startingPrices[property.slug], property.price);
      // Dated quotes are requested after this pool is formed. Advertising
      // prices must not exclude candidates before their real stay quote arrives.
      const matchesPrice = !priceFilterActive || Boolean(selectedStay || periodSearch)
        || (typeof catalogPrice === "number" && catalogPrice >= minPrice && catalogPrice <= maxPrice);
      const matchesPool = !pool || matchesVacationSearchFilter(property, "pool");
      const matchesSpa = !spa || ["spa", "jacuzzi", "sauna"].some((id) => matchesVacationSearchFilter(property, id));
      const matchesWhole = !whole || (property.capacityScope !== "unit" && property.scenario === "single");
      const matchesAccessibility = !accessibleOnly || matchesVacationSearchFilter(property, "accessible");
      const matchesExtras = selectedExtras.every((id) => {
        return matchesVacationSearchFilter(property, id);
      });
      return matchesType && matchesGuests && matchesBedrooms && matchesPrice && matchesPool && matchesSpa && matchesWhole && matchesAccessibility && matchesExtras;
    }), [VACATION_PRICE_MAX, accessibleOnly, bedrooms, guests, landing, maxPrice, minPrice, periodSearch, pool, properties, selectedExtras, selectedTypes, spa, startingPrices, supplierTypeFilterAvailable, whole, selectedStay]);

  const liveAvailabilityBySlug = useLegacyAvailabilityBatch(mapCandidates, selectedStay);
  const flexibleAvailabilityBySlug = useLegacyFlexibleAvailabilityBatch(mapCandidates, flexibleCandidates);
  const flexibleLocalAvailabilityBySlug = useMemo(() => Object.fromEntries(mapCandidates
    .filter((property) => !legacyAvailabilitySourceFor(property.slug))
    .map((property) => {
      let firstKnown: ReturnType<typeof resolveAvailabilityForStay> = null;
      let firstAvailable: ReturnType<typeof resolveAvailabilityForStay> = null;
      for (const candidate of flexibleCandidates) {
        const quote = resolveAvailabilityForStay(property, candidate, pathname, requestedLocation);
        if (!quote) continue;
        if (!firstKnown) firstKnown = quote;
        if (quote.availability === "available" && !firstAvailable) firstAvailable = quote;
        if (quote.availability === "available" && typeof quote.nightlyPrice === "number" && quote.nightlyPrice > 0) {
          return [property.slug, { quote, status: "ready" } satisfies LegacyAvailabilityState] as const;
        }
      }
      const quote = firstAvailable || firstKnown;
      return [property.slug, quote ? { quote, status: "ready" } satisfies LegacyAvailabilityState : { quote: null, status: "idle" } satisfies LegacyAvailabilityState] as const;
    })), [flexibleCandidates, mapCandidates, pathname, requestedLocation]);
  const liveAvailabilityFor = (slug: string): LegacyAvailabilityState | undefined => {
    if (holidaySearchId && /^vacation-\d+$/.test(slug)) {
      if (holidaySupplierSearch.status === "loading") return { quote: null, status: "loading" };
      if (holidaySupplierSearch.status === "error") return { quote: null, status: "error" };
      const result = holidaySupplierSearch.results[Number(slug.slice("vacation-".length))];
      if (!result?.from || !result.till) return { quote: null, status: "ready" };
      const nights = Math.max(1, Math.round((Date.parse(`${result.till}T00:00:00Z`) - Date.parse(`${result.from}T00:00:00Z`)) / 86_400_000));
      return { quote: { from: result.from, till: result.till, availability: "available", showSelectedDates: true, onlineBooking: result.onlineBooking,
        bookingSupported: result.roomCount === 1 && Number.isSafeInteger(result.roomID) && Number(result.roomID) > 0,
        ...(result.roomID ? { supplierRoomID: result.roomID } : {}),
        ...(result.total ? { nightlyPrice: Math.round(result.total / nights), totalPrice: result.total, priceMode: result.priceMode } : {}),
        ...(result.priceGuests ? { priceBasisGuests: result.priceGuests } : {}),
        ...(result.total ? { quotedGuests: guests } : {}) }, status: "ready" };
    }
    if (selectedStay && /^vacation-\d+$/.test(slug)) {
      const selectedSupplierSearch = wholePropertySlugs.has(slug) ? wholePropertySupplierSearch : supplierSearch;
      if (selectedSupplierSearch.status === "loading") return { quote: null, status: "loading" };
      if (selectedSupplierSearch.status === "error") return { quote: null, status: "error" };
      const result = selectedSupplierSearch.results[Number(slug.slice("vacation-".length))];
      if (!result) return { quote: { from: selectedStay.from, till: selectedStay.till, availability: "unknown", showSelectedDates: true }, status: "ready" };
      const from = result.from || selectedStay.from;
      const till = result.till || selectedStay.till;
      const nights = Math.max(1, Math.round((Date.parse(`${till}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));
      return { quote: { from, till, availability: result.available === true ? "available" : result.available === false ? "unavailable" : "unknown", showSelectedDates: true, onlineBooking: result.onlineBooking, bookingSupported: result.roomCount === 1 && Number.isSafeInteger(result.roomID) && Number(result.roomID) > 0,
        ...(result.reason ? { unavailableReason: result.reason } : {}),
        ...(result.minimumNights && result.minimumNights > 1 ? { minimumNights: result.minimumNights } : {}),
        ...(result.roomID ? { supplierRoomID: result.roomID } : {}),
        ...(result.total ? { nightlyPrice: Math.round(result.total / nights), totalPrice: result.total, priceMode: result.priceMode } : {}),
        ...(result.priceGuests ? { priceBasisGuests: result.priceGuests } : {}),
        ...(result.total ? { quotedGuests: guests } : {}) }, status: "ready" };
    }
    if (flexibleSearch && /^vacation-\d+$/.test(slug)) {
      const selectedSupplierSearch = wholePropertySlugs.has(slug) ? flexibleWholePropertySupplierSearch : flexibleSupplierSearch;
      if (selectedSupplierSearch.status === "loading") return { quote: null, status: "loading" };
      if (selectedSupplierSearch.status === "error") return { quote: null, status: "error" };
      const result = selectedSupplierSearch.results[Number(slug.slice("vacation-".length))];
      if (!result) return { quote: null, status: "ready" };
      const from = result.from || flexibleCandidates[0]?.from;
      const till = result.till || flexibleCandidates[0]?.till;
      if (!from || !till) return { quote: null, status: "ready" };
      const nights = Math.max(1, Math.round((Date.parse(`${till}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));
      return { quote: { from, till, availability: result.available === true ? "available" : result.available === false ? "unavailable" : "unknown", showSelectedDates: true, onlineBooking: result.onlineBooking, bookingSupported: result.roomCount === 1 && Number.isSafeInteger(result.roomID) && Number(result.roomID) > 0,
        ...(result.reason ? { unavailableReason: result.reason } : {}),
        ...(result.minimumNights && result.minimumNights > 1 ? { minimumNights: result.minimumNights } : {}),
        ...(result.roomID ? { supplierRoomID: result.roomID } : {}),
        ...(result.total ? { nightlyPrice: Math.round(result.total / nights), totalPrice: result.total, priceMode: result.priceMode } : {}),
        ...(result.priceGuests ? { priceBasisGuests: result.priceGuests } : {}),
        ...(result.total ? { quotedGuests: guests } : {}) }, status: "ready" };
    }
    if (flexibleSearch && !legacyAvailabilitySourceFor(slug)) return flexibleLocalAvailabilityBySlug[slug];
    if (!legacyAvailabilitySourceFor(slug)) return undefined;
    if (selectedStay) return liveAvailabilityBySlug[slug] || { quote: null, status: "loading" };
    if (flexibleSearch) return flexibleAvailabilityBySlug[slug] || { quote: null, status: "loading" };
    return undefined;
  };
  const selectedStayFor = (slug: string) => {
    const quote = periodSearch ? liveAvailabilityFor(slug)?.quote : null;
    if (!quote) return selectedStay;
    return { from: quote.from, till: quote.till, guests };
  };
  const eligibleForSelectedStay = (property: Property) => holidaySearchId
    ? liveAvailabilityFor(property.slug)?.quote?.availability === "available"
    : !selectedStay || canShowDatedSearchResult(liveAvailabilityFor(property.slug), selectedStay);
  const legacyAvailabilityPending = Boolean(selectedStay) && Object.values(liveAvailabilityBySlug).some((state) => state.status === "loading");
  const flexibleAvailabilityPending = Boolean(flexibleSearch) && (flexibleSupplierSearch.status === "loading" || flexibleWholePropertySupplierSearch.status === "loading");
  const flexibleAvailabilityError = Boolean(flexibleSearch) && flexibleSupplierSearch.status === "error" && flexibleWholePropertySupplierSearch.status === "error";
  const datedAvailabilityPending = holidayDetectionPending || Boolean(selectedStay) && (supplierSearch.status === "loading" || wholePropertySupplierSearch.status === "loading" || legacyAvailabilityPending) || flexibleAvailabilityPending || Boolean(holidaySearchId) && holidaySupplierSearch.status === "loading";
  const datedAvailabilityError = Boolean(selectedStay) && supplierSearch.status === "error" && wholePropertySupplierSearch.status === "error" || flexibleAvailabilityError || Boolean(holidaySearchId) && holidaySupplierSearch.status === "error";
  const onlineCheckPending = onlineOnly && (onlineCapabilities.status === "loading" || datedAvailabilityPending);
  const resultsPending = datedAvailabilityPending || onlineCheckPending || catalogLoading;
  const capabilityUnavailable = onlineCapabilities.status === "error";
  const undatedCapabilityUnavailable = undatedSearch && capabilityUnavailable;
  const matchesOnline = (property: Property, enabled = true) => !property.demoOperations?.fictional && matchesVacationOnlineBooking(
    enabled, liveAvailabilityFor(property.slug), selectedStayFor(property.slug),
    { undated: undatedSearch, capability: onlineCapabilities.capabilities[property.slug], capabilityUnavailable },
  );
  const searchPrice = (property: Property) => liveAvailabilityFor(property.slug)?.quote?.nightlyPrice
    ?? vacationCatalogDisplayedPrice(property, startingPrices[property.slug], property.price);
  const displayedSearchPrice = (property: Property) => {
    const quote = liveAvailabilityFor(property.slug)?.quote;
    const liveDisplayedPrice = quote?.priceMode === "stay_total" ? quote.totalPrice : quote?.nightlyPrice;
    return liveDisplayedPrice ?? vacationCatalogDisplayedPrice(property, startingPrices[property.slug], property.price);
  };
  const propertyOrderBySlug = useMemo(
    () => new Map(properties.map((property, index) => [property.slug, index])),
    [properties],
  );

  const landingSlugs = useMemo(() => new Set(landing?.listingSlugs), [landing?.listingSlugs]);
  const filtered = useMemo(() => {
    const useLandingSet = Boolean(landing?.listingSlugs?.length
      && (!landingType || (selectedTypes.length === 1 && selectedTypes[0] === landingType))
      && (landing.area ? area === landing.area : area === "הכל"));
    const priceFilterActive = minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX;
    const matches = mapCandidates
      .filter((property) => eligibleForSelectedStay(property))
      .filter((property) => !onlineOnly || matchesOnline(property))
      .filter((property) => useLandingSet ? landingSlugs.has(property.slug) : matchesSearchLocation(property, area))
      .filter((property) => {
        if (!priceFilterActive) return true;
        const price = searchPrice(property);
        return typeof price === "number" && price >= minPrice && price <= maxPrice;
      });
    const datedTier = (property: typeof properties[number]) => {
      const quote = liveAvailabilityFor(property.slug)?.quote;
      const availability = quote?.availability || "unknown";
      const hasPrice = availability === "available"
        ? typeof quote?.nightlyPrice === "number" && quote.nightlyPrice > 0
        : Boolean(supplierStartingPrice(startingPrices[property.slug] ?? property));
      return datedSearchResultTier({ availability, hasPrice, onlineBookable: matchesOnline(property) });
    };
    const compareMatches = (a: typeof properties[number], b: typeof properties[number]) => {
      if (sort === "price-asc" || sort === "price-desc") {
        return compareVacationDisplayedPrices(displayedSearchPrice(a), displayedSearchPrice(b), sort === "price-asc" ? "asc" : "desc")
          || (propertyOrderBySlug.get(a.slug) ?? Number.MAX_SAFE_INTEGER) - (propertyOrderBySlug.get(b.slug) ?? Number.MAX_SAFE_INTEGER);
      }
      if (selectedStay || holidaySearchId) {
        const tierPriority = datedTier(a) - datedTier(b);
        if (tierPriority) return tierPriority;
      }
      if (sort === "recommended") {
        return promotionWeight(b.slug)-promotionWeight(a.slug) || Number(managedVacationPriority(a.curatedRank) === undefined) - Number(managedVacationPriority(b.curatedRank) === undefined)
          || discoverySeedCompare(a.slug, b.slug, `${documentSeed}:vacation-search`);
      }
      if (sort === "recommended" && availabilityDemoActive) {
        const aDemoIndex = availabilityDemoSlugs.indexOf(a.slug);
        const bDemoIndex = availabilityDemoSlugs.indexOf(b.slug);
        if (aDemoIndex >= 0 || bDemoIndex >= 0) {
          if (aDemoIndex < 0) return 1;
          if (bDemoIndex < 0) return -1;
          return aDemoIndex - bDemoIndex;
        }
      }
      return compareVacationProperties(a, b, sort, properties, documentSeed);
    };
    const shouldPrioritizeOnline = sort === "recommended" || sort === "popular";
    return selectedStay || holidaySearchId || !shouldPrioritizeOnline
      ? [...matches].sort(compareMatches)
      : prioritizeOnlineFirst(matches, property => matchesOnline(property), compareMatches);
  // landingType is derived from the immutable landing prop. Keeping the prop in
  // the dependency list lets the compiler preserve this memo across renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, availabilityDemoActive, documentSeed, promotionWeight, flexibleAvailabilityBySlug, flexibleLocalAvailabilityBySlug, flexibleSearch, flexibleSupplierSearch, flexibleWholePropertySupplierSearch, guests, holidaySearchId, holidaySupplierSearch, landing, liveAvailabilityBySlug, maxPrice, minPrice, periodSearch, supplierSearch, wholePropertySupplierSearch, wholePropertySlugs, mapCandidates, onlineOnly, onlineCapabilities, propertyOrderBySlug, landingSlugs, startingPrices, undatedSearch, pathname, requestedLocation, selectedStay, selectedTypes, sort]);

  const nearbyRecovery = useMemo(() => {
    if (filtered.length >= PLACE_SEARCH_MINIMUM_RESULTS || isWholeCountrySelection(area)) return [];
    // A nearby fallback may broaden geography only. An explicit supplier
    // unavailability for the selected dates remains a hard exclusion.
    const eligible = mapCandidates.filter((property) => {
      if (onlineOnly && !matchesOnline(property)) return false;
      const priceFilterActive = minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX;
      if (priceFilterActive) {
        const price = searchPrice(property);
        if (typeof price !== "number" || price < minPrice || price > maxPrice) return false;
      }
      if (!selectedStay && !periodSearch) return true;
      if (holidaySearchId) return liveAvailabilityFor(property.slug)?.quote?.availability === "available";
      if (selectedStay) return eligibleForSelectedStay(property);
      return liveAvailabilityFor(property.slug)?.quote?.availability !== "unavailable";
    });
    return nearbySearchRecommendations(eligible, area, managedGeography, { key: (property) => property.slug });
  }, [VACATION_PRICE_MAX, VACATION_PRICE_MIN, area, filtered.length, managedGeography, mapCandidates, maxPrice, minPrice, onlineOnly, onlineCapabilities, undatedSearch, selectedStay, periodSearch, holidaySearchId, holidaySupplierSearch, flexibleSearch, supplierSearch.results, supplierSearch.status, wholePropertySupplierSearch.results, wholePropertySupplierSearch.status, wholePropertySlugs, liveAvailabilityBySlug, flexibleAvailabilityBySlug, flexibleLocalAvailabilityBySlug]);
  // Default discovery keeps the exact location cohort first. An explicit price
  // choice ranks the complete displayed set so progressively revealed nearby
  // results cannot break the promised numeric order.
  const rankedResults = useMemo(() => {
    const complete = completePlaceSearchResults(filtered, nearbyRecovery, (place) => place.slug);
    if (sort === "nearest") return orderByProximity(complete, nearby.distance);
    if (sort === "recommended" && undatedSearch) {
      const exact = new Set(filtered.map(place => place.slug));
      return turboOrder(complete,"vacations",complete.flatMap(place => {const value=promotionFlags(place.slug);return value?[value]:[];}),true,place=>place.slug,place=>exact.has(place.slug)?0:1);
    }
    if (sort !== "price-asc" && sort !== "price-desc") return complete;
    return orderVacationResultsByDisplayedPrice(
      complete,
      sort === "price-asc" ? "asc" : "desc",
      displayedSearchPrice,
      property => propertyOrderBySlug.get(property.slug) ?? Number.MAX_SAFE_INTEGER,
    );
  // Live availability is carried through filtered and nearbyRecovery. Catalog
  // starting prices load independently, so they remain an explicit dependency.
  // Listing the render-local function itself would invalidate this memo on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, nearbyRecovery, propertyOrderBySlug, sort, startingPrices, nearby.origin,undatedSearch,promotionFlags]);
  const rankingKey = JSON.stringify([
    pathname, searchQuery, area, guests, selectedTypes, bedrooms, minPrice, maxPriceLimit, pool, spa,
    whole, accessibleOnly, selectedExtras, onlineOnly, sort, onlineSearchRetry,
  ]);
  const resultSet = useStableResultOrder(
    rankedResults, rankingKey, "slug",
    sort === "recommended" || sort === "popular", !resultsPending,
  );
  const mapPriceById = Object.fromEntries(resultSet.flatMap<[string, MapPriceQuote]>((property) => {
    const availability = liveAvailabilityFor(property.slug)?.quote;
    if (selectedStay || periodSearch) {
      if (availability?.availability !== "available") return [];
      const amount = availability.priceMode === "stay_total" ? availability.totalPrice : availability.nightlyPrice;
      if (typeof amount !== "number" || amount <= 0) return [];
      const mode = availability.priceMode === "stay_total" ? "stay_total" : "nightly";
      return [[property.slug, { amount, mode }]];
    }
    const amount = supplierStartingPrice(startingPrices[property.slug] ?? property);
    return amount ? [[property.slug, { amount, mode: "from" }]] : [];
  })) as Record<string, MapPriceQuote>;

  useEffect(() => {
    if (catalogLoading || catalogError || onlineCheckPending || datedAvailabilityPending || datedAvailabilityError) return;
    if (onlineOnly && undatedCapabilityUnavailable) return;
    const timer = window.setTimeout(() => trackSearchResults({
      world: "vacation",
      location: area === "הכל" ? "כל הארץ" : area,
      hasDate: Boolean(selectedStay?.from || periodSearch),
      resultCount: resultSet.length,
      filters: {
        ...(selectedTypes.length ? { type: selectedTypes.join(",") } : {}),
        ...(guests > 2 ? { guests } : {}),
        ...(accessibleOnly ? { accessible: true } : {}),
        ...(onlineOnly ? { online: true } : {}),
        ...([...selectedExtras, ...(pool ? ["pool"] : []), ...(spa ? ["spa"] : [])].length
          ? { features: [...selectedExtras, ...(pool ? ["pool"] : []), ...(spa ? ["spa"] : [])].join(",") }
          : {}),
      },
    }), 650);
    return () => window.clearTimeout(timer);
  }, [accessibleOnly, area, catalogError, catalogLoading, resultSet.length, guests, onlineOnly, onlineCheckPending, datedAvailabilityPending, datedAvailabilityError, undatedCapabilityUnavailable, periodSearch, pool, selectedExtras, selectedStay?.from, selectedTypes, spa]);

  // The draft tally belongs to the dialog, not to the results first paint.
  const draftResultCount = filtersOpen ? countDraftResults() : resultSet.length;
  function countDraftResults() {
    const draftCandidates = properties.filter((property) => {
      if ((selectedStay || holidaySearchId) && shownFilters.guests === guests && !eligibleForSelectedStay(property)) return false;
      if (shownFilters.onlineOnly && ((!undatedSearch && shownFilters.guests !== guests) || !matchesOnline(property))) return false;
      const matchesType = !supplierTypeFilterAvailable || matchesAnyAccommodationType(propertyAccommodationTypes(property), shownFilters.selectedTypes, landing);
      const matchesExtras = shownFilters.selectedExtras.every((id) => {
        return matchesVacationSearchFilter(property, id);
      });
      const priceFilterActive = shownFilters.minPrice > VACATION_PRICE_MIN || shownFilters.maxPrice < VACATION_PRICE_MAX;
      const matchesPrice = !priceFilterActive
        || (() => {
          const price = searchPrice(property);
          return typeof price === "number" && price >= shownFilters.minPrice && price <= shownFilters.maxPrice;
        })();
      return matchesType
        && matchesVacationGuestCapacity(property, shownFilters.guests)
        && (!shownFilters.bedrooms || vacationUnitBedrooms(property) >= shownFilters.bedrooms)
        && matchesPrice
        && (!shownFilters.pool || matchesVacationSearchFilter(property, "pool"))
        && (!shownFilters.spa || ["spa", "jacuzzi", "sauna"].some((id) => matchesVacationSearchFilter(property, id)))
        && (!shownFilters.whole || (property.capacityScope !== "unit" && property.scenario === "single"))
        && (!shownFilters.accessibleOnly || matchesVacationSearchFilter(property, "accessible"))
        && matchesExtras;
    });
    const draftUsesLandingSet = Boolean(landing?.listingSlugs?.length
        && (!landingType || (shownFilters.selectedTypes.length === 1 && shownFilters.selectedTypes[0] === landingType))
      && (landing.area ? shownFilters.area === landing.area : shownFilters.area === "הכל"));
    const draftMatches = draftCandidates.filter((property) => draftUsesLandingSet ? landingSlugs.has(property.slug) : matchesSearchLocation(property, shownFilters.area));
    const draftNearby = (shownFilters.onlineOnly || Boolean(selectedStay || holidaySearchId)) && shownFilters.guests === guests && draftMatches.length < PLACE_SEARCH_MINIMUM_RESULTS && !isWholeCountrySelection(shownFilters.area)
      ? nearbySearchRecommendations(draftCandidates, shownFilters.area, managedGeography, { key: (property) => property.slug }) : [];
    return shownFilters.onlineOnly || selectedStay || holidaySearchId ? completePlaceSearchResults(draftMatches, draftNearby, place => place.slug).length : draftMatches.length;
  }
  const draftResultLabel = priceFieldEditing || ((catalogLoading || catalogError) && properties.length === 0) ? "החלת סינונים"
    : shownFilters.onlineOnly && undatedCapabilityUnavailable ? "הצגת המקומות באזור"
    : !undatedSearch && (datedAvailabilityPending || shownFilters.guests !== guests) ? "החלת סינונים"
    : draftResultCount === 1 ? "הצגת מקום אחד" : `הצגת ${draftResultCount} מקומות`;

  const displayedResults = useMemo(() => {
    if (!mapOpen || !mapVisibleIds) return resultSet;
    const visible = new Set(mapVisibleIds);
    return resultSet.filter((property) => visible.has(property.slug));
  }, [resultSet, mapOpen, mapVisibleIds]);
  const resultWindowKey = [area, selectedTypes.join(","), bedrooms, minPrice, maxPrice, pool, spa, whole, accessibleOnly, selectedExtras.join(","), sort, searchQuery, mapOpen ? "map" : "list"].join("|");
  // Mount six ordered cards first to keep the initial viewport responsive.
  // The complete catalog, ranking, filters, map data and SEO/count metadata
  // remain intact; ProgressiveResults continues loading nine cards at a time.
  const initialResultWindow = 6;
  const [resultWindow, setResultWindow] = useState({ key: resultWindowKey, count: initialResultWindow });
  const visibleResultCount = resultWindow.key === resultWindowKey ? resultWindow.count : initialResultWindow;
  const visibleResults = mapOpen ? displayedResults : displayedResults.slice(0, visibleResultCount);
  const inventorySummary = useMemo(() => vacationInventorySummary(displayedResults, language), [displayedResults, language]);
  const detailQuery = useMemo(() => {
    const params = new URLSearchParams();
    const from = searchParams.get("from");
    const till = searchParams.get("till");
    const rooms = searchParams.get("rooms");
    if (!(from && till)) return "";
    params.set("source", "search");
    if (from) params.set("from", from);
    if (till) params.set("till", till);
    params.set("guests", String(guests));
    if (rooms) params.set("rooms", rooms);
    for (const key of ["adults", "children", "infants"]) {
      const value = searchParams.get(key);
      if (value !== null) params.set(key, value);
    }
    return params.toString();
  }, [guests, searchParams]);
  const detailHref = (slug: string) => {
    if (!periodSearch) return `/business?id=${slug}${detailQuery ? `&${detailQuery}` : ""}`;
    const stay = selectedStayFor(slug);
    if (!stay) return `/business?id=${slug}`;
    const params = new URLSearchParams({ source: "search", from: stay.from, till: stay.till, guests: String(guests), rooms: String(requestedRooms.length) });
    return `/business?id=${slug}&${params.toString()}`;
  };

  useEffect(() => {
    const timer = window.setTimeout(() => { setMapVisibleIds(null); setActiveMapPropertyId(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [area, selectedTypes, guests, bedrooms, minPrice, maxPrice, pool, spa, whole, accessibleOnly, selectedExtras, sort, searchQuery]);

  function openResultsMap() {
    setMapVisibleIds(null);
    setVisibleMapCount(resultSet.length);
    openMap();
  }

  function closeResultsMap() {
    setMapVisibleIds(null);
    setActiveMapPropertyId(null);
    closeMap();
  }

  function selectedFilterChips(state: VacationFilterState) {
    const { onlineOnly, area, selectedTypes, guests, bedrooms, minPrice, maxPrice, pool, spa, whole, accessibleOnly, selectedExtras } = state;
    return [
    onlineOnly ? { id: "online", label: "ניתן להזמין אונליין", remove: () => changeOnlineFilter(false) } : null,
    area !== "הכל" ? { id: "area", label: area, remove: () => changeArea("הכל") } : null,
    ...selectedTypes.map((selectedType) => ({ id: `type-${selectedType}`, label: selectedType, remove: () => toggleType(selectedType) })),
    guests > 2 ? { id: "guests", label: `${guests} אורחים ומעלה`, remove: () => changeGuests(2) } : null,
    bedrooms ? { id: "bedrooms", label: `${bedrooms} חדרי שינה ומעלה`, remove: () => changeBedrooms(0) } : null,
    minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX ? { id: "price", label: `${formatVacationPrice(minPrice)} עד ${formatVacationPrice(maxPrice)}`, remove: () => changePriceRange(VACATION_PRICE_MIN, VACATION_PRICE_MAX) } : null,
    pool ? { id: "pool", label: "בריכה", remove: () => changeBinaryFilter("pool", false) } : null,
    spa ? { id: "spa", label: "ספא וג'קוזי", remove: () => changeBinaryFilter("spa", false) } : null,
    whole ? { id: "whole", label: "מקום שלם", remove: () => changeBinaryFilter("whole", false) } : null,
    accessibleOnly ? { id: "accessible", label: "נגישות לנכים", remove: () => changeBinaryFilter("accessible", false) } : null,
    ...selectedExtras.map((id) => {
      const option = legacyExtraFilters.find((item) => item.id === id);
      return option ? { id: `extra-${id}`, label: option.label, remove: () => toggleExtraFilter(id) } : null;
    }),
  ].filter((filter): filter is { id: string; label: string; remove: () => void } => Boolean(filter));

  }
  const activeFilters = selectedFilterChips(currentFilterState());

  const contextualSearchSuggestions: ContextualSearchSuggestion[] = [
    ...(supplierTypeFilterAvailable ? legacyAccommodationTypes : [])
      .filter((item) => !selectedTypes.includes(item.label))
      .map((item) => ({ label: item.label, params: { type: null, types: item.label } })),
    ...[
      { label: "נופש לזוג", active: guests === 2, params: { guests: "2" } as Record<string, string | null> },
      { label: "נופש למשפחה", active: guests === 6, params: { guests: "6" } as Record<string, string | null> },
      { label: "נופש לקבוצה", active: guests === 12, params: { guests: "12" } as Record<string, string | null> },
      { label: "נופש עם בריכה", active: pool, params: { pool: "1" } as Record<string, string | null> },
      { label: "נופש עם ספא וג'קוזי", active: spa, params: { spa: "1" } as Record<string, string | null> },
      ...(properties.some((property) => property.capacityScope !== "unit" && property.scenario === "single") ? [{ label: "מקומות שלמים", active: whole, params: { whole: "1" } as Record<string, string | null> }] : []),
      { label: "נופש נגיש", active: accessibleOnly, params: { accessible: "1" } as Record<string, string | null> },
    ].filter((item) => !item.active).map(({ label, params }) => ({ label, params })),
  ];

  const breadcrumbFilterLabels = [
    area !== "הכל" ? area : null,
    ...selectedTypes,
    guests > 2 ? `${guests} אורחים ומעלה` : null,
    bedrooms ? `${bedrooms} חדרי שינה ומעלה` : null,
    minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX ? `${formatVacationPrice(minPrice)} עד ${formatVacationPrice(maxPrice)}` : null,
    ...selectedExtras.map((id) => legacyExtraFilters.find((item) => item.id === id)?.label || null),
  ].filter((item): item is string => Boolean(item));
  const geographicBreadcrumbs = area !== "הכל" ? vacationBreadcrumbTrail(area, properties) : null;
  const breadcrumbItems = geographicBreadcrumbs ? geographicBreadcrumbs.map((item, index) => index === geographicBreadcrumbs.length - 1 ? { name: item.name } : item) : [
    { name: "ראשי", path: "/" },
    { name: "נופש", path: breadcrumbFilterLabels.length || landing ? "/search" : undefined },
    ...(breadcrumbFilterLabels.length || landing ? [{ name: landing?.breadcrumb || breadcrumbFilterLabels.join(" · ") || "תוצאות חיפוש" }] : []),
  ];

  function resetFilters() {
    if (filtersOpen) {
      setDraftFilters({ area: "הכל", selectedTypes: [], guests: 2, bedrooms: 0, minPrice: VACATION_PRICE_MIN, maxPrice: VACATION_PRICE_MAX, pool: false, spa: false, whole: false, accessibleOnly: false, onlineOnly: false, selectedExtras: [], sort: "recommended" });
      return;
    }
    setArea("הכל");
    setSelectedTypes([]);
    setGuests(2);
    setMinPrice(VACATION_PRICE_MIN);
    setMaxPriceLimit(null);
    setPool(false);
    setSpa(false);
    setWhole(false);
    setAccessibleOnly(false);
    setOnlineOnly(false);
    setSelectedExtras([]);
    updateSearchContext({ location: "כל הארץ", guests: null, bedrooms: null, rooms: null, pets: null, type: null, types: null, minPrice: null, maxPrice: null, pool: null, spa: null, whole: null, accessible: null, online: null, features: null, sort: null }, [], "הכל");
  }

  function applyFilters() {
    if (!draftFilters) {
      closeFiltersPanel();
      return;
    }
    setArea(draftFilters.area);
    setSelectedTypes(draftFilters.selectedTypes);
    setGuests(draftFilters.guests);
    setMinPrice(draftFilters.minPrice);
    setMaxPriceLimit(draftFilters.maxPrice === VACATION_PRICE_MAX ? null : draftFilters.maxPrice);
    setPool(draftFilters.pool);
    setSpa(draftFilters.spa);
    setWhole(draftFilters.whole);
    setAccessibleOnly(draftFilters.accessibleOnly);
    setOnlineOnly(draftFilters.onlineOnly);
    setSelectedExtras(draftFilters.selectedExtras);
    setSort(draftFilters.sort);
    updateSearchContext({
      location: draftFilters.area === "הכל" ? "כל הארץ" : draftFilters.area,
      type: null,
      types: draftFilters.selectedTypes.length > 1 ? draftFilters.selectedTypes.join(",") : null,
      guests: draftFilters.guests === 2 ? null : String(draftFilters.guests),
      ...(draftFilters.bedrooms === bedrooms ? {} : vacationBedroomFilterUpdates(initialParams, draftFilters.bedrooms)),
      minPrice: draftFilters.minPrice === VACATION_PRICE_MIN ? null : String(draftFilters.minPrice),
      maxPrice: draftFilters.maxPrice === VACATION_PRICE_MAX ? null : String(draftFilters.maxPrice),
      pool: draftFilters.pool ? "1" : null,
      spa: draftFilters.spa ? "1" : null,
      whole: draftFilters.whole ? "1" : null,
      accessible: draftFilters.accessibleOnly ? "1" : null,
      online: draftFilters.onlineOnly ? "1" : null,
      features: draftFilters.selectedExtras.length ? draftFilters.selectedExtras.join(",") : null,
      pets: draftFilters.selectedExtras.includes("pets") ? initialParams.get("pets") : null,
      sort: draftFilters.sort === "recommended" && !pathname.replace(/\/$/, "").endsWith("/near-me") ? null : draftFilters.sort,
    }, draftFilters.selectedTypes, draftFilters.area);
    closeFiltersPanel();
  }

  // Popular/geographic discovery is useful on an undated landing page, but it
  // competes with the user's active transactional search (dates, rooms or
  // guests). Keep those suggestions out of result pages so the result flow
  // stays focused and does not look like the query was discarded.
  const hasTransactionalSearch = ["from", "till", "dates", "guests", "adults", "rooms", "bedrooms"].some((key) => {
    const value = searchParams.get(key);
    return value !== null && value.trim() !== "";
  });

  const content = (
      <main id="main-content" className="results-page vacation-results-page" style={embedded ? { minHeight: "calc(100svh - 76px)" } : undefined}><NearbySortStatus state={nearby} />
        {catalogError ? <p className="shell" role="alert">לא ניתן לטעון את המקומות כרגע.</p> : null}
        {(!landing || landing.clientCollectionSchema) && ((!catalogLoading && !catalogError) || properties.length > 0) ? <StructuredData data={collectionSchema(landing?.title || "מקומות נופש בישראל", landing?.description || "מקומות נופש עם תמונות, יחידות ומתקנים. התאמה להרכב האורחים נבדקת מול המקום.", landing?.path || "/search", filtered.map((property) => ({ name: property.name, path: `/business?id=${property.slug}`, image: property.image })))} /> : null}
        {!landing ? <StructuredData data={breadcrumbSchema([{ name: "ראשי", path: "/" }, { name: "נופש", path: "/search" }])} /> : null}
        <UnavailablePlaceNotice world="vacations" />
        <div className="results-search shell"><SearchBox compact openDatesRequest={openDatesRequest} openLocationRequest={openLocationRequest} initialLocation={area === "הכל" ? "כל הארץ" : area} initialGuests={guests} basePath={selectedTypes.length <= 1 ? landing?.path : undefined} vacationType={selectedTypes.length === 1 ? selectedTypes[0] : undefined} /></div>
        <BreadcrumbTrail items={breadcrumbItems} mobileParent={landing?.mobileParent} />
        {!hasTransactionalSearch ? <div className="shell world-popular-searches"><HomeQuickSearches /></div> : null}
        {beforeResults}
        <div className={`shell results-layout airbnb-results-layout ${mapOpen ? "with-map" : ""}`}>
          <aside ref={filterDialog} tabIndex={filtersOpen ? -1 : undefined} id="vacation-search-filters" className={`filter-panel ${filtersOpen ? "open" : ""} ${mapOpen ? "map-mode" : ""}`} aria-label="סינון תוצאות" role={filtersOpen ? "dialog" : undefined} aria-modal={filtersOpen || undefined}>
            <div ref={filterScroll} className="filter-panel__scroll" tabIndex={filtersOpen ? 0 : undefined}>
              <div className="filter-head"><h2>סינון תוצאות</h2><button type="button" onClick={closeFiltersPanel} aria-label="סגירה"><CloseIcon /></button></div>
              <SelectedResultFilters filters={selectedFilterChips(shownFilters)} onClear={resetFilters} />
              {mapOpen && <div className="map-filter-status" aria-live="polite"><PinIcon /><span>האזור שמוצג במפה</span><strong>{area === "הכל" ? "כל הארץ" : area}</strong></div>}
              <fieldset className="vacation-online-filter"><legend>דרך הזמנה</legend><span className="vacation-filter-group-title" aria-hidden="true">דרך הזמנה</span><label><input type="checkbox" checked={shownFilters.onlineOnly} onChange={(event) => changeOnlineFilter(event.target.checked)} /><span>ניתן להזמין אונליין</span></label><p data-no-translate>{translate(undatedSearch ? "מקומות שאפשר להזמין באתר. בחרו תאריכים לבדיקת זמינות ומחיר לשהייה שלכם." : "רק מקומות עם מחיר וזמינות לתאריכים שבחרתם, שאפשר להזמין באתר.")}</p></fieldset>
              {supplierTypeFilterAvailable ? <fieldset className="vacation-type-options"><legend>סוגי אירוח, אפשר לבחור כמה אפשרויות</legend><span className="vacation-filter-group-title" aria-hidden="true">סוגי אירוח, אפשר לבחור כמה אפשרויות</span>{legacyAccommodationTypes.map((item) => <label key={item.label}><input type="checkbox" checked={shownFilters.selectedTypes.includes(item.label)} onChange={() => toggleType(item.label)} /> {item.label}</label>)}</fieldset> : null}
              <div className="vacation-more-filters">
                <fieldset className="vacation-price-filter">
                  <legend>מחיר ללילה</legend><span className="vacation-filter-group-title" aria-hidden="true">מחיר ללילה</span>
                  <p>בחרו את המחיר הנמוך והגבוה שמתאים לכם.</p>
                  <output className="vacation-price-filter__summary" aria-live="polite"><span>מ־<bdi dir="ltr">₪&nbsp;{shownFilters.minPrice.toLocaleString("he-IL")}</bdi></span><i aria-hidden="true">עד</i><span><bdi dir="ltr">₪&nbsp;{shownFilters.maxPrice.toLocaleString("he-IL")}</bdi></span></output>
                  <div className="vacation-price-filter__inputs">
                    <label><span>מחיר מינימלי</span><VacationPriceInput value={shownFilters.minPrice} minimum={VACATION_PRICE_MIN} maximum={shownFilters.maxPrice} emptyValue={VACATION_PRICE_MIN} ariaLabel="מחיר מינימום בשקלים" onEditingChange={setPriceFieldEditing} onValueChange={(nextValue) => changePriceRange(nextValue, shownFilters.maxPrice)} /></label>
                    <span aria-hidden="true">עד</span>
                    <label><span>מחיר מקסימלי</span><VacationPriceInput value={shownFilters.maxPrice} minimum={shownFilters.minPrice} maximum={VACATION_PRICE_MAX} emptyValue={VACATION_PRICE_MAX} ariaLabel="מחיר מקסימום בשקלים" onEditingChange={setPriceFieldEditing} onValueChange={(nextValue) => changePriceRange(shownFilters.minPrice, nextValue)} /></label>
                  </div>
                </fieldset>
                <fieldset className="vacation-bedroom-filter">
                  <legend>מספר חדרי שינה</legend><span className="vacation-filter-group-title" aria-hidden="true">מספר חדרי שינה</span>
                  <p>הציגו מקומות עם מספר חדרי השינה הדרוש לכם לפחות.</p>
                  <ModernSelect label="מספר חדרי שינה" value={String(shownFilters.bedrooms)} onChange={(value) => changeBedrooms(Number(value))} options={[
                    { value: "0", label: "הכול" },
                    { value: "1", label: "חדר שינה אחד ומעלה" },
                    { value: "2", label: "2 חדרי שינה ומעלה" },
                    { value: "3", label: "3 חדרי שינה ומעלה" },
                    { value: "4", label: "4 חדרי שינה ומעלה" },
                    { value: "5", label: "5 חדרי שינה ומעלה" },
                    { value: "6", label: "6 חדרי שינה ומעלה" },
                    ...Array.from({ length: MAX_VACATION_BEDROOMS - 6 }, (_, index) => ({
                      value: String(index + 7),
                      label: `${index + 7} חדרי שינה ומעלה`,
                    })),
                  ]} />
                </fieldset>
                <div className="vacation-extra-groups">{legacyExtraFilterGroups.map((group) => <fieldset key={group.title}><legend>{group.title}</legend><span className="vacation-filter-group-title" aria-hidden="true">{group.title}</span>{group.options.map((item) => <label key={item.id}><input type="checkbox" checked={item.id === "accessible" ? shownFilters.accessibleOnly : shownFilters.selectedExtras.includes(item.id)} onChange={() => toggleExtraFilter(item.id)} /> {item.label}</label>)}</fieldset>)}</div>
              </div>
            </div>
            <div className="filter-panel__actions">
              <button type="button" className="button primary filter-apply" data-no-translate onClick={applyFilters}>{translate(draftResultLabel)}</button>
            </div>
          </aside>

          <section className={`results-list ${pendingQuickFilter ? "is-filtering" : ""}`} aria-label="תוצאות" aria-busy={pendingQuickFilter ? "true" : undefined}>
            <section className="results-heading">
              <div className="vacation-results-heading">
                <div><h1>{translate(landing?.title || (area === "הכל" ? "נופש ברחבי הארץ" : `נופש ב${area}`))}</h1><div className="results-heading__meta">{((!catalogLoading && !catalogError) || properties.length > 0) && !onlineCheckPending && !datedAvailabilityPending && !datedAvailabilityError && !undatedCapabilityUnavailable ? <p className="results-heading__inventory discovery-results-count" aria-live="polite">{inventorySummary}</p> : null}</div></div>
                {!hasTransactionalSearch && vacationRegionByLabel(area) ? <VacationGeographyNav key={area} region={vacationRegionByLabel(area)!} inventory={properties} /> : null}
              </div>
            </section>
            <nav className="search-quick-filters" aria-label="סינון מהיר" aria-busy={pendingQuickFilter ? "true" : undefined}>
              <button type="button" className={activeFilters.length ? "primary-filter active" : "primary-filter"} data-vii-search-filters aria-controls="vacation-search-filters" aria-expanded={filtersOpen} onClick={(event) => openFiltersPanel(event.currentTarget)}><FilterControlIcon /><span>מסננים</span>{activeFilters.length ? <b>{activeFilters.length}</b> : null}</button>
              <button data-quick-filter="online" type="button" className={`${onlineOnly ? "online-booking-quick-filter active" : "online-booking-quick-filter"}${pendingQuickFilter === "online" ? " is-pending" : ""}`} aria-pressed={onlineOnly} aria-busy={pendingQuickFilter === "online" || undefined} disabled={Boolean(pendingQuickFilter)} onClick={(event) => changeOnlineFilter(!onlineOnly, event.currentTarget)}><span>ניתן להזמין אונליין</span><i className="quick-filter-spinner" aria-hidden="true" /></button>
              <button type="button" className={selectedTypes.length ? "active" : ""} data-vii-search-filters aria-controls="vacation-search-filters" aria-expanded={filtersOpen} onClick={(event) => openFiltersPanel(event.currentTarget, "types")}>סוג מקום</button>
              <button type="button" className={minPrice > VACATION_PRICE_MIN || maxPrice < VACATION_PRICE_MAX ? "active" : ""} data-vii-search-filters aria-controls="vacation-search-filters" aria-expanded={filtersOpen} onClick={(event) => openFiltersPanel(event.currentTarget, "more")}>טווח מחיר</button>
              <button data-quick-filter="pool" type="button" className={`${pool ? "active" : ""}${pendingQuickFilter === "pool" ? " is-pending" : ""}`} aria-pressed={pool} aria-busy={pendingQuickFilter === "pool" || undefined} disabled={Boolean(pendingQuickFilter)} onClick={(event) => changeBinaryFilter("pool", !pool, event.currentTarget)}><span>בריכה</span><i className="quick-filter-spinner" aria-hidden="true" /></button>
              <button data-quick-filter="spa" type="button" className={`${spa ? "active" : ""}${pendingQuickFilter === "spa" ? " is-pending" : ""}`} aria-pressed={spa} aria-busy={pendingQuickFilter === "spa" || undefined} disabled={Boolean(pendingQuickFilter)} onClick={(event) => changeBinaryFilter("spa", !spa, event.currentTarget)}><span>ספא וג׳קוזי</span><i className="quick-filter-spinner" aria-hidden="true" /></button>
              {properties.some((property) => property.capacityScope !== "unit" && property.scenario === "single") ? <button data-quick-filter="whole" type="button" className={`${whole ? "active" : ""}${pendingQuickFilter === "whole" ? " is-pending" : ""}`} aria-pressed={whole} aria-busy={pendingQuickFilter === "whole" || undefined} disabled={Boolean(pendingQuickFilter)} onClick={(event) => changeBinaryFilter("whole", !whole, event.currentTarget)}><span>מקום שלם</span><i className="quick-filter-spinner" aria-hidden="true" /></button> : null}
              <button data-quick-filter="accessible" type="button" className={`${accessibleOnly ? "active" : ""}${pendingQuickFilter === "accessible" ? " is-pending" : ""}`} aria-pressed={accessibleOnly} aria-busy={pendingQuickFilter === "accessible" || undefined} disabled={Boolean(pendingQuickFilter)} onClick={(event) => changeBinaryFilter("accessible", !accessibleOnly, event.currentTarget)}><span>נגישות</span><i className="quick-filter-spinner" aria-hidden="true" /></button>
            </nav>
            <span className="sr-only" role="status" aria-live="polite">{pendingQuickFilter ? "מעדכנים את תוצאות החיפוש" : ""}</span>
            {onlineOnly && (!undatedSearch || !resultSet.length || undatedCapabilityUnavailable) ? <div className="online-booking-filter-notice" role={(capabilityUnavailable || datedAvailabilityError) ? "alert" : "status"} aria-busy={onlineCheckPending}>
              <p data-no-translate>{translate(capabilityUnavailable
                ? "לא הצלחנו לאמת כרגע אילו מקומות תומכים בהזמנה אונליין. מוצגים כל המקומות כדי שלא לאבד אפשרויות."
                : undatedSearch
                ? onlineCapabilities.status === "loading" ? "טוענים מקומות להזמנה אונליין..." : onlineCapabilities.status === "error" ? "לא הצלחנו להחיל כרגע את סינון ההזמנה אונליין. מוצגים כל המקומות באזור, בלי סימון הזמנה אונליין." : "לא נמצאו מקומות להזמנה אונליין בבחירה הזו."
                : holidayDetectionPending ? "בודקים את התאריכים והזמינות..." : !selectedStay && !periodSearch ? "בחרו תאריכים תקינים לבדיקת זמינות." : datedAvailabilityError ? "לא הצלחנו לבדוק הזמנה אונליין כרגע." : datedAvailabilityPending ? "בודקים אילו מקומות ניתן להזמין אונליין..." : resultSet.length ? "רק מקומות עם מחיר וזמינות לתאריכים שבחרתם, שאפשר להזמין באתר." : "לא נמצאו מקומות להזמנה אונליין בבחירה הזו.")}</p>
              {!undatedSearch && !holidayDetectionPending && (!selectedStay && !periodSearch || !datedAvailabilityPending && !datedAvailabilityError && !resultSet.length) ? <button className="button secondary" type="button" onClick={() => setOpenDatesRequest((value) => value + 1)}>בחירת תאריכים</button> : null}
              {(capabilityUnavailable || datedAvailabilityError) ? <button className="button secondary" type="button" onClick={() => setOnlineSearchRetry((value) => value + 1)}>לנסות שוב</button> : null}
              {!onlineCheckPending && !resultSet.length ? <button className="button subtle" type="button" onClick={() => changeOnlineFilter(false)}>הסרת סינון הזמנה אונליין</button> : null}
            </div> : null}
            {selectedStay && !onlineOnly && !resultsPending && (datedAvailabilityError || !resultSet.length) ? <div className="online-booking-filter-notice" role={datedAvailabilityError ? "alert" : "status"}>
              <p>{datedAvailabilityError || supplierSearch.stale ? "לא הצלחנו לאמת זמינות כרגע. אפשר לנסות שוב או לבחור תאריכים אחרים." : "לא נמצאו מקומות פנויים בבחירה הזו."}</p>
              {datedAvailabilityError || supplierSearch.stale ? <button className="button secondary" type="button" onClick={() => setOnlineSearchRetry((value) => value + 1)}>לנסות שוב</button> : null}
              {!resultSet.length ? <button className="button subtle" type="button" onClick={() => setOpenDatesRequest((value) => value + 1)}>בחירת תאריכים אחרים</button> : null}
            </div> : null}
            {availabilityDemoActive ? <div className="availability-demo-summary" role="status"><strong>{availabilityDemoCopy[language].title}</strong><span>{availabilityDemoCopy[language].text}</span><small>{selectedStay?.from}{" "}{String.fromCharCode(183)}{" "}{selectedStay?.till}</small></div> : null}
            {periodSearch && !resultsPending ? <div className="availability-demo-summary availability-demo-summary--live" role="status"><strong>{holidaySearchId ? "מקומות פנויים לחג" : flexibleCopy.title}</strong><span>{holidaySearchId ? "מוצגת לכל מקום השהייה הקצרה ביותר שהספק אישר, כולל מקומות עם מינימום של שני לילות ומעלה." : flexibleCopy.text}</span></div> : null}
            {resultsPending && !(onlineOnly && onlineCheckPending) ? <div className="holiday-search-loading" role="status" aria-live="polite" aria-busy="true"><span aria-hidden="true"><i /><i /><i /></span><strong>{datedAvailabilityPending ? "בודקים את התאריכים והזמינות..." : "טוענים מקומות שמתאימים לחיפוש..."}</strong></div> : null}
            {!resultsPending && resultSet.length > filtered.length ? <NearbySearchNotice dated={Boolean(selectedStay || periodSearch)} /> : null}
            {!resultsPending && <div className="results-toolbar">
              <ModernSelect className="results-toolbar__sort discovery-sort-control compact-result-select" compact label="מיון לפי" value={sort} onChange={changeSort} options={vacationSortOptions} />
              <ResultsViewToggle value={viewMode} onChange={setViewMode} />
              {resultSet.length > 0 && <button className={`results-map-control mobile-map-fab ${mapOpen ? "active" : ""}`} type="button" aria-label={mapOpen ? "חזרה לתוצאות" : "הצגת תוצאות על המפה"} aria-pressed={mapOpen} data-map-interactive={mapInteractive} disabled={!mapInteractive} onPointerEnter={preloadListingMap} onFocus={preloadListingMap} onTouchStart={preloadListingMap} onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (mapOpen) closeResultsMap(); else openResultsMap(); }}>
                <MapIcon />
                <span className="results-map-control__desktop">{mapOpen ? "חזרה לתוצאות" : "תצוגה על המפה"}</span>
                <span className="results-map-control__mobile" aria-hidden="true">מפה</span>
              </button>}
            </div>}
            {!resultsPending && guests > 2 && properties.some((property) => property.capacityScope === "unit") ? <SupplierCapacityNotice /> : null}
            {!resultsPending ? <RecommendedPlacesBanner world="vacations" items={filtered.map(property=>({id:property.slug,name:property.name,image:property.image||property.images[0],location:property.location,href:detailHref(property.slug)}))} /> : null}
            {!resultsPending && resultSet.length > 0 && <h2 className="sr-only">{translate("מקומות שמתאימים לחיפוש")}</h2>}
            {!resultsPending && !mapOpen && <ProgressiveResults autoLoad initialCount={initialResultWindow} className={`result-cards results-view results-view--${viewMode}`} resetKey={resultWindowKey} totalCount={displayedResults.length} visibleCount={visibleResults.length} onShowMore={() => setResultWindow((current) => ({ key: resultWindowKey, count: Math.min(displayedResults.length, (current.key === resultWindowKey ? current.count : initialResultWindow) + 9) }))}>{visibleResults.map((property, index) => <PropertyCard prefetchDetails={false} key={property.slug} property={property} catalogStartingPrices={startingPrices[property.slug]} onlineCapability={undatedSearch && hasOnlineCapability(onlineCapabilities.capabilities[property.slug])} selectedStay={selectedStayFor(property.slug)} verifyShortStayMinimum={Boolean(selectedStay && !onlineOnly && requestedRooms.length === 1 && !requestedRooms[0]?.children && !requestedRooms[0]?.infants && property.guests >= supplierGuests)} liveAvailabilityState={liveAvailabilityFor(property.slug)} detailHref={detailHref(property.slug)} priority={index < 3} />)}</ProgressiveResults>}
            {!resultsPending && mapOpen && <div className="airbnb-map-split">
              <MapSplitResultList items={displayedResults} getId={(property) => property.slug} activeId={activeMapPropertyId} className={`airbnb-map-split__results result-cards results-view results-view--${viewMode}`}>{(property) => <PropertyCard prefetchDetails={false} key={property.slug} property={property} catalogStartingPrices={startingPrices[property.slug]} onlineCapability={undatedSearch && hasOnlineCapability(onlineCapabilities.capabilities[property.slug])} selectedStay={selectedStayFor(property.slug)} verifyShortStayMinimum={Boolean(selectedStay && !onlineOnly && requestedRooms.length === 1 && !requestedRooms[0]?.children && !requestedRooms[0]?.infants && property.guests >= supplierGuests)} liveAvailabilityState={liveAvailabilityFor(property.slug)} detailHref={detailHref(property.slug)} mapActive={activeMapPropertyId === property.slug} onActiveChange={(active) => setActiveMapPropertyId(active ? property.slug : null)} />}</MapSplitResultList>
              <div className="airbnb-map-split__map">
                <div className="map-pane-toolbar">
                  <button type="button" className="map-location-control" onClick={() => { closeResultsMap(); window.requestAnimationFrame(() => setOpenLocationRequest((value) => value + 1)); }} aria-label={`שינוי אזור החיפוש, כרגע ${area === "הכל" ? "כל הארץ" : area}`}><PinIcon /><span>אזור החיפוש</span><strong>{area === "הכל" ? "כל הארץ" : area}</strong><small>שינוי</small></button>
                </div>
                <DeferredListingMap focusKey={area} listings={resultSet} initialListings={resultSet} autoLoad detailQuery={detailQuery} priceById={mapPriceById} onClose={closeResultsMap} onVisibleCountChange={setVisibleMapCount} onVisiblePlaceIdsChange={setMapVisibleIds} activePlaceId={activeMapPropertyId} onActivePlaceChange={setActiveMapPropertyId} />
              </div>
            </div>}
            {!resultsPending && !onlineOnly && undatedSearch && !catalogError && (mapOpen && mapVisibleIds ? displayedResults.length === 0 : resultSet.length === 0) && <div className="empty-state"><h2>לא נמצאה התאמה מדויקת או מקום קרוב</h2><p>אפשר לשנות אזור, להפחית את כמות האורחים או להסיר מאפיין.</p><button className="button primary" type="button" onClick={resetFilters}>ניקוי סינונים</button></div>}
            {!resultsPending && !catalogError && !mapOpen && undatedSearch && !bedrooms && selectedTypes.length === 0 && !pool && !spa && !whole && !accessibleOnly && !onlineOnly && !selectedExtras.length ? <RegionalAvailability world="vacation" region={area} guests={guests} embedded /> : null}
            {landing && <>
              <section id="accommodation-guide" className="accommodation-page-guide" aria-labelledby="accommodation-page-guide-title"><h2 id="accommodation-page-guide-title">{landing.guideTitle || `איך בוחרים ${landing.breadcrumb}`}</h2><div>{(landing.guideParagraphs || [landing.description]).map((paragraph, index) => landing.guideHasLegacyHeadings && paragraph.startsWith("## ") ? <h3 key={index}>{paragraph.slice(3)}</h3> : <p key={index}>{paragraph}</p>)}</div></section>
              {landing.faqs?.length ? <section id="accommodation-faq" className="accommodation-page-faq" aria-labelledby="accommodation-page-faq-title"><h2 id="accommodation-page-faq-title">שאלות ותשובות על {landing.breadcrumb}</h2><div>{landing.faqs.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div></section> : null}
              {landing.relatedLinks?.length ? <nav className="accommodation-related-links" aria-labelledby="accommodation-related-links-title"><h2 id="accommodation-related-links-title">עוד חיפושים שיכולים להתאים</h2><div>{landing.relatedLinks.map((item) => <Link key={item.href} href={item.href}>{item.label}</Link>)}</div></nav> : null}
            </>}
          </section>
        </div>
        {!catalogLoading && !catalogError ? <DeferredSearchContent label={furtherSearchLabel} deferUntilNearViewport={!completeInitialCatalog}><SearchAfterResults world="vacation" location={area} inventory={properties} searchSuggestions={contextualSearchSuggestions} hideGuideAndFaq={Boolean(landing)} reviewHighlights={filtered.filter((property) => typeof property.score === "number").sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3).map((property) => ({ name: property.name, href: `/business?id=${property.slug}`, rating: property.score || 0, reviews: property.reviews }))} /></DeferredSearchContent> : null}
        {filtersOpen && <button className="filter-backdrop" aria-label="סגירת סינון" onClick={closeFiltersPanel} />}
      </main>
  );
  return embedded ? content : <PageShell footerTopic={footerTopicForPropertyType(selectedTypes[0] || "הכל")} searchDestination={area === "הכל" ? undefined : area}>{content}</PageShell>;
}

export default function SearchPage() {
  return <SearchExperience />;
}
