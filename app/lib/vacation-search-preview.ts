import type { Property } from "../data/site-data";
import { vacationRegionBySlug, vacationRegionListings } from "../data/vacation-landings.ts";
import { matchesVacationGuestCapacity } from "./vacation-inventory.ts";

type PreviewPlace = Pick<Property, "slug" | "name" | "location" | "area" | "image" | "guests" | "units" | "capacityScope" | "roomOptions">;
type PreviewCatalog = { world?: string; source?: string; entries: Array<{ summary: unknown }> };

export function vacationSearchPreview(target: URL, current: URL, catalog: PreviewCatalog | null) {
  if (current.pathname !== "/" || target.origin !== current.origin || target.search || target.hash) return null;
  const slug = /^\/vacations\/([a-z-]+)$/.exec(target.pathname)?.[1];
  const region = vacationRegionBySlug(slug);
  if (!region || catalog?.world !== "vacations" || catalog.source !== "runtime") return null;
  const verified = catalog.entries.flatMap(({ summary }) => {
    if (!summary || typeof summary !== "object") return [];
    const place = summary as Partial<PreviewPlace>;
    return typeof place.slug === "string" && /^vacation-\d+$/.test(place.slug)
      && typeof place.name === "string" && place.name.trim()
      && typeof place.location === "string" && typeof place.area === "string"
      && typeof place.guests === "number" && Number.isFinite(place.guests)
      ? [place as Property] : [];
  });
  const matching = vacationRegionListings(region, verified);
  const places: PreviewPlace[] = [];
  const seen = new Set<string>();
  for (const place of matching) {
    if (seen.has(place.slug) || !matchesVacationGuestCapacity(place, 2)) continue;
    seen.add(place.slug);
    places.push(place);
    if (places.length === 3) break;
  }
  return places.length ? { region, places } : null;
}
