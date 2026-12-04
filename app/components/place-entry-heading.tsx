import type { Property, EventPlace } from "../data/site-data";
import type { SpaPlusSite } from "../data/spaplus";
import type hourlyCatalog from "../data/sergey-hourly-catalog.json";

// Only accepted canonical records can identify the pending destination.
// Legacy redirects, missing and private records use the ordinary loading state.
async function readPlaceHeading(path: string, vacationId: string | null) {
  if (path.replace(/\/$/, "") === "/business" && vacationId && /^vacation-[1-9]\d{0,8}$/.test(vacationId)) {
    const { resolveVacationProperty } = await import("../lib/vacation-business-route.ts");
    const property: Property | undefined = await resolveVacationProperty(vacationId);
    if (property?.slug === vacationId) return property;
    return null;
  }
  const event = /^\/events\/place\/event-([1-9]\d{0,8})\/?$/.exec(path);
  const discovery = /^\/discover\/place\/(spa|hourly)-([1-9]\d{0,8})\/?$/.exec(path);
  if (!event && !discovery) return null;
  const { publicCatalogSelectedSummaries, bundledPublicCatalogSelectedSummaries } = await import("../lib/public-catalog-read.ts");
  if (event) {
    const ids = [Number(event[1])];
    const [bundled] = await bundledPublicCatalogSelectedSummaries<EventPlace>("events", ids);
    const [place] = bundled ? [bundled] : await publicCatalogSelectedSummaries<EventPlace>("events", ids);
    // Some events redirect to a vacation page. Wait for that canonical route.
    return place && !place.sourcePropertySlug ? place : null;
  }
  if (!discovery) return null;
  const ids = [Number(discovery[2])];
  const { hourlyPlacesFromCatalog, spaPlacesFromSites } = await import("../data/world-data");
  if (discovery[1] === "spa") {
    const places = await publicCatalogSelectedSummaries<SpaPlusSite>("spa", ids);
    return spaPlacesFromSites(places)[0] ?? null;
  }
  const places = await publicCatalogSelectedSummaries<(typeof hourlyCatalog.places)[number]>("rooms", ids);
  return hourlyPlacesFromCatalog(places)[0] ?? null;
}

export async function PlaceEntryHeading({ path, vacationId }: { path: string; vacationId: string | null }) {
  const place = await readPlaceHeading(path, vacationId).catch(() => null);
  if (!place?.name) return null;
  return <section className="shell property-title place-entry-heading">
    <div><div className="place-entry-heading__title" role="heading" aria-level={1}>{place.name}</div>{place.location ? <p>{[place.location, place.area].filter(Boolean).join(", ")}</p> : null}</div>
  </section>;
}
