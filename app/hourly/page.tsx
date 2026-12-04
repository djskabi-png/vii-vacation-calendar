import { Suspense } from "react";
import type { Metadata } from "next";
import { WorldLanding } from "../components/world-landing";
import { hourlyPlacesFromCatalog } from "../data/world-data";
import { publicCatalogSummaries } from "../lib/public-catalog-read.ts";
import hourlyCatalog from "../data/sergey-hourly-catalog.json";
import { StructuredData } from "../components/structured-data";
import { breadcrumbSchema, collectionSchema } from "../lib/seo";
import { matchesSearchLocation } from "../data/search-taxonomy";
import { hourlySearchHref } from "../data/world-search-landings";
import { publishedSearchPage } from "../lib/search-page-content.ts";
import { completePlaceSearchResults, nearbySearchRecommendations } from "../lib/nearby-recommendations.ts";
import { serverLocalePath, serverPublicCopy } from "../i18n/server-public-copy";
import { permanentRedirect } from "next/navigation";
import { approvedWorldLocationForLabel } from "../lib/world-location-pages.ts";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [page, canonical, { translate }] = await Promise.all([publishedSearchPage("/hourly"), serverLocalePath("/hourly"), serverPublicCopy()]);
  const title = page?.title ? translate(page.title) : undefined;
  const description = page?.description ? translate(page.description) : undefined;
  return { title, description, alternates: { canonical }, openGraph: { type: "website", url: canonical, title, description } };
}

export async function HourlyLanding({ initialLocation, hidePopularSearches, hourlyBrowseRail }: { initialLocation?: string; hidePopularSearches?: boolean; hourlyBrowseRail?: boolean }) {
  const path = hourlySearchHref(initialLocation);
  const hourlyPlaces = publicCatalogSummaries<(typeof hourlyCatalog.places)[number]>("rooms").then(hourlyPlacesFromCatalog);
  const page = await publishedSearchPage(path);
  const title = initialLocation ? `חדרים לפי שעה ב${initialLocation}` : "חדרים לפי שעה";
  const description = initialLocation
    ? `חדרים וסוויטות לשהייה קצרה ב${initialLocation}, עם סינון לפי מחיר ומאפייני המקום.`
    : "בוחרים אזור ומחייגים ישירות למקום, בלי להזמין לילה שלם.";
  const displayTitle = page?.title || title;
  const displayDescription = page?.description || description;
  return <>
    <StructuredData data={breadcrumbSchema([
      { name: "ראשי", path: "/" },
      { name: "חדרים לפי שעה", path: "/hourly/" },
      ...(initialLocation ? [{ name: displayTitle, path }] : []),
    ])} />
    <Suspense fallback={null}><HourlyCollection inventory={hourlyPlaces} {...{initialLocation, displayTitle, displayDescription, path}} /></Suspense>
    <WorldLanding
      world="hourly"
      title={displayTitle}
      description={displayDescription}
      items={hourlyPlaces}
      searchMode="hourly"
      initialSearchLocation={initialLocation}
      hidePopularSearches={hidePopularSearches}
      hourlyBrowseRail={hourlyBrowseRail}
      collectionTitle={initialLocation ? `חדרים וסוויטות לפי שעה ב${initialLocation}` : "חדרים וסוויטות לפי שעה בישראל"}
    />
  </>;
}

export default async function HourlyPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const requestedLocation = typeof params?.location === "string" ? params.location : null;
  if (requestedLocation) {
    const approved = await approvedWorldLocationForLabel("hourly", requestedLocation);
    if (approved) {
      const query = new URLSearchParams();
      Object.entries(params || {}).forEach(([key, value]) => {
        if (key === "location" || value === undefined) return;
        if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
        else query.set(key, value);
      });
      permanentRedirect(`${approved.path}${query.size ? `?${query}` : ""}`);
    }
  }
  const hidePopularSearches = Object.entries(params || {}).some(([key, value]) =>
    key !== "location" && key !== "area" && key !== "region" && Boolean(Array.isArray(value) ? value.join(",") : value),
  );
  return <HourlyLanding hidePopularSearches={hidePopularSearches} hourlyBrowseRail />;
}


async function HourlyCollection({ inventory, initialLocation, displayTitle, displayDescription, path }: {
  inventory: Promise<ReturnType<typeof hourlyPlacesFromCatalog>>;
  initialLocation?: string;
  displayTitle: string;
  displayDescription: string;
  path: string;
}) {
  const hourlyPlaces = await inventory;
  const matchingItems = initialLocation
    ? hourlyPlaces.filter((place) => matchesSearchLocation(place, initialLocation))
    : hourlyPlaces;
  const representedItems = initialLocation
    ? completePlaceSearchResults(matchingItems, nearbySearchRecommendations(hourlyPlaces, initialLocation, [], {
      key: (place) => place.id,
      origin: { location: initialLocation, area: initialLocation },
      expandToNearest: true,
    }), (place) => place.id)
    : matchingItems;

  return <StructuredData data={collectionSchema(displayTitle, displayDescription, path, representedItems.map((place) => ({ name: place.name, path: `/discover/place/${place.id}`, image: place.image })))} />;
}
