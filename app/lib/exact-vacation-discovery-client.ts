import { discoveryJson } from "./discovery-client-cache.ts";
import { DATED_DISCOVERY_POLICY, EXACT_VACATION_DISCOVERY_HEADER, exactVacationDiscoveryBody, validDatedSnapshot } from "./exact-vacation-discovery.ts";
import { collapseVacationPartyRooms, vacationRoomGuests, vacationRoomsFromSearchParams } from "./vacation-party.ts";
import { vacationStayFromSearch } from "./vacation-date-range.ts";
import type { SiteLanguage } from "../i18n/locale-routing.ts";
import type { LiveSearchResult } from "./vii-live-search.ts";

type ExactDiscovery = {
  checkedAt: string | null;
  results: LiveSearchResult[];
  cache?: { status: string; checkedAt?: string };
};
const pending = new Map<string, Promise<ExactDiscovery>>();

export function exactVacationDiscovery(body: string) {
  const previous = pending.get(body);
  if (previous) return previous;
  const operation = discoveryJson<ExactDiscovery>("/api/vii/live-search", "exact-vacation-discovery", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", [EXACT_VACATION_DISCOVERY_HEADER]: "1" },
    body,
    cache: "no-store",
    timeoutMs: 12_000,
    totalTimeoutMs: 18_000,
    retries: 1,
    retrySafe: true,
    ...DATED_DISCOVERY_POLICY,
    staleWhileRevalidate: false,
    validateResponse: validDatedSnapshot,
    shouldCache: value => {
      const cache = (value as ExactDiscovery | null)?.cache;
      const age = Date.now() - Date.parse(cache?.checkedAt || "");
      return validDatedSnapshot(value) && cache?.status !== "stale" && age >= 0 && age < DATED_DISCOVERY_POLICY.freshMs;
    },
  });
  pending.set(body, operation);
  void operation.finally(() => {
    if (pending.get(body) === operation) pending.delete(body);
  }).catch(() => {});
  return operation;
}

/** Called only on a submitted navigation. The mounted results adopt the
 * same request by body identity, including the separate whole-villa party. */
export function startExactVacationDiscovery(params: URLSearchParams, language: SiteLanguage) {
  if (params.has("holiday") || params.has("dateMode") || pending.size >= 6) return;
  const stay = vacationStayFromSearch(params, language);
  if (!stay) return;
  const rooms = vacationRoomsFromSearchParams(params);
  const guests = vacationRoomGuests(rooms);
  for (const party of rooms.length === 1 ? [rooms] : [rooms, collapseVacationPartyRooms(rooms)]) {
    void exactVacationDiscovery(exactVacationDiscoveryBody(stay.from, stay.till, guests, party)).catch(() => {});
  }
}
