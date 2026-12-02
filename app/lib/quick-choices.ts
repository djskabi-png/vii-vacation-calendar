import { QUICK_DESTINATIONS, fallbackDestinationLevel } from "./destination-picker.ts";
import type { SearchMode } from "../data/search-taxonomy.ts";

export const quickChoiceWorlds = ["vacation", "spa", "events", "hourly"] as const satisfies readonly SearchMode[];
export const quickChoiceIcons = ["nearby", "country", "district", "area", "city", "place", "calendar", "star", "link"] as const;
export const quickChoiceStates = ["active", "paused", "archived"] as const;
export type QuickChoiceWorld = typeof quickChoiceWorlds[number];
export type QuickChoiceIconName = typeof quickChoiceIcons[number];
export type QuickChoiceState = typeof quickChoiceStates[number];
export type QuickChoice = { id: string; label: string; icon: QuickChoiceIconName; href: string; state: QuickChoiceState };
export type QuickChoiceList = { revision: number; choices: QuickChoice[] };
export type QuickChoiceLists = Record<QuickChoiceWorld, QuickChoiceList>;

const destinationIds = ["country", "north", "center", "south", "jerusalem-hills", "eilat-arava"];
const builtInDestinations = new Map(destinationIds.map((id, index) => [id, QUICK_DESTINATIONS[index]]));
const firstChoices: QuickChoice[] = [
  { id: "nearby", label: "קרוב אליי", icon: "nearby", href: "", state: "active" },
  ...QUICK_DESTINATIONS.map((label, index): QuickChoice => ({
    id: destinationIds[index], label, icon: fallbackDestinationLevel(label), href: "", state: "active",
  })),
];

export function defaultQuickChoices(): QuickChoice[] {
  return firstChoices.map(choice => ({ ...choice }));
}

export function builtInQuickDestination(id: string) {
  return builtInDestinations.get(id);
}

export function isQuickChoiceWorld(value: unknown): value is QuickChoiceWorld {
  return quickChoiceWorlds.some(world => world === value);
}

const viiHosts = new Set(["vii.co.il", "www.vii.co.il", "vii.spaplus.co"]);

function normalizedHref(href: string): string | null {
  if (!href) return "";
  if (href.length > 500 || /[\\\u0000-\u0020\u007f]/.test(href)) return null;
  const internal = href.startsWith("/") && !href.startsWith("//");
  if (!internal && !/^https:\/\//i.test(href)) return null;
  try {
    const url = new URL(href, "https://vii.spaplus.co");
    if (url.username || url.password) return null;
    if (!internal && !viiHosts.has(url.host)) return url.href;
    const path = decodeURIComponent(url.pathname);
    if (/^\/(?:he\/|en\/|fr\/|ru\/)?(?:admin|api)(?:\/|$)/i.test(path) || /^\/[/\\]/.test(path)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function parseQuickChoices(value: unknown): QuickChoice[] | null {
  if (!Array.isArray(value) || value.length > 80) return null;
  const ids = new Set<string>();
  const choices: QuickChoice[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { id, icon, state, label: rawLabel, href: rawHref } = item as Record<string, unknown>;
    const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
    const href = typeof rawHref === "string" ? normalizedHref(rawHref.trim()) : null;
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(id) || ids.has(id)
      || !label || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label)
      || !quickChoiceIcons.includes(icon as QuickChoiceIconName) || !quickChoiceStates.includes(state as QuickChoiceState)
      || href === null || (!href && id !== "nearby" && !builtInQuickDestination(id))) return null;
    ids.add(id);
    choices.push({ id, label, icon: icon as QuickChoiceIconName, href, state: state as QuickChoiceState });
  }
  return choices;
}
