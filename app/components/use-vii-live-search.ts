"use client";

import { useEffect, useState } from "react";
import type { EventSlot, LiveSearchResult, LiveSearchRoom, LiveSearchWorld } from "../lib/vii-live-search";
import type { EventDealPlace } from "../lib/event-deal-labels";
import { discoveryJson } from "../lib/discovery-client-cache.ts";
import { EVENT_DISCOVERY_VERSION, EVENT_DISCOVERY_MAX_AGE_MS, eventDiscoveryResponseMatches } from "../lib/event-discovery-contract.ts";
import { exactVacationDiscoveryBody } from "../lib/exact-vacation-discovery.ts";
import { exactVacationDiscovery } from "../lib/exact-vacation-discovery-client.ts";
import { matchVacationHoliday } from "../lib/vacation-holiday-match-client.ts";
import { EVENT_SEARCH_REQUEST_HEADER } from "../lib/event-search-request.ts";
import { consumeEarlyEventVenueQuote, EVENT_VENUE_QUOTE_TIMEOUT_MS } from "../lib/event-venue-quote-preload";

export type LiveSearchState = {
  status: "idle" | "loading" | "ready" | "error";
  results: Record<number, LiveSearchResult>;
  resultOrder: number[];
  checkedAt: string | null;
  places?: EventDealPlace[];
  expandedRegion?: boolean;
  regionalOrder?: number[];
  stale?: boolean;
  snapshotCheckedAt?: string;
};

export type HolidayLiveSearchState = LiveSearchState & {
  holidayId: number | null;
  holidayName?: string;
  matched: boolean;
  stayPlan?: { minNights: number; maxNights: number };
};

const idle: LiveSearchState = { status: "idle", results: {}, resultOrder: [], checkedAt: null };

export function useViiLiveSearch(world: LiveSearchWorld, from: string | null, till: string | null, guests: number, hours?: number, rooms?: LiveSearchRoom[], slot?: EventSlot, retry = 0, includePlaces = false, region?: string, datedDiscovery = false) {
  const roomKey = rooms?.map((room) => `${room.adults}-${room.children || 0}-${room.infants || 0}`).join(",") || "";
  const key = from && till ? `${world}|${from}|${till}|${guests}|${world === "events" ? slot || "both" : hours || ""}|${roomKey}|${retry}|${includePlaces}|${region || ""}|${datedDiscovery}` : "";
  const exactBody = world === "vacations" && datedDiscovery && !includePlaces && from && till && rooms?.length
    ? exactVacationDiscoveryBody(from, till, guests, rooms) : null;
  const liveEventVenue = world === "events" && !includePlaces && !datedDiscovery;
  const body = exactBody ?? JSON.stringify({ world, from, till, guests, ...(datedDiscovery ? { discoverySearch: true } : {}), ...(world === "events" && slot ? { slot } : {}), ...(world === "events" && includePlaces ? { includePlaces: true, discoveryVersion: EVENT_DISCOVERY_VERSION, ...(region ? { region } : {}) } : {}), ...(world === "vacations" && rooms?.length ? { rooms } : {}) });
  const [value, setValue] = useState<{ key: string; state: LiveSearchState } | null>(null);

  useEffect(() => {
    if (!key || !from || !till) return;
    const controller = new AbortController();
    const init = {
      method: "POST",
      headers: {
        "Content-Type": "application/json", Accept: "application/json",
        ...(world === "events" && !includePlaces ? { [EVENT_SEARCH_REQUEST_HEADER]: "1" } : {}),
      },
      body,
      cache: "no-store" as const,
      ...(datedDiscovery ? {
        // Dated discovery is an idempotent read. A cold Worker request can
        // legitimately cross the generic five-second UI budget even though a
        // verified snapshot is about to arrive. Keep the current catalogue on
        // screen and allow one bounded recovery attempt instead of converting
        // a slow success into an empty result page.
        timeoutMs: 12_000,
        totalTimeoutMs: 18_000,
        retries: 1,
        retrySafe: true,
        freshMs: 60_000,
        staleMs: 30 * 60_000,
      } : {}),
      // A cold event-discovery snapshot may perform one server-side,
      // lease-protected recovery. Give that bounded recovery enough time while
      // keeping transactional detail and booking checks on the shorter default.
      ...(world === "events" && includePlaces ? { timeoutMs: 12_000, totalTimeoutMs: 18_000, retries: 1, retrySafe: true, freshMs: 60_000, staleMs: EVENT_DISCOVERY_MAX_AGE_MS } : {}),
      ...(liveEventVenue ? { timeoutMs: EVENT_VENUE_QUOTE_TIMEOUT_MS, retries: 0 } : {}),
      shouldCache: (value: unknown) => !liveEventVenue && (!includePlaces || eventDiscoveryResponseMatches(value, from, guests, region)),
      signal: controller.signal,
    };
    // Party composition is part of availability identity. Without roomKey,
    // simultaneous whole-villa and multi-unit checks could share the wrong
    // in-flight or cached response.
    const fetchQuote = () => discoveryJson("/api/vii/live-search", `${world}:${from}:${till}:${includePlaces ? "places" : "results"}:${roomKey}`, init);
    const earlyQuote = liveEventVenue ? consumeEarlyEventVenueQuote(body) : undefined;
    // A matching early request already started a live check. Retrying it here
    // on a slow or lost response would start another supplier check.
    const request = exactBody ? exactVacationDiscovery(exactBody) : earlyQuote ?? fetchQuote();
    (request as Promise<{ discoveryVersion?: number; scope?: {date:string;guests:number}; cache?:{status:string;checkedAt?:string}; region?: string; expandedRegion?: boolean; regionalOrder?: number[]; checkedAt: string | null; results: LiveSearchResult[]; places?: EventDealPlace[] }>).then((result) => {
      if (!Array.isArray(result?.results) || (includePlaces && (result.region || undefined) !== region)) throw new Error("invalid_result");
      if (includePlaces && !eventDiscoveryResponseMatches(result, from, guests, region)) throw new Error("expired_event_snapshot");
      if (!controller.signal.aborted) setValue({ key, state: {
        status: "ready",
        results: Object.fromEntries(result.results.map((item) => [item.siteID, item])),
        resultOrder: result.results.map((item) => item.siteID),
        checkedAt: result.checkedAt,
        ...(result.cache ? { stale: result.cache.status === "stale", snapshotCheckedAt: result.cache.checkedAt } : {}),
        ...(includePlaces ? { places: Array.isArray(result.places) ? result.places : [] } : {}),
        ...(includePlaces && region ? { expandedRegion: result.expandedRegion === true, regionalOrder: Array.isArray(result.regionalOrder) ? result.regionalOrder : [] } : {}),
      } });
    }).catch(() => {
      if (!controller.signal.aborted) setValue(previous => previous?.key === key && previous.state.status === "ready"
        && (!includePlaces || Date.now() - Date.parse(previous.state.snapshotCheckedAt || "") <= EVENT_DISCOVERY_MAX_AGE_MS)
        ? { key, state: { ...previous.state, stale: true } }
        : { key, state: { status: "error", results: {}, resultOrder: [], checkedAt: null } });
    });
    return () => controller.abort();
  }, [key, body, world, from, till, guests, roomKey, includePlaces, region, datedDiscovery, exactBody, liveEventVenue]);

  if (!key) return idle;
  return value?.key === key ? value.state : { ...idle, status: "loading" as const };
}

export function useViiFlexibleLiveSearch(candidates: Array<{ from: string; till: string }>, guests: number, rooms?: LiveSearchRoom[], retry = 0) {
  const candidateKey = candidates.map((candidate) => `${candidate.from}|${candidate.till}`).join(",");
  const roomKey = rooms?.map((room) => `${room.adults}-${room.children || 0}-${room.infants || 0}`).join(",") || "";
  const key = candidateKey ? `vacations-flexible|${candidateKey}|${guests}|${roomKey}|${retry}` : "";
  const [value, setValue] = useState<{ key: string; state: LiveSearchState } | null>(null);

  useEffect(() => {
    if (!key || !candidates.length) return;
    const controller = new AbortController();
    const first = candidates[0];
    const lastTill = candidates.reduce((latest, candidate) => candidate.till > latest ? candidate.till : latest, first.till);
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ world: "vacations", from: first.from, till: lastTill, guests, rooms, candidates, discoverySearch: true }),
      cache: "no-store" as const,
      signal: controller.signal,
    };
    const request = discoveryJson("/api/vii/live-search", `vacations-flexible:${candidateKey}:${roomKey}`, init);
    (request as Promise<{ cache?: { status: string }; checkedAt: string | null; results: LiveSearchResult[] }>).then((result) => {
      if (!Array.isArray(result.results)) throw new Error("invalid_result");
      if (!controller.signal.aborted) setValue({ key, state: {
        status: "ready",
        results: Object.fromEntries(result.results.map((item) => [item.siteID, item])),
        resultOrder: result.results.map((item) => item.siteID),
        checkedAt: result.checkedAt,
        ...(result.cache ? { stale: result.cache.status === "stale" } : {}),
      } });
    }).catch(() => {
      if (!controller.signal.aborted) setValue({ key, state: { status: "error", results: {}, resultOrder: [], checkedAt: null } });
    });
    return () => controller.abort();
  }, [candidateKey, candidates, guests, key, roomKey]);

  if (!key) return idle;
  return value?.key === key ? value.state : { ...idle, status: "loading" as const };
}

export function useViiHolidayLiveSearch(
  id: number | null,
  guests: number,
  part = "all",
  retry = 0,
  candidate?: { from: string; till: string } | null,
) {
  const candidateKey = candidate ? `${candidate.from}|${candidate.till}` : "";
  const key = id || candidateKey ? `vacations-holiday|${id || `match:${candidateKey}`}|${guests}|${part}|${retry}` : "";
  const [value, setValue] = useState<{ key: string; state: HolidayLiveSearchState } | null>(null);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let matchedHoliday: { id: number; name?: string } | null = id ? { id } : null;
    const wait = (delay: number) => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(resolve, delay);
      controller.signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(controller.signal.reason); }, { once: true });
    });
    const load = async () => {
      const params = new URLSearchParams({ guests: String(guests), part, proof: "verified-offers-v1",
        ...(id ? { id: String(id) } : candidate ? { matchFrom: candidate.from, matchTill: candidate.till } : {}) });
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await (candidate && !id && retry === 0 && attempt === 0 ? matchVacationHoliday(candidate, guests, part) : discoveryJson(`/api/vii/home-holiday-deals?${params}`, `${key}:attempt:${attempt}`, {
          signal: controller.signal, cache: "no-store" as const, retries: 0, staleWhileRevalidate: false,
        })) as { matched?: boolean; holiday?: { id: number; name?: string }; availabilityStatus?: string; checkedAt?: string | null; stayPlan?: { minNights: number; maxNights: number }; deals?: Array<{ siteID: number; from: string; till: string; total: number | null; nights: number; priceGuests: number; onlineBooking?: boolean; roomID?: number }> };
        if (controller.signal.aborted) return;
        if (response.matched === false && !id) {
          if (!controller.signal.aborted) setValue({ key, state: { ...idle, status: "ready", holidayId: null, matched: false } });
          return;
        }
        if (!response.holiday || !Number.isSafeInteger(response.holiday.id) || response.holiday.id <= 0) throw new Error("invalid_holiday");
        matchedHoliday = response.holiday;
        if (response.availabilityStatus === "refreshing" && attempt < 3) {
          if (!controller.signal.aborted) setValue({ key, state: { ...idle, status: "loading", holidayId: response.holiday.id, holidayName: response.holiday.name, matched: true } });
          await wait(700 * (attempt + 1));
          continue;
        }
        if (response.availabilityStatus !== "verified" || !Array.isArray(response.deals)) throw new Error("holiday_not_ready");
        const results: LiveSearchResult[] = response.deals.map((deal) => ({ siteID: deal.siteID, available: true,
          onlineBooking: deal.onlineBooking === true, total: deal.total, from: deal.from, till: deal.till, start: null, reason: null,
          roomCount: 1, priceGuests: deal.priceGuests, priceMode: deal.nights > 1 ? "nightly_average" : "stay_total",
          ...(deal.roomID ? { roomID: deal.roomID } : {}) }));
        if (!controller.signal.aborted) setValue({ key, state: { status: "ready", results: Object.fromEntries(results.map((item) => [item.siteID, item])), resultOrder: results.map((item) => item.siteID), checkedAt: response.checkedAt ?? null,
          holidayId: response.holiday.id, holidayName: response.holiday.name, matched: true, ...(response.stayPlan ? { stayPlan: response.stayPlan } : {}) } });
        return;
      }
    };
    load().catch(() => { if (!controller.signal.aborted) setValue({ key, state: { ...idle, status: matchedHoliday ? "error" : "ready", holidayId: matchedHoliday?.id ?? null, holidayName: matchedHoliday?.name, matched: Boolean(matchedHoliday) } }); });
    return () => controller.abort();
  }, [candidate?.from, candidate?.till, guests, id, key, part, retry]);

  if (!key) return { ...idle, holidayId: null, matched: false } satisfies HolidayLiveSearchState;
  return value?.key === key ? value.state : { ...idle, status: "loading" as const, holidayId: id, matched: Boolean(id) } satisfies HolidayLiveSearchState;
}
