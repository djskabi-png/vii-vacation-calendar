"use client";
import { nearbyDefaultSort } from "../lib/nearby-page-content";
import { useNearbySort, NearbySortStatus } from "./use-nearby-sort";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DiscoveryCard } from "./discovery-card";
import type { DiscoveryItem } from "../data/world-data";
import { DeferredDiscoveryMap, preloadListingMap } from "./deferred-listing-map";
import { MapIcon } from "../site-header";
import { SelectedResultFilters } from "./selected-result-filters";
import { ModernSelect } from "./modern-select";
import { useMapViewState } from "./map-view-state";
import { verifiedHourlyPrice } from "../data/hourly-details";
import { hourlySearchHref, mergeSearchHref } from "../data/world-search-landings";
import { matchesSearchLocation } from "../data/search-taxonomy";
import { localizedPath } from "../i18n/locale-routing";
import { useSiteLanguage } from "../i18n/locale-provider";
import { ResultsViewToggle, useResultsFilterNavigation, useResultsViewMode } from "./results-view-toggle";
import { ProgressiveResults } from "./progressive-results";
import { trackSearchResults } from "../lib/analytics";
import { nearbySearchRecommendations, completePlaceSearchResults, PLACE_SEARCH_MINIMUM_RESULTS } from "../lib/nearby-recommendations";
import { useManagedGeography } from "./use-managed-geography";
import { NearbySearchNotice } from "./nearby-search-notice";
import {usePublicPromotionWeights} from "./use-public-promotion-weights";
import {usePublicPromotionFlags} from "./use-public-promotion-weights";
import {turboOrder} from "../lib/promotion-result-policy";
import { RecommendedPlacesBanner } from "./recommended-place-banner";
import { useDocumentSeed } from "./use-document-seed";
import { useStableResultOrder } from "./use-stable-result-order";
import { discoverySortLabel, discoverySortOptions, orderGroupedDiscoveryResults, type DiscoverySortKey } from "../lib/discovery-result-sort";
import { MapSplitResultList } from "./map-split-result-list";
import { managedSearchParams } from "../lib/managed-search-params";

const featureFilters = [
  { id: "parking", label: "חניה", terms: ["חניה"] },
  { id: "independent", label: "כניסה עצמאית", terms: ["כניסה עצמאית", "ללא מפגש"] },
  { id: "jacuzzi", label: "ג׳קוזי", terms: ["ג׳קוזי", "ג'קוזי", "ג’קוזי"] },
  { id: "pool", label: "בריכה", terms: ["בריכה"] },
];

const hourlyPriceOptions = [0, 250, 400, 600] as const;

function twoHourPrice(item: DiscoveryItem) {
  return verifiedHourlyPrice(item.id, "שעתיים") ?? Number.POSITIVE_INFINITY;
}

export function HourlyResults({ items, initialLocation, initialFilters }: { items: DiscoveryItem[]; initialLocation?: string; initialFilters?: Record<string, string | number | boolean> }) {
  const router = useRouter();
  const pathname = usePathname();
  const routeQuery = useSearchParams().toString();
  const [localQuery, setLocalQuery] = useState<{ path: string; query: string; from: string } | null>(null);
  useEffect(() => {
    const restore = () => setLocalQuery({ path: window.location.pathname, query: window.location.search, from: routeQuery });
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [routeQuery]);
  const searchParams = new URLSearchParams(localQuery?.path === pathname && localQuery.from === routeQuery ? localQuery.query : routeQuery);
  function navigate(href: string) {
    const target = new URL(href, window.location.origin);
    if (target.pathname !== window.location.pathname) {
      setLocalQuery(null);
      router.push(href, { scroll: false });
      return;
    }
    if (target.href !== window.location.href) window.history.pushState(window.history.state, "", href);
    setLocalQuery({ path: target.pathname, query: target.search, from: routeQuery });
  }
  const requestedLocation = searchParams.get("location") || String(initialFilters?.location || initialLocation || "כל הארץ");
  const requestedPrice = Number(searchParams.get("maxPrice") || initialFilters?.maxPrice || 0);
  const requestedFeatures = (searchParams.get("features") || String(initialFilters?.features || "")).split(",").filter((id) => featureFilters.some((filter) => filter.id === id));
  const requestedSort = nearbyDefaultSort(pathname, searchParams.get("sort") || String(initialFilters?.sort || ""));
  const view = useResultsViewMode("hourly");
  return <HourlyResultsPanel key={`${requestedLocation}-${requestedPrice}-${requestedFeatures.join(",")}-${requestedSort}`} items={items} requestedLocation={requestedLocation} requestedPrice={requestedPrice} requestedFeatures={requestedFeatures} requestedSort={requestedSort} initialFilters={initialFilters} navigate={navigate} view={view} />;
}

function HourlyResultsPanel({ items, requestedLocation, requestedPrice, requestedFeatures, requestedSort, initialFilters, navigate, view }: { items: DiscoveryItem[]; requestedLocation: string; requestedPrice: number; requestedFeatures: string[]; requestedSort: string; initialFilters?: Record<string, string | number | boolean>; navigate: (href: string) => void; view: ReturnType<typeof useResultsViewMode> }) {
  const { language, translate } = useSiteLanguage();
  const documentSeed = useDocumentSeed();
  const promotionWeight=usePublicPromotionWeights("rooms");
  const promotionFlags=usePublicPromotionFlags("rooms");
  const [location, setLocation] = useState(requestedLocation);
  const managedGeography = useManagedGeography(location !== "כל הארץ");
  const [maximumPrice, setMaximumPrice] = useState(hourlyPriceOptions.includes(requestedPrice as typeof hourlyPriceOptions[number]) ? requestedPrice : 0);
  const [features, setFeatures] = useState<string[]>(requestedFeatures);
  const nearby = useNearbySort();
  const sortModel = useMemo(() => ({ promotionWeight:(item:DiscoveryItem)=>promotionWeight(item.id), distance: nearby.distance, id: (item: DiscoveryItem) => item.id, name: (item: DiscoveryItem) => item.name, price: (item: DiscoveryItem) => verifiedHourlyPrice(item.id, "שעה"), rating: (item: DiscoveryItem) => item.rating, priority: (item: DiscoveryItem) => Number.isFinite(twoHourPrice(item)) && item.image ? 0 : Number.isFinite(twoHourPrice(item)) ? 1 : 2 }), [nearby.origin,promotionWeight]);
  const sortOptions = useMemo(() => discoverySortOptions(items, sortModel, language), [items, language, sortModel]);
  const [sort, setSort] = useState<DiscoverySortKey>(sortOptions.some((option) => option.value === requestedSort) ? requestedSort as DiscoverySortKey : "recommended");
  const { mapOpen, mapInteractive, openMap, closeMap } = useMapViewState();
  const { viewMode, setViewMode } = view;
  const { navigate: navigateFilters, sortPendingResults } = useResultsFilterNavigation(navigate);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [mapVisibleIds, setMapVisibleIds] = useState<string[] | null>(null);
  const [visibleMapCount, setVisibleMapCount] = useState(0);
  const [activeMapPlaceId, setActiveMapPlaceId] = useState<string | null>(null);

  const locations = useMemo(
    () => ["כל הארץ", ...Array.from(new Set(items.flatMap((item) => [item.area, item.location])))],
    [items],
  );

  const filtered = useMemo(() => items.filter((item) => {
    const locationMatches = location === "כל הארץ" || matchesSearchLocation(item, location);
    const priceMatches = maximumPrice === 0 || twoHourPrice(item) <= maximumPrice;
    const searchable = `${item.description} ${item.features.join(" ")}`;
    const featuresMatch = features.every((featureId) => {
      const filter = featureFilters.find((entry) => entry.id === featureId);
      return filter ? filter.terms.some((term) => searchable.includes(term)) : true;
    });
    return locationMatches && priceMatches && featuresMatch;
  }), [features, items, location, maximumPrice]);
  const nearbyRecovery = useMemo(() => {
    if (filtered.length >= PLACE_SEARCH_MINIMUM_RESULTS || location === "כל הארץ") return [];
    const anchors = items.filter((item) => matchesSearchLocation(item, location) && Number.isFinite(item.lat) && Number.isFinite(item.lng));
    const center = anchors.length ? {
      lat: anchors.reduce((sum, item) => sum + (item.lat as number), 0) / anchors.length,
      lng: anchors.reduce((sum, item) => sum + (item.lng as number), 0) / anchors.length,
    } : {};
    const eligible = items.filter((item) => {
      const priceMatches = maximumPrice === 0 || twoHourPrice(item) <= maximumPrice;
      const searchable = `${item.description} ${item.features.join(" ")}`;
      const featuresMatch = features.every((featureId) => featureFilters.find((filter) => filter.id === featureId)?.terms.some((term) => searchable.includes(term)) ?? true);
      return priceMatches && featuresMatch;
    });
    return nearbySearchRecommendations(eligible, location, managedGeography, { key: (item) => item.id, origin: { location, area: location, ...center }, expandToNearest: true });
  }, [features, filtered, items, location, managedGeography, maximumPrice]);
  const rankedItems = useMemo(() => {
    const ordered = orderGroupedDiscoveryResults(filtered, completePlaceSearchResults(filtered, nearbyRecovery, (item) => item.id), sort, `${documentSeed}:hourly-search`, sortModel, (item) => item.id);
    const exact = new Set(filtered.map(item=>item.id));
    return turboOrder(ordered,"rooms",ordered.flatMap(item=>{const value=promotionFlags(item.id);return value?[value]:[];}),sort==="recommended",item=>item.id,item=>exact.has(item.id)?0:1);
  }, [documentSeed, filtered, nearbyRecovery, sort, sortModel, promotionFlags]);
  const resultItems = useStableResultOrder(rankedItems, JSON.stringify([location, maximumPrice, features, sort]), "id", sort === "recommended" || sort === "popular");

  useEffect(() => {
    const timer = window.setTimeout(() => trackSearchResults({
      world: "hourly",
      location,
      hasDate: false,
      resultCount: resultItems.length,
      filters: {
        ...(maximumPrice ? { maxPrice: maximumPrice } : {}),
        ...(features.length ? { features: features.join(",") } : {}),
        ...(sort !== "recommended" ? { sort } : {}),
      },
    }), 650);
    return () => window.clearTimeout(timer);
  }, [features, resultItems.length, location, maximumPrice, sort]);

  function updateUrl(updates: Record<string, string>) {
    const params = managedSearchParams(window.location.search, initialFilters);
    if (viewMode === "list") params.set("view", "list");
    else params.delete("view");
    Object.entries(updates).forEach(([key, value]) => value && value !== "כל הארץ" && value !== "0" ? params.set(key, value) : params.delete(key));
    const requestedLocation = updates.location === undefined ? location : updates.location || "כל הארץ";
    if (window.location.pathname.replace(/\/$/, "").endsWith("/near-me")) {
      if (requestedLocation === "כל הארץ") params.delete("location"); else params.set("location", requestedLocation);
      navigateFilters(`${window.location.pathname}${params.size ? `?${params}` : ""}`);
      return;
    }
    params.delete("location");
    const path = hourlySearchHref(requestedLocation);
    navigateFilters(localizedPath(mergeSearchHref(path, params), language));
  }

  function changeLocation(value: string) { setLocation(value); updateUrl({ location: value }); }
  function changePrice(value: string) { setMaximumPrice(Number(value)); updateUrl({ maxPrice: value }); }
  function changeSort(value: string) {
    const next = sortOptions.some(option => option.value === value) ? value as DiscoverySortKey : "recommended";
    setSort(next);
    const sortParam = next === "recommended" && !window.location.pathname.replace(/\/$/, "").endsWith("/near-me") ? "" : next;
    if (!sortPendingResults(sortParam)) updateUrl({ sort: sortParam });
  }

  function toggleFeature(id: string) {
    setFeatures((current) => {
      const next = current.includes(id) ? current.filter((feature) => feature !== id) : [...current, id];
      updateUrl({ features: next.join(",") });
      return next;
    });
  }

  const selectedFilters = [
    location !== "כל הארץ" ? { id: "location", label: location, remove: () => changeLocation("כל הארץ") } : null,
    maximumPrice > 0 ? { id: "price", label: `עד ₪ ${maximumPrice.toLocaleString("he-IL")} לשעתיים`, remove: () => changePrice("") } : null,
    ...featureFilters.filter(filter => features.includes(filter.id)).map(filter => ({ id: filter.id, label: filter.label, remove: () => toggleFeature(filter.id) })),
  ];
  function resetFilters() {
    setLocation("כל הארץ");
    setMaximumPrice(0);
    setFeatures([]);
    setSort("recommended");
    updateUrl({ location: "", maxPrice: "", features: "", sort: "" });
  }

  const resultLabel = mapOpen
    ? `${visibleMapCount} ${translate("מקומות באזור המוצג במפה")}`
    : resultItems.length === 1 ? translate("נמצא מקום אחד") : `${translate("נמצאו")} ${resultItems.length} ${translate("מקומות")}`;
  const displayed = useMemo(() => {
    if (!mapOpen || !mapVisibleIds) return resultItems;
    const visible = new Set(mapVisibleIds);
    return resultItems.filter((item) => visible.has(item.id));
  }, [mapOpen, mapVisibleIds, resultItems]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setMapVisibleIds(null); setActiveMapPlaceId(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [features, location, maximumPrice, sort]);

  function toggleResultsMap() {
    setMapVisibleIds(null);
    setActiveMapPlaceId(null);
    if (mapOpen) closeMap();
    else { setVisibleMapCount(filtered.length); openMap(); }
  }

  function closeResultsMap() {
    setMapVisibleIds(null);
    setActiveMapPlaceId(null);
    closeMap();
  }

  return <div className="hourly-results"><NearbySortStatus state={nearby} />
    {resultItems.length > filtered.length && <NearbySearchNotice />}
    <div className="hourly-results__toolbar" aria-label={translate("סינון תוצאות של חדרים לפי שעה")}>
      <div className="hourly-results__heading">
        <div><h2 className="discovery-results-count" aria-live="polite">{resultLabel}</h2></div>
        <div className="hourly-results__actions">
          <ModernSelect className="discovery-sort-control compact-result-select" compact label={discoverySortLabel(language)} value={sort} onChange={changeSort} options={sortOptions} />
          <ResultsViewToggle value={viewMode} onChange={setViewMode} />
          <button type="button" className={`hourly-filter-toggle ${moreFiltersOpen ? "active" : ""}`} aria-expanded={moreFiltersOpen} aria-controls="hourly-result-filters" onClick={() => setMoreFiltersOpen((value) => !value)}>{translate("סינון")}{features.length ? ` (${features.length})` : ""}</button>
          {resultItems.length > 0 && <button className={`results-map-control mobile-map-fab ${mapOpen ? "active" : ""}`} type="button" aria-label={translate(mapOpen ? "חזרה לתצוגת רשימה" : "הצגת תוצאות על המפה")} aria-pressed={mapOpen} data-map-interactive={mapInteractive} disabled={!mapInteractive} onPointerEnter={preloadListingMap} onFocus={preloadListingMap} onTouchStart={preloadListingMap} onClick={toggleResultsMap}><MapIcon /><span className="results-map-control__desktop">{translate(mapOpen ? "תצוגת רשימה" : "תצוגה על מפה")}</span><span className="results-map-control__mobile" aria-hidden="true">{translate("מפה")}</span></button>}
        </div>
      </div>
      <div id="hourly-result-filters" className={`hourly-results__filters ${moreFiltersOpen ? "open" : ""}`}>
        <header className="hourly-results__filters-head"><strong>{translate("סינון התוצאות")}</strong><span>{translate("בחרו רק את מה שחשוב לכם")}</span></header>
        <SelectedResultFilters filters={selectedFilters} onClear={resetFilters} />
        <ModernSelect retainSelectedOption retainedSelectionLabel={translate(location)} label={translate("עיר או אזור")} value={location} onChange={changeLocation} options={locations.map((option) => ({ value: option, label: translate(option) }))} />
        <ModernSelect label={translate("מחיר לשעתיים עד")} value={String(maximumPrice)} onChange={changePrice} options={[{ value: "0", label: translate("ללא הגבלת מחיר") }, { value: "250", label: translate("עד ₪ 250 לשעתיים") }, { value: "400", label: translate("עד ₪ 400 לשעתיים") }, { value: "600", label: translate("עד ₪ 600 לשעתיים") }]} />
        <fieldset><legend>{translate("מאפייני המקום")}</legend><div>{featureFilters.map((filter) => <label key={filter.id} className={features.includes(filter.id) ? "selected" : ""}><input type="checkbox" checked={features.includes(filter.id)} onChange={() => toggleFeature(filter.id)} /><span>{translate(filter.label)}</span></label>)}</div></fieldset>
      </div>
    </div>
    <RecommendedPlacesBanner world="rooms" items={filtered.map(item=>({id:item.id,name:item.name,image:item.image,location:item.location,href:localizedPath(`/discover/place/${item.id}`,language)}))} />
    {resultItems.length > 0 ? mapOpen ? <div className="airbnb-map-split world-map-split"><MapSplitResultList items={displayed} getId={(item) => item.id} activeId={activeMapPlaceId} className={`airbnb-map-split__results discovery-grid results-view results-view--${viewMode}`}>{(item) => <DiscoveryCard key={item.id} item={item} mapActive={activeMapPlaceId === item.id} onActiveChange={(active) => setActiveMapPlaceId(active ? item.id : null)} />}</MapSplitResultList><div className="airbnb-map-split__map"><DeferredDiscoveryMap focusKey={location} items={resultItems} tone="hourly" autoLoad onClose={closeResultsMap} onVisibleCountChange={setVisibleMapCount} onVisiblePlaceIdsChange={setMapVisibleIds} activePlaceId={activeMapPlaceId} onActivePlaceChange={setActiveMapPlaceId} /></div></div> : <ProgressiveResults autoLoad className={`discovery-grid results-view results-view--${viewMode}`} resetKey={`${location}|${maximumPrice}|${features.join(",")}|${sort}|${viewMode}`}>{displayed.map((item) => <DiscoveryCard key={item.id} item={item} />)}</ProgressiveResults> : <div className="hourly-results__empty"><strong>{translate("לא נמצאו מקומות שמתאימים לכל הסינונים")}</strong><p>{translate("אפשר להרחיב את האזור או להסיר אחד מהמאפיינים.")}</p><button type="button" className="button secondary" onClick={resetFilters}>{translate("הצגת כל המקומות")}</button></div>}
  </div>;
}
