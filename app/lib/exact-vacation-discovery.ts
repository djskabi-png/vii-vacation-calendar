import { daysBetween, validDate } from "./vii-live-search.ts";
import { validVacationRooms, type VacationSearchRoom } from "./vacation-party.ts";

export const EXACT_VACATION_DISCOVERY_HEADER = "x-vii-exact-discovery";
export const DATED_DISCOVERY_POLICY = { freshMs: 60_000, staleMs: 30 * 60_000 };

export function exactVacationDiscoveryKey(value: Record<string, unknown>) {
  const { from, till, guests, rooms } = value;
  if (value.world !== "vacations" || value.discoverySearch !== true || value.includePlaces !== undefined ||
      value.region !== undefined || value.candidates !== undefined || value.slot !== undefined ||
      typeof guests !== "number" || !validDate(from) || !validDate(till) || !validVacationRooms(rooms, guests)) return null;
  const nights = daysBetween(from, till);
  if (nights < 1 || nights > 30) return null;
  return ["dated-search", "vacations", from, till, guests, rooms, null] as const;
}

export function exactVacationDiscoveryBody(from: string, till: string, guests: number, rooms: VacationSearchRoom[]) {
  return JSON.stringify({ world: "vacations", from, till, guests, discoverySearch: true, rooms });
}

export function validDatedSnapshot(value: unknown) {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { results?: unknown }).results));
}
