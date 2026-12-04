import { canonicalSearchLocation, locationMatchesQuery, normalizeGeographicName } from "./geographic-names.ts";
import type { PlaceSearchResult } from "../data/search-place-inventory.ts";
import { vacationLocationGroups, type SearchMode } from "../data/search-taxonomy.ts";
import type { PublicGeographyNode } from "./geography-search.ts";

export const DESTINATION_PAGE_SIZE = 8;
export const QUICK_DESTINATIONS = ["כל הארץ", "צפון", "מרכז", "דרום", "ירושלים והרי יהודה", "אילת והערבה"];
export type Destination = { key: string; value: string; level: PublicGeographyNode["level"] | "country"; aliases: string[] };

export function destinationOptionKey(destination: Pick<Destination, "level" | "value">) {
  return destination.level + ":" + normalizeGeographicName(destination.value);
}

const primaryRegions = new Set(vacationLocationGroups[0].options.map(canonicalSearchLocation));
const subregions = new Set(vacationLocationGroups[1].options.map(canonicalSearchLocation));
const knownSettlements = new Set([...vacationLocationGroups[2].options, "חיפה", "תל אביב", "ירושלים"]);

export function fallbackDestinationLevel(label: string, catalogSettlements?: ReadonlySet<string>): Destination["level"] {
  const value = canonicalSearchLocation(label);
  if (value === "כל הארץ") return "country";
  if (primaryRegions.has(value)) return "district";
  if (subregions.has(value)) return "area";
  return knownSettlements.has(value) || catalogSettlements?.has(value) ? "city" : "area";
}

/** The inventory stays complete. The suggestion limit applies after matching. */
export function destinationInventory(nodes: readonly PublicGeographyNode[], fallback: readonly string[], catalogLocations: readonly string[] = []): Destination[] {
  const result: Destination[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!node || !["district", "area", "city"].includes(node.level) || typeof node.key !== "string" || typeof node.title !== "string" || !node.title.trim()) continue;
    const value = canonicalSearchLocation(node.title);
    const identity = `${node.level}:${normalizeGeographicName(value)}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    result.push({ key: node.key, value, level: node.level, aliases: [node.title, node.titleEn || "", node.slug || ""] });
  }
  const catalogSettlements = new Set(catalogLocations.map(canonicalSearchLocation));
  for (const value of [...QUICK_DESTINATIONS, ...fallback, ...catalogSettlements].map(canonicalSearchLocation)) {
    if (!value || result.some(item => item.value === value)) continue;
    result.push({ key: `fallback:${value}`, value, level: fallbackDestinationLevel(value, catalogSettlements), aliases: [] });
  }
  return result;
}

export function matchingDestinations(inventory: readonly Destination[], query: string, translate: (text: string) => string = text => text): Destination[] {
  const target = normalizeGeographicName(query);
  if (!target) return [];
  const score = (item: Destination) => {
    const labels = [item.value, ...item.aliases, translate(item.value)].map(normalizeGeographicName);
    return labels.includes(target) ? 0 : labels.some(label => label.startsWith(target)) ? 1 : 2;
  };
  return inventory.filter(item => locationMatchesQuery(item.value, query) || [item.value, ...item.aliases, translate(item.value)].some(label => normalizeGeographicName(label).includes(target)))
    .sort((a, b) => score(a) - score(b) || a.value.localeCompare(b.value, "he"))
    .slice(0, DESTINATION_PAGE_SIZE);
}

export function matchingNamedPlaces(inventory: readonly PlaceSearchResult[], query: string, limit: number, translate: (text: string) => string): PlaceSearchResult[] {
  const target = normalizeGeographicName(query);
  if (!target || limit <= 0) return [];
  const labels = (value: string) => [normalizeGeographicName(value), normalizeGeographicName(translate(value))];
  const score = (place: PlaceSearchResult) => {
    const names = labels(place.name);
    if (names.includes(target)) return 0;
    if (names.some(name => name.startsWith(target))) return 1;
    if (names.some(name => name.includes(target))) return 2;
    return [...labels(place.location), ...labels(place.area)].some(label => label.includes(target)) ? 3 : 4;
  };
  return inventory.map(place => ({ place, score: score(place) }))
    .filter(match => match.score < 4)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(match => match.place);
}

export const RECENT_SEARCHES_KEY = "vii-recent-searches-v1";
export const RECENT_SEARCH_PAGE_SIZE = 5;
const RECENT_SEARCH_LIMIT = 30;

export type RecentSearch = { mode: SearchMode; location: string; href: string };

function validRecentSearch(value: unknown): value is RecentSearch {
  if (!value || typeof value !== "object") return false;
  const { mode, location, href } = value as Partial<RecentSearch>;
  return (mode === "vacation" || mode === "events" || mode === "spa" || mode === "hourly")
    && typeof location === "string" && location.trim().length > 0 && location.length <= 160
    && typeof href === "string" && href.length <= 1200 && /^\/(?![\/\\])[a-z0-9]/i.test(href)
    && !/[\\\x00-\x20#]/.test(href);
}

export function readRecentSearches(storage: Pick<Storage, "getItem">): RecentSearch[] {
  try {
    const data: unknown = JSON.parse(storage.getItem(RECENT_SEARCHES_KEY) || "null");
    if (!Array.isArray(data)) return [];
    const records = new Map<string, RecentSearch>();
    for (const entry of data) {
      if (validRecentSearch(entry) && !records.has(entry.href)) records.set(entry.href, entry);
      if (records.size === RECENT_SEARCH_LIMIT) break;
    }
    return [...records.values()];
  } catch {
    return [];
  }
}

export function rememberRecentSearch(storage: Pick<Storage, "getItem" | "setItem">, search: RecentSearch): RecentSearch[] {
  const history = readRecentSearches(storage);
  if (!validRecentSearch(search)) return history;
  const next = [search, ...history.filter(entry => entry.href !== search.href)].slice(0, RECENT_SEARCH_LIMIT);
  try { storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)); } catch { /* Search works with storage disabled. */ }
  return next;
}
