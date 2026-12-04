"use client";
import { useNearbySort, NearbySortStatus } from "./use-nearby-sort";
import { ResultsLoading } from "./results-loading";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { DiscoveryItem } from "../data/world-data";
import { MapIcon } from "../site-header";
import { DiscoveryCard } from "./discovery-card";
import { DeferredDiscoveryMap, preloadListingMap } from "./deferred-listing-map";
import Link from "next/link";
import { spaLandings } from "../data/spa-landings";
import { useMapViewState } from "./map-view-state";
import { spaSearchHref, spaSearchStateFromValues, spaItemMatchesSearch, spaSelectedAudience, type SpaSearchAudienceId } from "../data/spa-search-landings";
import { discoveryPlacePath } from "../lib/public-url";
import { selectedSpaPackageServices } from "../data/spa-landings";
import { pricedSpaSearchItem, spaPriceQuery } from "../lib/spa-search-prices";
import "../worlds/spa/styles/spa-search-prices.css";
import { localizedPath } from "../i18n/locale-routing";
import { useSiteLanguage } from "../i18n/locale-provider";
import { ResultsViewToggle, useResultsViewMode } from "./results-view-toggle";
import { ProgressiveResults } from "./progressive-results";
import { trackSearchResults } from "../lib/analytics";
import { nearbySearchRecommendations, completePlaceSearchResults, PLACE_SEARCH_MINIMUM_RESULTS } from "../lib/nearby-recommendations";
import { useManagedGeography } from "./use-managed-geography";
import { NearbySearchNotice } from "./nearby-search-notice";
import { publicAvailabilityNotice } from "../lib/public-availability-notice";
import { spaSearchDateMode } from "../lib/spa-deal-window";
import type { SpaSearchAvailabilitySeed } from "../lib/spa-search-availability";
import { matchesSearchLocation } from "../data/search-taxonomy";
import { SelectedResultFilters } from "./selected-result-filters";
import { ModernSelect } from "./modern-select";
import {usePublicPromotionWeights} from "./use-public-promotion-weights";
import {usePublicPromotionFlags} from "./use-public-promotion-weights";
import {turboOrder} from "../lib/promotion-result-policy";
import { RecommendedPlacesBanner } from "./recommended-place-banner";
import { useDocumentSeed } from "./use-document-seed";
import { useStableResultOrder } from "./use-stable-result-order";
import { discoverySortLabel, discoverySortOptions, numericPriceLabel, orderDiscoveryResults, orderGroupedDiscoveryResults, type DiscoverySortKey } from "../lib/discovery-result-sort";
import { MapSplitResultList } from "./map-split-result-list";
import { useSpaCatalogItems, useSpaCatalogLoading } from "./spa-catalog-context";

const spaFilters = spaLandings;

const spaAudiences = {
  single: { label: "יחיד", terms: ["יחיד", "אישי"] },
  couple: { label: "זוגי", terms: ["זוג", "זוגי", "זוגיות"] },
  group: { label: "קבוצה", terms: ["קבוצה", "קבוצות"] },
  "day-pass": { label: "יום כיף", terms: ["יום כיף"] },
} as const;

type SpaAudienceId = SpaSearchAudienceId;

function SpaFilterIcon({ id }: { id: string }) {
  const shared = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

  if (id === "hotel") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M4 21V7h10v14M8 11h2m-2 4h2m-2 4h2M14 12h6v9m-3-6v2" /></svg>;
  if (id === "boutique") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M12 3c.8 4.3 3.2 6.7 7 7.5-3.8.8-6.2 3.2-7 7.5-.8-4.3-3.2-6.7-7-7.5C8.8 9.7 11.2 7.3 12 3Z" /><path d="M19 3v4m-2-2h4" /></svg>;
  if (["pool", "indoor-pool", "outdoor-pool", "heated-pool"].includes(id)) return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M3 11h18M5 7h4v4m4-6h4v6M3 16c2 0 2 1.5 4 1.5S9 16 11 16s2 1.5 4 1.5S17 16 19 16s2 1.5 2 1.5" /></svg>;
  if (id === "jacuzzi") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><circle cx="7" cy="6" r="2" /><circle cx="14" cy="4" r="1.5" /><circle cx="18" cy="8" r="2" /><path d="M3 13h18v2a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6v-2Z" /></svg>;
  if (id === "sauna" || id === "hammam") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M7 4c-2 2 2 3 0 5s2 3 0 5m5-10c-2 2 2 3 0 5s2 3 0 5m5-10c-2 2 2 3 0 5s2 3 0 5M4 19h16" /></svg>;
  if (id === "gym") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M3 9v6m3-8v10m12-10v10m3-8v6M6 12h12" /></svg>;
  if (id === "couples") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M20.5 5.8c-2.1-2.2-5.5-1.7-7.1.7L12 8.4l-1.4-1.9C9 4.1 5.6 3.6 3.5 5.8 1.1 8.3 1.7 12.2 4 14.4L12 22l8-7.6c2.3-2.2 2.9-6.1.5-8.6Z" /></svg>;
  if (id === "day-pass") return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><circle cx="12" cy="12" r="4" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true" {...shared}><path d="M5 4h12v7a6 6 0 0 1-12 0V4Zm12 2h1a3 3 0 0 1 0 6h-1M4 21h15" /><path d="M8 1v3m4-3v3" /></svg>;
}

type WorldMapResultOptions = { items: DiscoveryItem[]; activeSpaFilter?: string; initialLocation?: string; initialSpaAudience?: string; initialSpaFilters?: string[]; initialSpaAvailability?: SpaSearchAvailabilitySeed | null };

function SpaResults({ items: initialItems, activeSpaFilter, initialLocation, initialSpaAudience, initialSpaFilters, initialSpaAvailability }: WorldMapResultOptions) {
  const items = useSpaCatalogItems() ?? initialItems;
  const catalogLoading = useSpaCatalogLoading();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language, translate } = useSiteLanguage();
  const documentSeed = useDocumentSeed();
  const promotionWeight=usePublicPromotionWeights("spa");
  const promotionFlags=usePublicPromotionFlags("spa");
  const searchQuery = searchParams.toString();
  const requestedLocation = searchParams.get("location") || initialLocation || "כל הארץ";
  const requestedAudience = searchParams.get("spaFor") || initialSpaAudience;
  const requestedDate = searchParams.get("date") || "";
  const [minimumPrice,setMinimumPrice]=useState(searchParams.get("minPrice")||"");
  const [maximumPrice,setMaximumPrice]=useState(searchParams.get("maxPrice")||"");
  const [priceError,setPriceError]=useState(false);
  const requestedMinPrice=Math.max(0,Number(searchParams.get("minPrice"))||0);
  const requestedMaxPrice=searchParams.has("maxPrice")?Math.max(0,Number(searchParams.get("maxPrice"))||0):Infinity;
  useEffect(()=>{setMinimumPrice(searchParams.get("minPrice")||"");setMaximumPrice(searchParams.get("maxPrice")||"");setPriceError(false);},[searchQuery]);
  const dateMode = requestedDate ? spaSearchDateMode(requestedDate) : null;
  const [clientAvailability, setAvailability] = useState<{ status: "idle" | "loading" | "ready" | "unavailable"; checkedDate: string; sites: Set<number> }>({ status: "idle", checkedDate: "", sites: new Set() });
  const acceptedSeed = initialSpaAvailability?.date === requestedDate ? initialSpaAvailability : null;
  const serverAvailability = useMemo(() => acceptedSeed ? {
    status: "ready" as const, checkedDate: acceptedSeed.date, sites: new Set(acceptedSeed.availableSiteIds),
  } : null, [acceptedSeed]);
  const availability = serverAvailability ?? clientAvailability;
  const [availabilityRetry, setAvailabilityRetry] = useState(0);
  const [location, setLocation] = useState(requestedLocation);
  const managedGeography = useManagedGeography(location !== "כל הארץ");
  const [spaAudience, setSpaAudience] = useState<SpaAudienceId | "">(
    requestedAudience && requestedAudience in spaAudiences ? requestedAudience as SpaAudienceId : "",
  );
  const [selectedFilters, setSelectedFilters] = useState<string[]>(() => {
    const requested = (searchParams.get("features") || "").split(",").filter(Boolean);
    return (requested.length ? requested : initialSpaFilters || []).filter((id) => spaFilters.some((filter) => filter.id === id));
  });
  const nearby = useNearbySort();
  const sortModel = useMemo(() => ({ promotionWeight:(item:DiscoveryItem)=>promotionWeight(item.id), distance: nearby.distance, id: (item: DiscoveryItem) => item.id, name: (item: DiscoveryItem) => item.name, price: (item: DiscoveryItem) => numericPriceLabel(item.priceLabel), rating: (item: DiscoveryItem) => item.rating, priority: (item: DiscoveryItem) => item.image && item.priceLabel ? 0 : item.image ? 1 : 2 }), [nearby.origin,promotionWeight]);
  const sortOptions = useMemo(() => discoverySortOptions(items, sortModel, language), [items, language, sortModel]);
  const requestedSort = nearby.defaultSort;
  const [sort, setSort] = useState<DiscoverySortKey>(sortOptions.some((option) => option.value === requestedSort) ? requestedSort as DiscoverySortKey : "recommended");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pendingFilterId, setPendingFilterId] = useState<string | null>(null);
  const { mapOpen, mapInteractive, openMap, closeMap } = useMapViewState();
  const { viewMode, setViewMode } = useResultsViewMode("spa");
  useEffect(() => {
    if (!filtersOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setFiltersOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [filtersOpen]);
  useEffect(() => {
    if (dateMode !== "check" || acceptedSeed) return;
    const controller = new AbortController();
    let active = true;
    const deadline = window.setTimeout(() => controller.abort(new DOMException("Spa availability timed out", "TimeoutError")), 12_000);
    const timer = window.setTimeout(() => setAvailability({ status: "loading", checkedDate: requestedDate, sites: new Set() }), 0);
    const endpoint = "/api/spa/search-availability";
    fetch(`${endpoint}?${new URLSearchParams({ date: requestedDate })}`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error("availability_unavailable"); return response.json(); })
      .then((body: { mode?: string; availableSiteIds?: number[] }) => {
        if (controller.signal.aborted) return;
        if (body.mode !== "check" || !Array.isArray(body.availableSiteIds)) throw new Error("invalid_availability");
        window.clearTimeout(timer);
        setAvailability({ status: "ready", checkedDate: requestedDate, sites: new Set(body.availableSiteIds) });
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (active) setAvailability({ status: "unavailable", checkedDate: requestedDate, sites: new Set() });
      })
      .finally(() => window.clearTimeout(deadline));
    return () => { active = false; window.clearTimeout(timer); window.clearTimeout(deadline); controller.abort(); };
  }, [requestedDate, dateMode, acceptedSeed, availabilityRetry]);
  const [visibleMapCount, setVisibleMapCount] = useState(0);
  const [mapVisibleIds, setMapVisibleIds] = useState<string[] | null>(null);
  const [activeMapPlaceId, setActiveMapPlaceId] = useState<string | null>(null);
  const spaLandingContext = useMemo(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("location");
    params.delete("spaFor");
    params.delete("features");
    const query = params.toString();
    return (filterId: string) => {
      const nextFilters = selectedFilters.includes(filterId) ? selectedFilters.filter((id) => id !== filterId) : [...selectedFilters, filterId];
      const href = spaSearchHref(spaSearchStateFromValues(location, spaAudience, nextFilters));
      return `${href}${query ? `?${query}` : ""}`;
    };
  }, [location, searchParams, selectedFilters, spaAudience]);


  const amenityFiltered = useMemo(() => {
    const state = spaSearchStateFromValues(undefined, spaAudience, selectedFilters);
    const services = selectedSpaPackageServices(selectedFilters);
    const audience = spaSelectedAudience(state);
    return items.flatMap((item) => {
      if (!spaItemMatchesSearch(item, state)) return [];
      const priced = pricedSpaSearchItem(item, audience, requestedMinPrice, requestedMaxPrice,
        selectedFilters.includes("day-pass"), selectedFilters.includes("meal"), services);
      return priced ? [{ ...priced, spaRequestedDate: requestedDate || undefined,
        spaSelectedAudience: audience && audience !== "day-pass" ? audience : undefined }] : [];
    });
  }, [items, selectedFilters, spaAudience, requestedMinPrice, requestedMaxPrice, requestedDate]);

  const dateCovered = dateMode === "check" && availability.status === "ready" && availability.checkedDate === requestedDate;
  const checkingDate = dateMode === "check" && (availability.checkedDate !== requestedDate || availability.status === "idle" || availability.status === "loading");
  const resultsPending = catalogLoading || checkingDate;
  const availabilityFailed = dateMode === "invalid" || (dateMode === "check" && availability.checkedDate === requestedDate && availability.status === "unavailable");
  const browseWithoutDateCheck = dateMode === null || dateMode === "browse";
  const filtered = useMemo(() => amenityFiltered.filter((item) => (
    !checkingDate &&
    !availabilityFailed &&
    matchesSearchLocation(item, location)
    && (browseWithoutDateCheck || (dateCovered && availability.sites.has(Number(item.id.replace("spa-", "")))))
  )), [amenityFiltered, location, browseWithoutDateCheck, dateCovered, checkingDate, availabilityFailed, availability.sites]);

  const nearbyRecovery = useMemo(() => {
    if (filtered.length >= PLACE_SEARCH_MINIMUM_RESULTS || checkingDate || availabilityFailed || location === "כל הארץ") return [];
    const origin = items.find((item) => matchesSearchLocation(item, location));
    const eligible = amenityFiltered.filter((item) => browseWithoutDateCheck || (dateCovered && availability.sites.has(Number(item.id.replace("spa-", "")))));
    return nearbySearchRecommendations(eligible, location, managedGeography, { key: (item) => item.id,
      origin: { location, area: location, lat: origin?.location === location ? origin.lat : undefined, lng: origin?.location === location ? origin.lng : undefined } });
  }, [amenityFiltered, availability.sites, availabilityFailed, checkingDate, dateCovered, browseWithoutDateCheck, filtered.length, items, location, managedGeography]);
  const rankedItems = useMemo(() => {
    const ordered = sort==='recommended'?orderGroupedDiscoveryResults(filtered,nearbyRecovery,sort,`${documentSeed}:spa-search`,sortModel,item=>item.id):orderDiscoveryResults(completePlaceSearchResults(filtered, nearbyRecovery, (item) => item.id), sort, `${documentSeed}:spa-search`, sortModel);
    const exact = new Set(filtered.map(item=>item.id));
    return turboOrder(ordered,"spa",ordered.flatMap(item=>{const value=promotionFlags(item.id);return value?[value]:[];}),sort==="recommended"&&!requestedDate,item=>item.id,item=>exact.has(item.id)?0:1);
  }, [documentSeed, filtered, nearbyRecovery, sort, sortModel, promotionFlags, requestedDate]);

  const resultItems = useStableResultOrder(rankedItems, JSON.stringify([location, spaAudience, requestedDate, requestedMinPrice, requestedMaxPrice, selectedFilters, sort, availabilityRetry]), "id", sort === "recommended" || sort === "popular", !resultsPending && !availabilityFailed);
  useEffect(() => {
    if (checkingDate || availabilityFailed) return;
    const timer = window.setTimeout(() => trackSearchResults({
      world: "spa",
      location,
      hasDate: Boolean(requestedDate),
      resultCount: resultItems.length,
      filters: {
        ...(spaAudience ? { package: spaAudiences[spaAudience].label } : {}),
        ...(selectedFilters.length ? { experience: selectedFilters.join(",") } : {}),
        ...(sort !== "recommended" ? { sort } : {}),
      },
    }), 650);
    return () => window.clearTimeout(timer);
  }, [availabilityFailed, checkingDate, resultItems.length, location, requestedDate, selectedFilters, sort, spaAudience]);

  function updateUrl(nextLocation: string, nextAudience: SpaAudienceId | "", nextFilters: string[], nextSort: DiscoverySortKey = sort,clearPrice=false) {
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname.replace(/\/$/, "").endsWith("/near-me")) {
      for (const [key, value] of Object.entries({ location: nextLocation === "כל הארץ" ? "" : nextLocation, spaFor: nextAudience, features: nextFilters.join(","), sort: nextSort })) value ? params.set(key, value) : params.delete(key);
      if (clearPrice) { params.delete("minPrice"); params.delete("maxPrice"); }
      router.push(`${window.location.pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
      return;
    }
    params.delete("location");
    params.delete("spaFor");
    params.delete("features");
    if(clearPrice){params.delete("minPrice");params.delete("maxPrice");}
    if (nextSort === "recommended") params.delete("sort");
    else params.set("sort", nextSort);
    const path = spaSearchHref(spaSearchStateFromValues(nextLocation, nextAudience, nextFilters));
    const query = params.toString();
    router.push(localizedPath(`${path}${query ? `?${query}` : ""}`, language), { scroll: false });
  }

  function changeLocation(value: string) { setLocation(value); updateUrl(value, spaAudience, selectedFilters); }
  function changeAudience(value: SpaAudienceId | "") { setSpaAudience(value); updateUrl(location, value, selectedFilters); }
  function changeSort(value: string) { const next = sortOptions.some((option) => option.value === value) ? value as DiscoverySortKey : "recommended"; setSort(next); updateUrl(location, spaAudience, selectedFilters, next); }

  function toggleFilter(id: string) {
    setSelectedFilters((current) => {
      const next = current.includes(id) ? current.filter((filter) => filter !== id) : [...current, id];
      updateUrl(location, spaAudience, next);
      return next;
    });
  }

  function resetFilters() {
    setLocation("כל הארץ");
    setSpaAudience("");
    setSelectedFilters([]);
    setSort("recommended");
    setMinimumPrice("");setMaximumPrice("");setPriceError(false);
    updateUrl("כל הארץ", "", [], "recommended",true);
  }

  function applyPrice(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const query=spaPriceQuery(new URLSearchParams(window.location.search),minimumPrice,maximumPrice);
    if(!query){setPriceError(true);return;}
    if(window.location.pathname?.replace(/\/$/, "").endsWith("/near-me")){
      for(const [key,value] of Object.entries({location:location==="כל הארץ"?"":location,spaFor:spaAudience,features:selectedFilters.join(",")})) value?query.set(key,value):query.delete(key);
      setPriceError(false);
      router.push(`${window.location.pathname}${query.size?'?'+query:''}`, { scroll: false });
      return;
    }
    query.delete('location');query.delete('spaFor');query.delete('features');
    setPriceError(false);
    router.push(localizedPath(`${spaSearchHref(spaSearchStateFromValues(location,spaAudience,selectedFilters))}${query.size?'?'+query:''}`,language), { scroll: false });
  }

  function clearDateAndFilters() {
    setLocation("כל הארץ");
    setSpaAudience("");
    setSelectedFilters([]);
    const params = new URLSearchParams(window.location.search);
    params.delete("date");
    params.delete("location");
    params.delete("spaFor");
    params.delete("features");
    params.delete("sort");
    params.delete("minPrice");params.delete("maxPrice");
    setMinimumPrice("");setMaximumPrice("");setPriceError(false);
    setSort("recommended");
    router.push(localizedPath(spaSearchHref(spaSearchStateFromValues("כל הארץ", "", [])) + (params.toString() ? `?${params}` : ""), language), { scroll: false });
  }

  const hasFilters = location !== "כל הארץ" || spaAudience !== "" || selectedFilters.length > 0 || requestedMinPrice>0 || Number.isFinite(requestedMaxPrice);
  const displayed = useMemo(() => {
    if (!mapOpen || !mapVisibleIds) return resultItems;
    const visible = new Set(mapVisibleIds);
    return resultItems.filter((item) => visible.has(item.id));
  }, [mapOpen, mapVisibleIds, resultItems]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setMapVisibleIds(null); setActiveMapPlaceId(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [location, selectedFilters, sort, spaAudience, requestedDate]);

  function toggleResultsMap() {
    setMapVisibleIds(null);
    if (mapOpen) {
      setActiveMapPlaceId(null);
      closeMap();
      return;
    }
    setVisibleMapCount(filtered.length);
    openMap();
  }

  function closeResultsMap() {
    setMapVisibleIds(null);
    setActiveMapPlaceId(null);
    closeMap();
  }
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(searchQuery);
      setLocation(params.get("location") || initialLocation || "כל הארץ");
      const nextAudience = params.get("spaFor") || initialSpaAudience;
      setSpaAudience(nextAudience && nextAudience in spaAudiences ? nextAudience as SpaAudienceId : "");
      const requestedFilters = (params.get("features") || "").split(",").filter(Boolean);
      setSelectedFilters((requestedFilters.length ? requestedFilters : initialSpaFilters || []).filter((id) => spaFilters.some((filter) => filter.id === id)));
      const nextSort = params.get("sort") || nearby.defaultSort;
      setSort(sortOptions.some((option) => option.value === nextSort) ? nextSort as DiscoverySortKey : "recommended");
      setPendingFilterId(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [nearby.defaultSort, initialLocation, initialSpaAudience, initialSpaFilters, searchQuery, sortOptions]);
  const expandedResultLabel = { he: `${displayed.length} בתי ספא באזור ובסביבה`, en: `${displayed.length} spas in the area and nearby`, ru: `${displayed.length} спа в выбранном районе и окрестностях`, fr: `${displayed.length} spas dans le secteur et aux alentours` }[language];
  const resultLabel = resultsPending ? "\u00a0" : !mapOpen && resultItems.length > filtered.length ? expandedResultLabel : mapOpen
    ? `${visibleMapCount} בתי ספא באזור המוצג במפה`
    : `${displayed.length} בתי ספא${mapVisibleIds ? " באזור שבחרתם במפה" : location === "כל הארץ" ? " בישראל" : ` ב${location}`}`;

  const availabilityNotice = publicAvailabilityNotice({ requestedDate, checkingDate, status: availabilityFailed ? "unavailable" : availability.status, dateCovered, browseWithoutDateCheck: dateMode === "browse" }, language);
  return <div className="world-map-results world-map-results--spa spa-results"><NearbySortStatus state={nearby} />
    {!resultsPending && resultItems.length > filtered.length && <NearbySearchNotice dated={Boolean(requestedDate)} />}
    {availabilityNotice && !resultsPending && <p className="source-note" role="status" data-no-translate>{availabilityNotice.text}</p>}
        <nav className="spa-results__landing-links" aria-label="בחירות ספא מהירות"><div className="spa-results__filter-group"><div>{spaFilters.filter((filter) => ["couples", "day-pass", "meal", "lodging", "hourly-room", "hotel", "boutique", "pool", "indoor-pool", "outdoor-pool", "heated-pool", "hammam", "jacuzzi", "sauna", "gym"].includes(filter.id)).map((filter) => { const selected = selectedFilters.includes(filter.id); const pending = pendingFilterId === filter.id; return <Link key={filter.id} href={spaLandingContext(filter.id)} scroll={false} aria-current={selected ? "page" : undefined} aria-busy={pending} className={`${selected ? "selected" : ""}${pending ? " is-loading" : ""}`} onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { setPendingFilterId(filter.id); setSelectedFilters((current) => current.includes(filter.id) ? current.filter((id) => id !== filter.id) : [...current, filter.id]); } }}><span className="spa-results__filter-icon">{pending ? <span className="spa-results__filter-spinner" aria-hidden="true" /> : <SpaFilterIcon id={filter.id} />}</span><span className="spa-results__filter-label">{pending ? "מעדכנים..." : filter.label}</span><span className="spa-results__filter-check" aria-hidden="true">✓</span></Link>; })}</div></div></nav>

    <div className="spa-results__heading">
      <h2 className="discovery-results-count" aria-live="polite">{resultLabel}</h2>
      <div className="spa-results__view-actions">
        <ResultsViewToggle value={viewMode} onChange={setViewMode} />
        <ModernSelect className="discovery-sort-control compact-result-select" compact label={discoverySortLabel(language)} value={sort} onChange={changeSort} options={sortOptions} />
        <button className="spa-results__filter-toggle" type="button" aria-controls="spa-result-filters" aria-expanded={filtersOpen} aria-pressed={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg><span>סינון{hasFilters ? ` · ${selectedFilters.length + (spaAudience ? 1 : 0) + (location !== "כל הארץ" ? 1 : 0) + (requestedMinPrice > 0 || Number.isFinite(requestedMaxPrice) ? 1 : 0)}` : ""}</span></button>
        {resultItems.length > 0 && <button className={`results-map-control mobile-map-fab ${mapOpen ? "active" : ""}`} type="button" aria-label={mapOpen ? "חזרה לתצוגת רשימה" : "הצגת תוצאות על המפה"} aria-pressed={mapOpen} data-map-interactive={mapInteractive} disabled={!mapInteractive} onPointerEnter={preloadListingMap} onFocus={preloadListingMap} onTouchStart={preloadListingMap} onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()} onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleResultsMap(); }}><MapIcon /><span className="results-map-control__desktop">{mapOpen ? "תצוגת רשימה" : "תצוגה על המפה"}</span><span className="results-map-control__mobile" aria-hidden="true">מפה</span></button>}
      </div>
    </div>
    <section id="spa-result-filters" className="spa-results__filter-strip" data-open={filtersOpen} aria-label="סינון מתקדם לספא" aria-labelledby="spa-advanced-filters-title">
      <div className="spa-results__filters"><h3 id="spa-advanced-filters-title">סינון מתקדם לספא</h3><button type="button" className="button secondary" onClick={() => setFiltersOpen(false)}>סגירה</button>
        <SelectedResultFilters onClear={resetFilters} filters={[
          location !== "כל הארץ" ? { id: "location", label: location, remove: () => changeLocation("כל הארץ") } : null,
          spaAudience ? { id: "audience", label: spaAudiences[spaAudience].label, remove: () => changeAudience("") } : null,
          requestedMinPrice > 0 || Number.isFinite(requestedMaxPrice) ? { id: "price", label: "טווח מחירים", remove: () => {
            setMinimumPrice(""); setMaximumPrice(""); setPriceError(false);
            updateUrl(location, spaAudience, selectedFilters, sort, true);
          } } : null,
          ...spaFilters.filter(filter => selectedFilters.includes(filter.id)).map(filter => ({ id: filter.id, label: filter.label, remove: () => toggleFilter(filter.id) })),
        ]} />
        <fieldset className="spa-results__advanced-features"><legend>כל המאפיינים</legend><div>{spaFilters.map((filter) => <label key={filter.id}><input type="checkbox" checked={selectedFilters.includes(filter.id)} onChange={() => toggleFilter(filter.id)} />{filter.label}</label>)}</div></fieldset>
      </div>
      <form className="spa-results__price-filter" onSubmit={applyPrice}>
        <label><span>מחיר מינימלי לחבילה</span><input type="number" min="0" step="any" inputMode="decimal" dir="ltr" value={minimumPrice} onChange={event=>setMinimumPrice(event.target.value)} placeholder="₪"/></label>
        <label><span>מחיר מקסימלי לחבילה</span><input type="number" min="0" step="any" inputMode="decimal" dir="ltr" value={maximumPrice} onChange={event=>setMaximumPrice(event.target.value)} placeholder="₪"/></label>
        <button type="submit" className="button secondary">עדכון טווח המחירים</button>
        {priceError?<p role="alert">המחיר המינימלי צריך להיות נמוך מהמחיר המקסימלי או שווה לו.</p>:null}
      </form>
    </section>
    {!resultsPending && !availabilityFailed ? <RecommendedPlacesBanner world="spa" items={filtered.map(item=>({id:item.id,name:item.name,image:item.image,location:item.location,href:localizedPath(discoveryPlacePath(item, requestedDate),language)}))} /> : null}
    {resultsPending ? <ResultsLoading label={availabilityNotice?.text || translate("טוענים מקומות שמתאימים לחיפוש...")} /> : availabilityFailed ? <div className="spa-results__empty" role="alert"><strong>לא הצלחנו לבדוק זמינות כרגע</strong><p>לא נציג תוצאות רגילות כאילו הן פנויות. אפשר לנסות שוב או להמשיך בלי תאריך.</p><button type="button" className="button secondary" onClick={() => setAvailabilityRetry((value) => value + 1)}>לנסות שוב</button><button type="button" className="button subtle" onClick={clearDateAndFilters}>המשך בלי תאריך</button></div> : resultItems.length > 0 ? mapOpen ? <div className="airbnb-map-split world-map-split"><MapSplitResultList items={displayed} getId={(item) => item.id} activeId={activeMapPlaceId} className={`airbnb-map-split__results discovery-grid results-view results-view--${viewMode}`}>{(item) => <DiscoveryCard key={item.id} item={item} mapActive={activeMapPlaceId === item.id} onActiveChange={(active) => setActiveMapPlaceId(active ? item.id : null)} />}</MapSplitResultList><div className="airbnb-map-split__map"><DeferredDiscoveryMap focusKey={location} items={resultItems} initialItems={resultItems} tone="spa" autoLoad onClose={closeResultsMap} onVisibleCountChange={setVisibleMapCount} onVisiblePlaceIdsChange={setMapVisibleIds} activePlaceId={activeMapPlaceId} onActivePlaceChange={setActiveMapPlaceId} /></div></div> : <ProgressiveResults className={`discovery-grid results-view results-view--${viewMode}`} resetKey={`${location}|${spaAudience}|${requestedDate}|${availability.status}|${selectedFilters.join(",")}|${sort}|${viewMode}`}>{displayed.map((item) => <DiscoveryCard key={item.id} item={item} />)}</ProgressiveResults> : <div className="spa-results__empty"><strong>לא נמצאו מתחמים שמתאימים לתאריך ולסינונים</strong><p>אפשר לבחור תאריך או אזור אחר.</p><button type="button" className="button secondary" onClick={clearDateAndFilters}>הצגת כל מתחמי הספא בלי תאריך</button></div>}
  </div>;
}

export function WorldMapResults({ items, world, ...spaOptions }: WorldMapResultOptions & { world: "spa" | "hourly" }) {
  const { mapOpen, mapInteractive, openMap, closeMap } = useMapViewState();
  const { viewMode, setViewMode } = useResultsViewMode(world);
  const [activeMapPlaceId, setActiveMapPlaceId] = useState<string | null>(null);

  if (world === "spa") return <SpaResults items={items} {...spaOptions} />;

  return <div className={`world-map-results world-map-results--${world}`}>
    <div className="world-map-results__toolbar">
      <div><strong>{mapOpen ? "המקומות מסומנים על מפה אינטראקטיבית" : `${items.length} מקומות ברשימה`}</strong></div>
      <ResultsViewToggle value={viewMode} onChange={setViewMode} />{items.length > 0 && <button className={`results-map-control mobile-map-fab ${mapOpen ? "active" : ""}`} type="button" aria-label={mapOpen ? "חזרה לתצוגת רשימה" : "הצגת תוצאות על המפה"} aria-pressed={mapOpen} data-map-interactive={mapInteractive} disabled={!mapInteractive} onPointerEnter={preloadListingMap} onFocus={preloadListingMap} onTouchStart={preloadListingMap} onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()} onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (mapOpen) closeMap(); else openMap(); setActiveMapPlaceId(null); }}><MapIcon /><span className="results-map-control__desktop">{mapOpen ? "תצוגת רשימה" : "תצוגה על המפה"}</span><span className="results-map-control__mobile" aria-hidden="true">מפה</span></button>}
    </div>
    {mapOpen ? <div className="airbnb-map-split world-map-split"><MapSplitResultList items={items} getId={(item) => item.id} activeId={activeMapPlaceId} className={`airbnb-map-split__results discovery-grid results-view results-view--${viewMode}`}>{(item) => <DiscoveryCard key={item.id} item={item} mapActive={activeMapPlaceId === item.id} onActiveChange={(active) => setActiveMapPlaceId(active ? item.id : null)} />}</MapSplitResultList><div className="airbnb-map-split__map"><DeferredDiscoveryMap items={items} tone={world} autoLoad onClose={() => { setActiveMapPlaceId(null); closeMap(); }} activePlaceId={activeMapPlaceId} onActivePlaceChange={setActiveMapPlaceId} /></div></div> : <ProgressiveResults className={`discovery-grid results-view results-view--${viewMode}`}>{items.map((item) => <DiscoveryCard key={item.id} item={item} />)}</ProgressiveResults>}
  </div>;
}
