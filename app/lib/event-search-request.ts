import { EVENT_DISCOVERY_VERSION } from "./event-discovery-contract.ts";
import { daysBetween, validDate } from "./vii-live-search.ts";

export const EVENT_SEARCH_REQUEST_HEADER = "x-vii-event-search";

export function exactEventAvailability(body: Record<string, unknown>) {
  const { from, till, guests, slot, discoverySearch } = body;
  if (body.world !== "events" || !validDate(from) || !validDate(till)
    || typeof guests !== "number" || !Number.isSafeInteger(guests) || guests < 1 || guests > 1000
    || (slot !== undefined && slot !== "morning" && slot !== "evening")
    || (discoverySearch !== undefined && discoverySearch !== true)
    || Object.keys(body).some(key => !["world", "from", "till", "guests", "slot", "discoverySearch"].includes(key))) return null;
  const days = daysBetween(from, till);
  if (days < 0 || days > 62) return null;
  return {
    discovery: discoverySearch === true,
    from, till, guests, slot,
    key: ["dated-search", "events", EVENT_DISCOVERY_VERSION, from, till, guests, slot ?? "both", null] as const,
  };
}
