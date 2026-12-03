import { eventDealDate } from "./event-deal-dates.ts";

export const HOLIDAY_DISCOVERY_POLICY = { freshMs: 5 * 60_000, staleMs: 60 * 60_000 } as const;

export function holidayDiscoveryFreshness(arrival: string, now: Date) {
  const today = eventDealDate(0, now);
  const leadDays = (Date.parse(arrival) - Date.parse(today)) / 86_400_000;
  if (leadDays >= 30) return { freshMs: 180 * 60_000, staleMs: 210 * 60_000 };
  if (leadDays >= 7) return { freshMs: 60 * 60_000, staleMs: 80 * 60_000 };
  return HOLIDAY_DISCOVERY_POLICY;
}
