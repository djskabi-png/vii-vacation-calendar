import { canonicalSearchLocation, locationMatchesQuery, normalizeGeographicName } from "./geographic-names.ts";
import type { PublicGeographyNode } from "./geography-search.ts";

export const DESTINATION_PAGE_SIZE = 8;
export const QUICK_DESTINATIONS = ["כל הארץ", "צפון", "מרכז", "דרום", "ירושלים והרי יהודה", "אילת והערבה"];
export type Destination = { key: string; value: string; level: PublicGeographyNode["level"] | "country"; aliases: string[] };

/** The inventory stays complete. The suggestion limit applies after matching. */
export function destinationInventory(nodes: readonly PublicGeographyNode[], fallback: readonly string[]): Destination[] {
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
  for (const value of [...QUICK_DESTINATIONS, ...fallback].map(canonicalSearchLocation)) {
    if (!value || result.some(item => item.value === value)) continue;
    result.push({ key: `fallback:${value}`, value, level: value === "כל הארץ" ? "country" : "area", aliases: [] });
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

export function recentDestinations(raw: unknown, inventory: readonly Destination[]): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set(inventory.map(item => item.value));
  return [...new Set(raw.filter((item): item is string => typeof item === "string").map(canonicalSearchLocation))].filter(value => value !== "כל הארץ" && valid.has(value)).slice(0, 3);
}
