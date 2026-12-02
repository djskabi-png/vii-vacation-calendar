"use client";
import { nearbySortCopy, nearbySortRegionalCopy } from "../i18n/nearby-sort-copy";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { nearbyDefaultSort } from "../lib/nearby-page-content";
import { canonicalNearestNearbyUrl } from "../lib/homepage-search-href";
import { proximityDistance, validProximityPoint, type ProximityPoint } from "../lib/proximity-sort";
import { useSiteLanguage } from "../i18n/locale-provider";

const storageKey = "vii-nearby-origin-v1";
const originChanged = "vii-nearby-origin-changed";
const maxAge = 15 * 60_000;
let pending: Promise<ProximityPoint> | null = null;
let memoryOrigin: { point: ProximityPoint; at: number } | null = null;

function savedOrigin(): ProximityPoint | null {
  if (memoryOrigin && Date.now() - memoryOrigin.at < maxAge) return memoryOrigin.point;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    return validProximityPoint(saved?.point) && Number.isFinite(saved.at)
      && Date.now() >= saved.at && Date.now() - saved.at < maxAge ? saved.point : null;
  } catch { return null; }
}

/** Called only after a nearby choice; coordinates stay in this tab's session, never in URLs or analytics. */
export function requestNearbyOrigin(): Promise<ProximityPoint> {
  const saved = savedOrigin();
  if (saved) return Promise.resolve(saved);
  if (pending) return pending;
  pending = new Promise<ProximityPoint>((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("location_unavailable")); return; }
    let settled = false;
    const deadline = window.setTimeout(() => { settled = true; reject(new Error("location_timeout")); }, 8500);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(deadline);
      const point = { lat: coords.latitude, lng: coords.longitude };
      if (!validProximityPoint(point)) { reject(new Error("location_unavailable")); return; }
      memoryOrigin = { point, at: Date.now() };
      try { sessionStorage.setItem(storageKey, JSON.stringify({ point, at: Date.now() })); } catch { /* Current selection still works without storage. */ }
      window.dispatchEvent(new Event(originChanged));
      resolve(point);
    }, (error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(deadline);
      reject(error);
    }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
  }).finally(() => { pending = null; });
  return pending;
}

export function useNearbySort() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const paramsKey = params.toString();
  const defaultSort = nearbyDefaultSort(pathname, params.get("sort"));
  const active = defaultSort === "nearest";
  const [origin, setOrigin] = useState<ProximityPoint | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  useEffect(() => {
    const canonical = canonicalNearestNearbyUrl(new URL(`${pathname}${paramsKey ? `?${paramsKey}` : ""}`, "https://vii.invalid"));
    if (!canonical) return;
    router.replace(`${canonical.pathname}${canonical.search}`, { scroll: false });
  }, [paramsKey, pathname, router]);
  useEffect(() => {
    const point = active ? savedOrigin() : null;
    setOrigin(point);
    setStatus(point ? "ready" : "idle");
    if (!active) return;
    const syncOrigin = () => {
      const next = savedOrigin();
      if (next) { setOrigin(next); setStatus("ready"); }
    };
    window.addEventListener(originChanged, syncOrigin);
    return () => window.removeEventListener(originChanged, syncOrigin);
  }, [active]);
  const request = useCallback(async () => {
    if (!active) return;
    setStatus("loading");
    try {
      setOrigin(await requestNearbyOrigin());
      setStatus("ready");
    } catch {
      setOrigin(null);
      setStatus("error");
    }
  }, [active]);
  const distance = useCallback((item: unknown) => proximityDistance(origin, item), [origin]);
  return { active, defaultSort, origin, status, distance, request };
}

export function NearbySortStatus({ state, regionalOnly = false }: { state: ReturnType<typeof useNearbySort>; regionalOnly?: boolean }) {
  const { language } = useSiteLanguage();
  if (!state.active) return null;
  const copy = nearbySortCopy[language];
  const regional = nearbySortRegionalCopy[language];
  if (state.status === "ready" && !regionalOnly) return null;
  return <div className="shell nearby-sort-status" role="status" aria-busy={state.status === "loading"}>
    <p>{state.status === "ready" ? regionalOnly ? regional : copy.ready : state.status === "error" ? copy.error : state.status === "loading" ? copy.loading : copy.idle}</p>
    {(state.status === "idle" || state.status === "error") && <button type="button" className="button secondary" onClick={state.request}>{state.status === "error" ? copy.retry : copy.action}</button>}
  </div>;
}
