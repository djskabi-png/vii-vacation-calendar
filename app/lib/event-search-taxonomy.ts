import supplierEventAmenityLabels from "../data/event-search-amenity-labels.json" with { type: "json" };
import type { EventPlace } from "../data/site-data.ts";
import { normalizedAmenityLabel } from "./supplier-amenity-filters.ts";
import { matchesSearchLocation } from "../data/search-taxonomy.ts";
import { legacyEventVenueTypes, matchesLegacyEventArea } from "./legacy-event-type-memberships.ts";
import { canonicalSearchLocation } from "./geographic-names.ts";
import { completePlaceSearchResults, nearbyEventResults } from "./nearby-recommendations.ts";
import type { PublicGeographyNode } from "./geography-search.ts";

type EventSearchSource = Pick<EventPlace, "name" | "description" | "features" | "audiences" | "type" | "eventTypes" | "eventFacilityLabels" | "searchFilterIds">;
type FacetDefinition = { label: string; pattern: RegExp };
const eventVenueTypeAliases = new Map([
  ["לופט", "לופטים"], ["וילה", "וילות"], ["מתחם אירוח", "מתחמי אירוח"],
  ["מתחם אירועים", "מתחמי אירועים"], ["מתחם קיץ", "מתחמי קיץ"], ["חדר קריוקי", "חדרי קריוקי"],
]);
export function normalizeEventVenueType(value: string | null) {
  const label = value?.trim() || "הכל";
  return eventVenueTypeAliases.get(label) || label;
}

export function eventVenueTypes(place: Pick<EventPlace, "type"> & { slug?: string; supplierId?: unknown; types?: readonly string[] }) {
  return [...new Set([place.type, ...(place.types || []), ...legacyEventVenueTypes(place)].map(normalizeEventVenueType))];
}

export function matchesEventVenueType(place: Pick<EventPlace, "type"> & { slug?: string; supplierId?: unknown; types?: readonly string[] }, selection: string) {
  const requested = normalizeEventVenueType(selection);
  return requested === "הכל" || eventVenueTypes(place).includes(requested);
}

export function matchesEventSearchLocation(place: { slug?: string; supplierId?: unknown; area?: string; location?: string }, area: string) {
  const location = canonicalSearchLocation(area);
  return matchesSearchLocation(place, location) || matchesLegacyEventArea(place, location);
}

export function eventRegionInventory(places: readonly EventPlace[], area: string, geography: readonly PublicGeographyNode[] = []) {
  const location = canonicalSearchLocation(area);
  const exact = places.filter(place => matchesEventSearchLocation(place, location));
  const nearby = nearbyEventResults(places, location, exact.length, geography);
  const count = completePlaceSearchResults(exact, nearby, place => place.slug).length;
  return { count, includesNearby: count > new Set(exact.map(place => place.slug)).size };
}

const venueTypes: FacetDefinition[] = [
  { label: "וילות", pattern: /וילה|villa/i },
  { label: "לופטים", pattern: /לופט|loft/i },
  { label: "חדרי קריוקי", pattern: /חדר(?:י)? קריוקי/ },
  { label: "מתחמי קיץ", pattern: /מתח(?:ם|מי) קיץ/ },
  { label: "מתחמי אירוח", pattern: /מתח(?:ם|מי) אירוח|ריזורט|resort|מתחם נופש/i },
];

export const eventVenueTypeOrder = ["לופטים", "מתחמי אירועים", "מתחמי אירוח", "וילות", "מתחמי קיץ", "חדרי קריוקי"] as const;

export const legacyEventOccasions: FacetDefinition[] = [
  { label: "מסיבות", pattern: /מסיב|חגיג/ },
  { label: "ימי הולדת", pattern: /י(?:ום|מי) הולדת/ },
  { label: "מסיבת רווקות", pattern: /רווקות/ },
  { label: "מסיבת רווקים", pattern: /רווקים/ },
  { label: "בר או בת מצווה", pattern: /בר\s*(?:או|\/)?\s*בת מצווה|בת מצווה|בר מצווה/ },
  { label: "חתונות", pattern: /חתונ|חופה/ },
  { label: "אירועים משפחתיים", pattern: /משפח/ },
  { label: "אירועים פרטיים", pattern: /אירוע(?:ים)?\s+פרט/ },
  { label: "אירועי חברה", pattern: /אירועי? חברה|אירועי? עסק|כנס|ועדי עובדים/ },
  { label: "ערבי גיבוש", pattern: /גיבוש/ },
  { label: "ימי כיף", pattern: /י(?:ום|מי) כיף/ },
  { label: "הצעות נישואין", pattern: /הצע(?:ת|ות) נישואין/ },
  { label: "קבוצות", pattern: /קבוצ/ },
  { label: "ברית או בריתה", pattern: /\bברית(?:ה|ות)?\b/ },
  { label: "שבתות חתן", pattern: /שבת(?:ות)? חתן/ },
  { label: "התארגנות כלה", pattern: /התארגנות כלה/ },
];

export const legacyEventFacilities: FacetDefinition[] = [
  { label: "בריכת שחייה", pattern: /בריכ/ },
  { label: "בריכה מחוממת ומקורה", pattern: /בריכ[^.]{0,45}(?:מחוממ|מקור)|(?:מחוממ|מקור)[^.]{0,45}בריכ/ },
  { label: "ג׳קוזי ספא", pattern: /ג[׳'’]?קוזי|גקוזי/ },
  { label: "סאונה", pattern: /סאונה/ },
  { label: "פינת מנגל", pattern: /מנגל|ברביקיו|^(?:פינת )?bbq\b/i },
  { label: "חצר או גינה", pattern: /חצר|גינה|מדשא/ },
  { label: "מערכת הגברה", pattern: /הגבר|מערכת שמע|סאונד/ },
  { label: "ערכת קריוקי", pattern: /קריוקי/ },
  { label: "מקרן", pattern: /מקרן/ },
  { label: "מערכות תאורה", pattern: /תאור/ },
  { label: "עמדת דיג׳יי", pattern: /דיג.?יי|\bdj\b/i },
  { label: "מטבח מאובזר", pattern: /מטבח/ },
  { label: "בר אלכוהול", pattern: /בר אלכוהול|בר (?:עם|חיצוני|מאובזר)|כסאות בר/ },
  { label: "חדר קולנוע", pattern: /חדר קולנוע/ },
  { label: "חניה פרטית", pattern: /חניה/ },
  { label: "שולחן סנוקר", pattern: /סנוקר/ },
  { label: "שולחן פינג פונג", pattern: /פינג פונג/ },
  { label: "שולחן פוקר", pattern: /פוקר/ },
  { label: "שולחן כדורגל", pattern: /שולחן כדורגל/ },
  { label: "הוקי אוויר", pattern: /הוקי אוויר/ },
  { label: "ללא הגבלת רעש", pattern: /ללא הגבל(?:ת|ות) רעש|אין הגבלת רעש/ },
];

export const eventOccasionOrder = legacyEventOccasions.map((definition) => definition.label);
export const eventFacilityOrder = legacyEventFacilities.map((definition) => definition.label);

// Search URLs historically used both the natural singular form ("יום הולדת")
// and the catalog facet form ("ימי הולדת"). Keep the canonical facet for
// headings/links, but accept the approved singular/plural aliases in the
// predicate so a copied search URL cannot silently become a false zero result.
const eventOccasionAliases = new Map([
  ["יום הולדת", "ימי הולדת"],
  ["מסיבה", "מסיבות"],
  ["חתונה", "חתונות"],
  ["אירוע חברה", "אירועי חברה"],
  ["אירוע פרטי", "אירועים פרטיים"],
  ["קבוצה", "קבוצות"],
]);

export function normalizeEventOccasion(value: string | null) {
  const label = value?.trim() || "הכל";
  return eventOccasionAliases.get(label) || label;
}

export function matchesEventOccasion(place: EventSearchSource, selection: string) {
  const requested = normalizeEventOccasion(selection);
  const values = eventSearchOccasions(place);
  return requested === "הכל" || values.some((value) => normalizeEventOccasion(value) === requested);
}

export function orderedEventFacetValues(values: Iterable<string>, preferredOrder: readonly string[]) {
  const remaining = new Set(Array.from(values).filter(Boolean));
  const ordered = preferredOrder.filter((value) => remaining.delete(value));
  return [...ordered, ...Array.from(remaining).sort((left, right) => left.localeCompare(right, "he"))];
}

const eventNoiseLabels = new Set(["ללא הגבלת רעש", "ללא הגבלות רעש", "ללא הגבלת רעש כלל", "אין הגבלת רעש", "ללא מגבלות רעש"]);

const restrictedAmenity = /^(?:לא|אין|בלי|ללא|נוף|גישה ל|אזור)\s|\b(?:optional|nearby)\b|(?:בתשלום נפרד|מחוץ למתחם|לא כלול|ללא גישה)/i;

export function eventSearchVenueType(place: EventSearchSource) {
  if (place.type && place.type !== "מקום לאירועים") return place.type;
  return venueTypes.find((definition) => definition.pattern.test(place.name))?.label || "מתחמי אירועים";
}

function eventFacetLabels(place: Pick<EventSearchSource, "features" | "eventFacilityLabels" | "searchFilterIds">) {
  const supplierLabels = supplierEventAmenityLabels as Record<string, string>;
  return [...new Set([...(place.eventFacilityLabels ?? place.features ?? []),
    ...(place.searchFilterIds || []).flatMap((id) => supplierLabels[id] ?? []),
  ].map(normalizedAmenityLabel))];
}

export function eventSearchOccasions(place: EventSearchSource) {
  const known = new Set(legacyEventOccasions.map(({ label }) => label));
  const labels = eventFacetLabels(place);
  const fromFacilities = labels.map(normalizeEventOccasion).filter((label) => known.has(label));
  if (place.eventFacilityLabels?.some((label) => normalizedAmenityLabel(label) === "משפחות")) {
    fromFacilities.push("אירועים משפחתיים");
  }
  // Accepted supplier feature rows sometimes list multiple supported occasions
  // with an explicit suitability label. Descriptions and generic customer
  // references are never sufficient to establish a search match.
  const suitableOccasionLabels = (place.eventFacilityLabels ?? place.features ?? []).filter((label) =>
    /^(?:מתאים(?:ה|ים|ות)?|מושלם(?:ת|ים|ות)?|מיוחד(?:ת|ים|ות)?)\s+ל|^הלוקיישן המושלם ל/.test(label)
    && !/\b(?:excluding|except)\b|(?:לא מתאים|לא מקבלים|ללא|למעט|מלבד|חוץ מ)/i.test(label));
  const explicit = legacyEventOccasions.filter(({ pattern }) => suitableOccasionLabels.some(label => pattern.test(label))).map(({ label }) => label);
  return [...new Set([...(place.eventTypes || []), ...fromFacilities, ...explicit])];
}

export function eventSearchFacilities(place: EventSearchSource) {
  const labels = eventFacetLabels(place);
  const result = new Set<string>();
  for (const label of labels) {
    if (eventNoiseLabels.has(label)) {
      result.add("ללא הגבלת רעש");
      continue;
    }
    if (restrictedAmenity.test(label)) continue;
    for (const facility of legacyEventFacilities) {
      if (facility.label === "ללא הגבלת רעש") continue;
      if (facility.label === "בריכה מחוממת ומקורה") {
        if (/^בריכ/.test(label) && /מחוממ/.test(label) && /מקור/.test(label) && !/(?:ללא|בלי|לא)\s+(?:חימום|קירוי|מחוממת|מקורה)/.test(label)) result.add(facility.label);
      } else if (normalizedAmenityLabel(facility.label) === label || facility.pattern.exec(label)?.index === 0) result.add(facility.label);
    }
  }
  return [...result];
}

export function eventHasNoNoiseLimit(place: { features?: readonly string[]; eventFacilityLabels?: readonly string[] }) {
  return (place.eventFacilityLabels ?? place.features ?? []).some((label) => eventNoiseLabels.has(normalizedAmenityLabel(label)));
}

export function eventSearchTaxonomy(place: EventSearchSource) {
  return { type: eventSearchVenueType(place), eventTypes: eventSearchOccasions(place), features: eventSearchFacilities(place) };
}
