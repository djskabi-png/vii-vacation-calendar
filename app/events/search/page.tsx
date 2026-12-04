"use client";
import type { ReactNode } from "react";
import { useNearbySort, NearbySortStatus } from "../../components/use-nearby-sort";
import { ResultsLoading } from "../../components/results-loading";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DeferredListingMap, preloadListingMap } from "../../components/deferred-listing-map";
import { SelectedResultFilters } from "../../components/selected-result-filters";
import { useOverlayScrollbar } from "../../components/use-overlay-scrollbar";
import { ModernSelect } from "../../components/modern-select";
import { StructuredData } from "../../components/structured-data";
import { breadcrumbSchema, collectionSchema } from "../../lib/seo";
import { UnavailablePlaceNotice } from "../../components/unavailable-place-notice";
import { PageShell } from "../../components/page-shell";
import { SearchBox } from "../../components/search-box";
import type { EventPlace } from "../../data/site-data";
import { eventOfferHref, eventPlaceHref } from "../../lib/event-place-href";
import { supplierDisplayDescription } from "../../data/supplier-display-text";
import { usePublishedCatalog } from "../../lib/use-published-catalog";
import { matchesVacationSearchFilter } from "../../lib/vacation-search-filter-index";
import { CloseIcon, MapIcon, PinIcon } from "../../site-header";
import { BreadcrumbTrail } from "../../components/breadcrumb-trail";
import { useRouter, useSearchParams } from "next/navigation";
import { useMapViewState } from "../../components/map-view-state";
import { eventSearchHref, eventCombinationHref, mergeSearchHref } from "../../data/world-search-landings";
import { localizedPath } from "../../i18n/locale-routing";
import { useSiteLanguage } from "../../i18n/locale-provider";
import { SearchAfterResults, type ContextualSearchSuggestion } from "../../components/search-after-results";
import { EventResultCard } from "../../components/event-result-card";
import { useStartingPrices } from "../../lib/use-starting-prices";
import { hasSearchDate, supplierStartingPrice } from "../../lib/supplier-starting-price";
import { ResultsViewToggle, useResultsViewMode } from "../../components/results-view-toggle";
import { matchesSearchLocation, searchLocationOptions } from "../../data/search-taxonomy";
import { useViiLiveSearch } from "../../components/use-vii-live-search";
import { eventLiveCopy } from "../../i18n/vii-live-search-copy";
import { eventSlotCopy } from "../../i18n/event-slot-copy";
import { MapSplitResultList } from "../../components/map-split-result-list";
import type { EventSlot } from "../../lib/vii-live-search";
import { trackSearchResults } from "../../lib/analytics";
import { completePlaceSearchResults, nearbyEventResults, PLACE_SEARCH_MINIMUM_RESULTS } from "../../lib/nearby-recommendations";
import { NearbySearchNotice } from "../../components/nearby-search-notice";
import { useManagedGeography } from "../../components/use-managed-geography";
import { RegionalAvailability } from "../../components/regional-availability";
import { matchesEventVenueType, matchesEventOccasion, matchesEventSearchLocation, eventVenueTypes, normalizeEventVenueType, normalizeEventOccasion, eventFacilityOrder, eventOccasionOrder, eventVenueTypeOrder, orderedEventFacetValues } from "../../lib/event-search-taxonomy";
import { matchesEventAttendance, orderEventResults } from "../../lib/event-discovery-contract";
import {usePublicPromotionWeights} from "../../components/use-public-promotion-weights";
import { RecommendedPlacesBanner } from "../../components/recommended-place-banner";
import { usePublicPromotionFlags } from "../../components/use-public-promotion-weights";
import { turboOrder } from "../../lib/promotion-result-policy";
import { useDocumentSeed } from "../../components/use-document-seed";
import { useStableResultOrder } from "../../components/use-stable-result-order";
import { discoverySortLabel, discoverySortOptions, orderDiscoveryResults, orderGroupedDiscoveryResults, type DiscoverySortKey } from "../../lib/discovery-result-sort";
import { eventMatchesFeatureSelection, eventFeatureSelectionLabel } from "../../lib/event-search-features.ts";
import { managedPresentationHref, managedSearchParams } from "../../lib/managed-search-params";
import type { MapPriceQuote } from "../../lib/map-price";

import { uniqueSearchLocations } from "../../lib/geographic-names";

type EventSortKey = DiscoverySortKey | "capacity";
const EVENT_SORT_VALUES: EventSortKey[] = ["recommended", "nearest", "popular", "price-asc", "price-desc", "rating-desc", "capacity", "name"];

function runtimeEventPlace(value: unknown): EventPlace {
  const place = value as EventPlace;
  return { ...place, description: supplierDisplayDescription(place) };
}

function eventGuestCount(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1000, Math.trunc(value))) : 0;
}

function EventCapacityFilter({ guests, onCommit }: { guests: number; onCommit: (value: number) => void }) {
  const rangeRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? (guests ? String(guests) : "");
  function commit(value: number) {
    setDraft(null);
    const count = eventGuestCount(value);
    if (count !== guests) onCommit(count);
  }
  const commitRange = useEffectEvent((value: number) => commit(value));

  useEffect(() => {
    const range = rangeRef.current;
    if (!range) return;
    // Native change commits at the end of a drag. React's onChange fires on each input tick.
    const onChange = () => commitRange(range.valueAsNumber);
    range.addEventListener("change", onChange);
    return () => range.removeEventListener("change", onChange);
  }, []);

  return <fieldset><legend>כמות משתתפים</legend>
    <div className="event-capacity-filter">
      <input ref={rangeRef} type="range" min="0" max="1000" step="5" value={eventGuestCount(Number(displayed))} aria-label="כמות משתתפים"
        onInput={event => setDraft(event.currentTarget.value)} onPointerCancel={() => setDraft(null)} />
      <input type="number" inputMode="numeric" min="0" max="1000" step="1" value={displayed} placeholder="0" aria-label="הקלדת כמות משתתפים"
        onChange={event => setDraft(event.currentTarget.value)}
        onBlur={event => commit(Number(event.currentTarget.value))}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </div>
  </fieldset>;
}

export default function EventSearchPage({ initialArea, landingTitle, landingDescription, initialSearchParams, managedPath, managedBody, managedFaq, beforeResults }: { initialArea?: string; landingTitle?: string; landingDescription?: string; initialSearchParams?: Record<string, string>; managedPath?: string; managedBody?: string; managedFaq?: Array<{ question: string; answer: string }>; beforeResults?: ReactNode }) {
  const { items: eventPlaces, error: catalogError, loading: catalogLoading } = usePublishedCatalog("events", runtimeEventPlace, undefined, true);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nearby = useNearbySort();
  const { language, translate } = useSiteLanguage();
  const breadcrumbNames = language === "he"
    ? { home: "ראשי", events: "אירועים", results: "מקומות לאירועים" }
    : language === "en"
      ? { home: "Home", events: "Events", results: "Event venues" }
      : language === "ru"
        ? { home: "Главная", events: "Мероприятия", results: "Площадки для мероприятий" }
        : { home: "Accueil", events: "Événements", results: "Lieux événementiels" };
  const documentSeed = useDocumentSeed();
  const promotionWeight=usePublicPromotionWeights("events");
  const promotionFlags=usePublicPromotionFlags("events");
  const managedGeography = useManagedGeography();
  const liveCopy = eventLiveCopy[language];
  const slotCopy = eventSlotCopy[language];
  const searchQuery = searchParams.toString();
  const initialParams = managedSearchParams(searchQuery, initialSearchParams);
  const initialEventFrom = initialParams.get("from");
  const initialGuests = Number(initialParams.get("guests") || 0);
  const [area, setArea] = useState(initialParams.get("location") || (initialArea === "כל הארץ" ? "הכל" : initialArea) || "הכל");
  const [type, setType] = useState(normalizeEventVenueType(initialParams.get("type")));
  const [eventType, setEventType] = useState(normalizeEventOccasion(initialParams.get("eventType")));
  const [facility, setFacility] = useState(initialParams.get("features") || "הכל");
  const [guests, setGuests] = useState(eventGuestCount(initialGuests) || (initialEventFrom ? 20 : 0));
  const [noNoiseLimit, setNoNoiseLimit] = useState(initialParams.get("noise") === "1");
  const [accessibleOnly, setAccessibleOnly] = useState(initialParams.get("accessible") === "1");
  const { mapOpen, mapInteractive, openMap, closeMap } = useMapViewState();
  const { viewMode, setViewMode } = useResultsViewMode("events");
  const [sort, setSort] = useState<EventSortKey>(EVENT_SORT_VALUES.includes((initialParams.get("sort") || nearby.defaultSort) as EventSortKey) ? (initialParams.get("sort") || nearby.defaultSort) as EventSortKey : "recommended");
  const [slot, setSlot] = useState<EventSlot | undefined>(initialParams.get("slot") === "morning" ? "morning" : initialParams.get("slot") === "evening" ? "evening" : undefined);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterScroll = useRef<HTMLDivElement>(null);
  useOverlayScrollbar(filterScroll, filtersOpen);
  const [mapVisibleIds, setMapVisibleIds] = useState<string[] | null>(null);
  const [activeMapPlaceId, setActiveMapPlaceId] = useState<string | null>(null);
  const [liveRetry, setLiveRetry] = useState(0);

  function updateUrl(updates: Record<string, string | null>) {
    if (updates.guests !== undefined && Object.keys(updates).length === 1) {
      const url = new URL(window.location.href);
      if (updates.guests === null) url.searchParams.delete("guests");
      else url.searchParams.set("guests", updates.guests);
      if (url.href === window.location.href) return;
      const scrollY = window.scrollY;
      window.history.pushState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          // Results reflow can move the browser's scroll anchor after the commit.
          if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(window.scrollX, scrollY);
        });
      });
      return;
    }
    const presentationHref = managedPresentationHref(managedPath, searchQuery, updates);
    if (presentationHref) { router.push(localizedPath(presentationHref, language), { scroll: false }); return; }
    const params = managedSearchParams(window.location.search, initialSearchParams);
    Object.entries(updates).forEach(([key, value]) => value === null ? params.delete(key) : params.set(key, value));
    const requestedArea = updates.location === undefined ? area : updates.location || "הכל";
    if (window.location.pathname.replace(/\/$/, "").endsWith("/near-me")) {
      if (requestedArea === "הכל" || requestedArea === "כל הארץ") params.delete("location"); else params.set("location", requestedArea);
      router.push(`${window.location.pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
      return;
    }
    params.delete("location");
    const requestedType = normalizeEventVenueType(params.get('type'));
    const path = requestedType !== 'הכל' ? eventCombinationHref(requestedArea, requestedType) : eventSearchHref(requestedArea);
    if (requestedType !== 'הכל') params.delete('type');
    router.push(localizedPath(mergeSearchHref(path, params), language), { scroll: false });
  }

  function changeFilter(key: "location" | "type" | "eventType" | "features" | "guests" | "noise" | "accessible" | "sort" | "slot", value: string | boolean | number) {
    if (key === "location") setArea(String(value));
    if (key === "type") { value = normalizeEventVenueType(String(value)); setType(value); }
    if (key === "eventType") setEventType(String(value));
    if (key === "features") setFacility(String(value));
    if (key === "guests") setGuests(Number(value));
    if (key === "noise") setNoNoiseLimit(Boolean(value));
    if (key === "accessible") setAccessibleOnly(Boolean(value));
    if (key === "sort") setSort(EVENT_SORT_VALUES.includes(String(value) as EventSortKey) ? String(value) as EventSortKey : "recommended");
    if (key === "slot") setSlot(value === "morning" || value === "evening" ? value : undefined);
    const isDefault = value === false || value === 0 || value === "" || value === "הכל" || (value === "recommended" && !window.location.pathname.replace(/\/$/, "").endsWith("/near-me"));
    updateUrl({ [key]: isDefault ? null : String(value === true ? 1 : value) });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = managedSearchParams(window.location.search, initialSearchParams);
      const requestedArea = params.get("location");
      const requestedGuests = Number(params.get("guests") || 0);
      setArea(requestedArea && requestedArea !== "כל הארץ" ? requestedArea : initialArea && initialArea !== "כל הארץ" ? initialArea : "הכל");
      setGuests(eventGuestCount(requestedGuests) || (params.get("from") ? 20 : 0));
      setType(normalizeEventVenueType(params.get("type")));
      setEventType(normalizeEventOccasion(params.get("eventType")));
      setFacility(params.get("features") || "הכל");
      setNoNoiseLimit(params.get("noise") === "1");
      setAccessibleOnly(params.get("accessible") === "1");
      setSort(EVENT_SORT_VALUES.includes((params.get("sort") || nearby.defaultSort) as EventSortKey) ? (params.get("sort") || nearby.defaultSort) as EventSortKey : "recommended");
      setSlot(params.get("slot") === "morning" ? "morning" : params.get("slot") === "evening" ? "evening" : undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [nearby.defaultSort, initialArea, searchQuery, initialSearchParams]);

  const areas = useMemo(() => ["הכל", ...uniqueSearchLocations([
    ...searchLocationOptions("events").filter((value) => value !== "כל הארץ"),
    ...managedGeography.map((node) => node.title),
    ...eventPlaces.flatMap((place) => [place.area, place.location]),
  ].filter(Boolean))], [eventPlaces, managedGeography]);
  const eventFrom = searchParams.get("from");
  const undatedSearch = !hasSearchDate(searchParams);
  const startingPrices = useStartingPrices("events", undatedSearch);
  const sortModel = useMemo(() => ({
    distance: nearby.distance,
    id: (place: EventPlace) => place.slug,
    promotionWeight:(place:EventPlace)=>promotionWeight(place.slug),
    name: (place: EventPlace) => place.name,
    price: (place: EventPlace) => supplierStartingPrice(startingPrices[place.slug] ?? place) || undefined,
    rating: (place: EventPlace) => place.score,
    popularity: (place: EventPlace) => place.reviews,
    priority: (place: EventPlace) => {
      if (undatedSearch) {
        const startingPricePriority = supplierStartingPrice(startingPrices[place.slug] ?? place) ? 0 : 1;
        return startingPricePriority;
      }
      return 0;
    },
  }), [startingPrices, undatedSearch, nearby.origin,promotionWeight]);
  const sortOptions = useMemo(() => {
    const common = discoverySortOptions(eventPlaces, sortModel, language);
    if (!eventPlaces.some((place) => place.capacityScope !== "unit")) return common;
    return [...common.slice(0, -1), { value: "capacity", label: language === "he" ? "קיבולת גבוהה" : language === "en" ? "Highest capacity" : language === "ru" ? "Наибольшая вместимость" : "Plus grande capacité" }, common[common.length - 1]];
  }, [eventPlaces, language, sortModel]);
  const eventTo = searchParams.get("to") || eventFrom;
  const availabilityGuests = eventGuestCount(initialGuests) || (eventFrom ? 20 : 0);
  const routeSlot = initialParams.get("slot");
  const availabilitySlot = routeSlot === "morning" || routeSlot === "evening" ? routeSlot : undefined;
  const datedEventSearch = Boolean(eventFrom && eventTo && availabilityGuests > 0);
  const supplierSearch = useViiLiveSearch("events", availabilityGuests > 0 ? eventFrom : null, availabilityGuests > 0 ? eventTo : null, availabilityGuests, undefined, undefined, availabilitySlot, liveRetry, false, undefined, datedEventSearch);
  const eventAvailabilityPending = datedEventSearch && supplierSearch.status === "loading";
  const eventAvailabilityError = datedEventSearch && supplierSearch.status === "error";
  const resultsPending = catalogLoading || eventAvailabilityPending;

  useEffect(() => {
    if (!eventFrom || searchParams.get("guests")) return;
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.has("guests") || url.searchParams.get("from") !== eventFrom) return;
      url.searchParams.set("guests", String(availabilityGuests));
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [eventFrom, availabilityGuests, searchParams]);
  const supplierStatus = (slug: string) => {
    if (!eventFrom || !eventTo || !guests || !/^event-\d+$/.test(slug)) return null;
    if (supplierSearch.status !== "ready") return null;
    const result = supplierSearch.results[Number(slug.slice(6))];
    if (result?.available === false) return liveCopy.unavailable;
    if (result?.available === true && result.total && result.from && result.slot) return `${liveCopy.available(result.total, 0, result.from, result.start || "")} · ${slotCopy[result.slot]}`;
    if (result?.available === true) return liveCopy.availableNoPrice;
    return liveCopy.unknown;
  };
  const detailHref = (place: (typeof eventPlaces)[number]) => {
    const offer = supplierSearch.results[Number(place.slug.slice(6))];
    return eventFrom && guests > 0
      ? eventOfferHref(place, new URLSearchParams({ from: offer?.from || eventFrom, guests: String(guests), ...(offer?.slot || slot ? { slot: offer?.slot || slot! } : {}) }))
      : eventPlaceHref(place);
  };
  const types = useMemo(() => ["הכל", ...orderedEventFacetValues(eventPlaces.flatMap(eventVenueTypes), eventVenueTypeOrder)], [eventPlaces]);
  const eventTypes = useMemo(() => ["הכל", ...orderedEventFacetValues(eventPlaces.flatMap((place) => place.eventTypes), eventOccasionOrder)], [eventPlaces]);
  const facilities = useMemo(() => ["הכל", ...orderedEventFacetValues(eventPlaces.flatMap((place) => place.eventFacilityLabels ?? place.features), eventFacilityOrder)], [eventPlaces]);
  const matchesHardFilters = (place: EventPlace) => matchesEventVenueType(place, type)
    && matchesEventOccasion(place, eventType)
    && eventMatchesFeatureSelection(place, facility)
    && matchesEventAttendance(place, guests)
    && (!noNoiseLimit || eventMatchesFeatureSelection(place, "ללא הגבלת רעש"))
    && (!accessibleOnly || matchesVacationSearchFilter(place, "accessible"));
  const filtered = useMemo(() => {
    return eventPlaces.filter((place) => matchesEventSearchLocation(place, area) && matchesHardFilters(place));
  }, [accessibleOnly, area, eventFrom, eventPlaces, eventType, eventTypes, facilities, facility, guests, noNoiseLimit, supplierSearch.results, supplierSearch.status, type, types]);

  const nearbyRecovery = useMemo(() => {
    if (filtered.length >= PLACE_SEARCH_MINIMUM_RESULTS || area === "הכל" || area === "כל הארץ") return [];
    // Broaden geography only. Availability affects truthful ordering, never catalog inclusion.
    const eligible = eventPlaces.filter((place) => matchesHardFilters(place));
    return nearbyEventResults(eligible, area, filtered.length, managedGeography);
  }, [accessibleOnly, area, eventFrom, eventPlaces, eventType, eventTypes, facilities, facility, filtered.length, guests, managedGeography, noNoiseLimit, supplierSearch.results, supplierSearch.status, type, types]);
  const rankedResults = useMemo(() => {
    const complete = completePlaceSearchResults(filtered, nearbyRecovery, (place) => place.slug);
    if (sort === "capacity") return [...complete].sort((first, second) => second.guests - first.guests || first.name.localeCompare(second.name, "he"));
    const baseOrdered = sort==='recommended'?orderGroupedDiscoveryResults(filtered,nearbyRecovery,sort,`${documentSeed}:event-search`,sortModel,place=>place.slug):orderDiscoveryResults(complete, sort, `${documentSeed}:event-search`, sortModel);
    const ordered = datedEventSearch ? orderEventResults(baseOrdered, (place) => { const result = supplierSearch.results[Number(place.slug.slice(6))]; return { id: place.slug, available: result?.available, price: result?.total }; }) : baseOrdered;
    const exact = new Set(filtered.map(place=>place.slug));
    return turboOrder(ordered,"events",ordered.flatMap(place=>{const value=promotionFlags(place.slug);return value?[value]:[];}),!eventFrom&&sort==="recommended",place=>place.slug,place=>exact.has(place.slug)?0:1);
  }, [documentSeed, filtered, nearbyRecovery, sort, sortModel, eventFrom, promotionWeight, promotionFlags, datedEventSearch, supplierSearch.results]);
  const resultSet = useStableResultOrder(
    rankedResults, JSON.stringify([area, type, eventType, facility, guests, noNoiseLimit, accessibleOnly, eventFrom, eventTo, slot, sort, liveRetry]),
    "slug", sort === "recommended" || sort === "popular", !resultsPending,
  );
  const mapPriceById = Object.fromEntries(resultSet.flatMap<[string, MapPriceQuote]>((place) => {
    if (datedEventSearch && /^event-\d+$/.test(place.slug)) {
      const result = supplierSearch.results[Number(place.slug.slice("event-".length))];
      if (result?.available === true && typeof result.total === "number" && result.total > 0) {
        return [[place.slug, { amount: result.total, mode: "stay_total" }]];
      }
      return [];
    }
    const amount = undatedSearch ? supplierStartingPrice(startingPrices[place.slug] ?? place) : null;
    return amount ? [[place.slug, { amount, mode: "from" }]] : [];
  })) as Record<string, MapPriceQuote>;

  const displayed = useMemo(() => {
    if (!mapOpen || !mapVisibleIds) return resultSet;
    const visible = new Set(mapVisibleIds);
    return resultSet.filter((place) => visible.has(place.slug));
  }, [resultSet, mapOpen, mapVisibleIds]);

  useEffect(() => {
    if (catalogLoading || catalogError || eventAvailabilityPending || eventAvailabilityError) return;
    const timer = window.setTimeout(() => trackSearchResults({
      world: "events",
      location: area,
      hasDate: Boolean(eventFrom),
      resultCount: resultSet.length,
      filters: {
        ...(type !== "הכל" ? { type } : {}),
        ...(eventType !== "הכל" ? { eventType } : {}),
        ...(facility !== "הכל" ? { features: facility } : {}),
        ...(guests ? { guests } : {}),
        ...(noNoiseLimit ? { noise: true } : {}),
        ...(accessibleOnly ? { accessible: true } : {}),
      },
    }), 650);
    return () => window.clearTimeout(timer);
  }, [accessibleOnly, area, catalogError, catalogLoading, eventAvailabilityError, eventAvailabilityPending, eventFrom, eventType, facility, resultSet.length, guests, slot, noNoiseLimit, type]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setMapVisibleIds(null); setActiveMapPlaceId(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [accessibleOnly, area, eventType, facility, guests, noNoiseLimit, sort, type]);

  function toggleResultsMap() {
    setMapVisibleIds(null);
    if (mapOpen) { setActiveMapPlaceId(null); closeMap(); }
    else openMap();
  }

  function closeResultsMap() {
    setMapVisibleIds(null);
    setActiveMapPlaceId(null);
    closeMap();
  }

  function reset() { const datedGuests = eventFrom ? 20 : 0; setArea("הכל"); setType("הכל"); setEventType("הכל"); setFacility("הכל"); setGuests(datedGuests); setNoNoiseLimit(false); setAccessibleOnly(false); setSort("recommended"); setSlot(undefined); updateUrl({ location: null, type: null, eventType: null, features: null, guests: datedGuests ? String(datedGuests) : null, noise: null, accessible: null, sort: null, hours: null, slot: null }); }

  const selectedFilters = [
    area !== "הכל" ? { id: "area", label: area, remove: () => changeFilter("location", "הכל") } : null,
    type !== "הכל" ? { id: "type", label: type, remove: () => changeFilter("type", "הכל") } : null,
    eventType !== "הכל" ? { id: "event", label: eventType, remove: () => changeFilter("eventType", "הכל") } : null,
    facility !== "הכל" ? { id: "feature", label: eventFeatureSelectionLabel(facility), remove: () => changeFilter("features", "הכל") } : null,
    slot ? { id: "slot", label: slotCopy[slot], remove: () => changeFilter("slot", "") } : null,
    guests > (eventFrom ? 20 : 0) ? { id: "guests", label: `${guests} משתתפים`, remove: () => changeFilter("guests", eventFrom ? 20 : 0) } : null,
    noNoiseLimit ? { id: "noise", label: "ללא הגבלת רעש", remove: () => changeFilter("noise", false) } : null,
    accessibleOnly ? { id: "access", label: "נגישות לנכים", remove: () => changeFilter("accessible", false) } : null,
  ];
  const eventBreadcrumbFilters = [area !== "הכל" ? area : null, types.includes(type) && type !== "הכל" ? type : null, eventTypes.includes(eventType) && eventType !== "הכל" ? eventType : null, facility !== "הכל" ? eventFeatureSelectionLabel(facility) : null].filter((item): item is string => Boolean(item));
  const eventHeading = `${types.includes(type) && type !== "הכל" ? type : "מקומות לאירועים"}${eventTypes.includes(eventType) && eventType !== "הכל" ? ` ל${eventType}` : ""}${area !== "הכל" ? ` ב${area}` : " בישראל"}`;
  const contextualSearchSuggestions: ContextualSearchSuggestion[] = [
    ...types.filter((item) => item !== "הכל" && item !== type).map((item) => ({ label: item, params: { type: item } })),
    ...eventTypes.filter((item) => item !== "הכל" && item !== eventType).map((item) => ({ label: item, params: { eventType: item } })),
    ...facilities.filter((item) => item !== "הכל" && item !== facility).slice(0, 8).map((item) => ({ label: item, params: { features: item } })),
    ...(!noNoiseLimit ? [{ label: "ללא הגבלת רעש", params: { noise: "1" } as Record<string, string | null> }] : []),
    ...(!accessibleOnly ? [{ label: "מקומות נגישים", params: { accessible: "1" } as Record<string, string | null> }] : []),
  ];
  const hasTransactionalSearch = Boolean(eventFrom || guests || type !== "הכל" || eventType !== "הכל" || facility !== "הכל" || noNoiseLimit || accessibleOnly || slot);
  const eventAvailabilityNeedsRetry = eventAvailabilityError || (supplierSearch.stale && !resultSet.length);

  return (
    <PageShell variant="events" searchDestination={area === "הכל" ? undefined : area}><NearbySortStatus state={nearby} />
      <main id="main-content" className="results-page events-results-page">
        {managedPath ? <>
          <StructuredData data={breadcrumbSchema([
            { name: breadcrumbNames.home, path: localizedPath("/", language) },
            { name: breadcrumbNames.events, path: localizedPath("/events", language) },
            { name: landingTitle || eventHeading, path: localizedPath(managedPath, language) },
          ])} />
          <StructuredData data={collectionSchema(
            landingTitle || eventHeading,
            landingDescription || "מקומות לאירועים עם תמונות ומתקנים. התאמה לכמות המשתתפים נבדקת מול המקום.",
            localizedPath(managedPath, language),
            filtered.map((place) => ({ name: place.name, path: localizedPath(eventPlaceHref(place), language), image: place.image })),
          )} />
        </> : !initialArea ? <>
          <StructuredData data={breadcrumbSchema([
            { name: breadcrumbNames.home, path: localizedPath("/", language) },
            { name: breadcrumbNames.events, path: localizedPath("/events", language) },
            { name: breadcrumbNames.results, path: localizedPath("/events/search", language) },
          ])} />
          <StructuredData data={collectionSchema("מקומות לאירועים בישראל", "מקומות לאירועים עם תמונות ומתקנים. התאמה לכמות המשתתפים נבדקת מול המקום.", localizedPath("/events/search", language), filtered.map((place) => ({ name: place.name, path: localizedPath(eventPlaceHref(place), language), image: place.image })))} />
        </> : null}
        <UnavailablePlaceNotice world="events" />
        {catalogError ? <p className="shell" role="alert">לא ניתן לטעון את המקומות כרגע.</p> : null}
        <div className="results-search shell"><SearchBox mode="events" compact initialLocation={area === "הכל" ? undefined : area} initialGuests={guests || undefined} /></div>
        <BreadcrumbTrail items={managedPath?.endsWith("/near-me") ? [{ name:"ראשי",path:"/" },{ name:"אירועים",path:"/events" },{ name:landingTitle || "מקומות לאירועים קרובים אליי" }] : [{ name: "ראשי", path: "/" }, { name: "אירועים", path: "/events" }, { name: "מקומות לאירועים", path: eventBreadcrumbFilters.length ? "/events/search" : undefined }, ...(eventBreadcrumbFilters.length ? [{ name: eventBreadcrumbFilters.join(" · ") }] : [])]} />
        {beforeResults}
      <div className="shell event-results-layout">
          <aside id="event-result-filters" className={`filter-panel ${filtersOpen ? "open" : ""}`} aria-label="סינון תוצאות אירועים" role={filtersOpen ? "dialog" : undefined} aria-modal={filtersOpen || undefined}>
            <div ref={filterScroll} className="filter-panel__scroll" tabIndex={filtersOpen ? 0 : undefined}><div className="filter-head"><h2>סינון</h2><button type="button" onClick={() => setFiltersOpen(false)} aria-label="סגירת סינון"><CloseIcon /></button></div>
              <SelectedResultFilters filters={selectedFilters} onClear={reset} />
              <ModernSelect retainSelectedOption label="אזור" value={area} onChange={(value) => changeFilter("location", value)} options={areas.map((item) => ({ value: item, label: item }))} />
              <ModernSelect retainSelectedOption label="סוג מקום" value={type} onChange={(value) => changeFilter("type", value)} options={types.map((item) => ({ value: item, label: item }))} />
              <ModernSelect retainSelectedOption label="סוג אירוע" value={eventType} onChange={(value) => changeFilter("eventType", value)} options={eventTypes.map((item) => ({ value: item, label: item }))} />
              <ModernSelect label="מתקנים ושירותים" value={facility} onChange={(value) => changeFilter("features", value)} options={[...facilities.map((item) => ({ value: item, label: item })), ...(facility !== "הכל" && !facilities.includes(facility) ? [{ value: facility, label: eventFeatureSelectionLabel(facility) }] : [])]} />
              <ModernSelect label={slotCopy.label} value={slot || "both"} onChange={(value) => changeFilter("slot", value === "both" ? "" : value)} options={[{ value: "both", label: slotCopy.both }, { value: "morning", label: slotCopy.morning }, { value: "evening", label: slotCopy.evening }]} />
              <EventCapacityFilter guests={guests} onCommit={value => changeFilter("guests", value || (eventFrom ? 20 : 0))} />
              <label><input type="checkbox" checked={noNoiseLimit} onChange={(event) => changeFilter("noise", event.target.checked)} /> ללא הגבלת רעש</label>
              <label><input type="checkbox" checked={accessibleOnly} onChange={(event) => changeFilter("accessible", event.target.checked)} /> נגישות לנכים</label>
            </div>
            <div className="filter-panel__actions"><button className="button primary filter-apply" type="button" onClick={() => setFiltersOpen(false)}>{`הצגת ${filtered.length} מקומות`}</button>
            </div>
          </aside>
          <section data-vii-events-search-results tabIndex={-1} className={`event-list results-view results-view--${viewMode}${mapOpen ? " event-list--map-open" : ""}`}>
            <section className="results-heading"><div><h1>{landingTitle && (initialSearchParams || area === initialArea && type === "הכל" && eventType === "הכל") ? landingTitle : eventHeading}</h1><div className="results-heading__meta">{!resultsPending && !eventAvailabilityError ? <p className="discovery-results-count">{displayed.length} מקומות מתאימים לחיפוש</p> : null}{landingDescription && (initialSearchParams || area === initialArea && type === "הכל" && eventType === "הכל") ? <p>{landingDescription}</p> : null}</div></div></section>
            {datedEventSearch && !resultsPending && (eventAvailabilityNeedsRetry || !resultSet.length) ? <div className="online-booking-filter-notice" role={eventAvailabilityNeedsRetry ? "alert" : "status"}>
              <p>{eventAvailabilityNeedsRetry ? "לא הצלחנו לבדוק זמינות כרגע. אפשר לנסות שוב או לשנות את החיפוש." : "לא נמצאו מקומות פנויים בבחירה הזו."}</p>
              {eventAvailabilityNeedsRetry ? <button className="button secondary" type="button" onClick={() => setLiveRetry((value) => value + 1)}>לנסות שוב</button> : null}
            </div> : null}
            {!resultsPending && resultSet.length > filtered.length ? <NearbySearchNotice dated={Boolean(eventFrom)} /> : null}
            <div className="results-toolbar"><div className="results-toolbar__actions"><button type="button" className={`event-filter-toggle ${filtersOpen ? "active" : ""}`} aria-controls="event-result-filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg><span>סינון</span></button><ResultsViewToggle value={viewMode} onChange={setViewMode} />{resultSet.length > 0 && <button className={`results-map-control mobile-map-fab ${mapOpen ? "active" : ""}`} type="button" aria-label={mapOpen ? "חזרה לתוצאות" : "הצגת תוצאות על המפה"} aria-pressed={mapOpen} data-map-interactive={mapInteractive} disabled={!mapInteractive} onPointerEnter={preloadListingMap} onFocus={preloadListingMap} onTouchStart={preloadListingMap} onClick={toggleResultsMap}><MapIcon /><span className="results-map-control__desktop">{mapOpen ? "חזרה לתוצאות" : "תצוגה על המפה"}</span><span className="results-map-control__mobile" aria-hidden="true">מפה</span></button>}</div><ModernSelect className="results-toolbar__sort discovery-sort-control compact-result-select" compact label={discoverySortLabel(language)} value={sort} onChange={(value) => changeFilter("sort", value)} options={sortOptions} /></div>
            {resultsPending ? <ResultsLoading label={translate(eventAvailabilityPending ? "בודקים אילו מקומות פנויים למועד ולכמות המשתתפים שבחרתם..." : "טוענים מקומות שמתאימים לחיפוש...")} /> : null}
            {!resultsPending && <RecommendedPlacesBanner world="events" items={filtered.map(place=>({id:place.slug,name:place.name,image:place.image,location:place.location,href:detailHref(place)}))} />}
            {!resultsPending && (mapOpen ? <div className="airbnb-map-split event-map-split"><MapSplitResultList items={displayed} getId={(place) => place.slug} activeId={activeMapPlaceId} className={`airbnb-map-split__results event-map-results results-view results-view--${viewMode}`}>{(place) => <EventResultCard key={place.slug} place={place} href={detailHref(place)} supplierStatus={supplierStatus(place.slug)} startingPrice={undatedSearch ? supplierStartingPrice(startingPrices[place.slug] ?? place) : null} mapActive={activeMapPlaceId === place.slug} onActiveChange={(active) => setActiveMapPlaceId(active ? place.slug : null)} />}</MapSplitResultList><div className="airbnb-map-split__map event-map-pane"><DeferredListingMap focusKey={area} listings={resultSet} mode="events" autoLoad priceById={mapPriceById} onClose={closeResultsMap} onVisiblePlaceIdsChange={setMapVisibleIds} activePlaceId={activeMapPlaceId} onActivePlaceChange={setActiveMapPlaceId} /></div></div> : displayed.map((place) => <EventResultCard key={place.slug} place={place} href={detailHref(place)} supplierStatus={supplierStatus(place.slug)} startingPrice={undatedSearch ? supplierStartingPrice(startingPrices[place.slug] ?? place) : null} />))}
            {!datedEventSearch && !catalogLoading && !catalogError && displayed.length === 0 && <div className="empty-state"><h2>לא נמצאה התאמה או מקום קרוב</h2><p>אפשר להפחית את כמות המשתתפים או להסיר סינון.</p><button className="button primary" type="button" onClick={reset}>ניקוי סינונים</button></div>}
            {!resultsPending && !mapOpen && !eventFrom && type === "הכל" && eventType === "הכל" && facility === "הכל" && !noNoiseLimit && !accessibleOnly ? <RegionalAvailability world="events" region={area} guests={guests || 20} embedded /> : null}
          </section>
        </div>
        {!catalogLoading && !catalogError && !hasTransactionalSearch ? <SearchAfterResults world="events" location={area} inventory={eventPlaces} searchSuggestions={contextualSearchSuggestions} /> : null}
        {managedBody ? <section className="section shell managed-search-editorial" aria-labelledby="managed-event-content"><h2 id="managed-event-content">מה חשוב לדעת</h2>{managedBody.split(/\n{2,}/).filter(Boolean).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section> : null}
        {managedFaq?.length ? <section className="section shell managed-search-faq" aria-labelledby="managed-event-faq"><h2 id="managed-event-faq">שאלות נפוצות</h2>{managedFaq.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section> : null}
        {filtersOpen && <button className="filter-backdrop" aria-label="סגירת סינון" onClick={() => setFiltersOpen(false)} />}
      </main>
    </PageShell>
  );
}
