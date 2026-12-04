import { spaSearchDateMode } from "./spa-deal-window.ts";

type AvailabilityRead = { pending: Promise<number[]>; expires: number };
const reads = new Map<string, AvailabilityRead>();
const freshFor = 30_000;

// Share the read started by the calendar with the results for the same date.
// This reads the published discovery snapshot, never the booking endpoint.
export function loadSpaSearchDate(date: string): Promise<number[]> {
  const now = Date.now();
  const existing = reads.get(date);
  if (existing && existing.expires > now) return existing.pending;
  for (const [key, entry] of reads) {
    if (entry.expires <= now) reads.delete(key);
  }

  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 12_000);
  const pending = fetch(`/api/spa/search-availability?${new URLSearchParams({ date })}`, { signal: controller.signal })
    .then(async response => {
      if (!response.ok) throw new Error("availability_unavailable");
      const body = await response.json();
      if (body.mode !== "check" || !Array.isArray(body.availableSiteIds)
        || !body.availableSiteIds.every((id: unknown) => Number.isSafeInteger(id) && Number(id) > 0)) {
        throw new Error("invalid_availability");
      }
      return body.availableSiteIds as number[];
    }).finally(() => clearTimeout(deadline));
  const entry = { pending, expires: now + freshFor };
  reads.set(date, entry);
  void pending.catch(() => {
    if (reads.get(date) === entry) reads.delete(date);
  });
  return pending;
}

export function warmSpaSearchDate(date: string) {
  if (spaSearchDateMode(date) === "check") void loadSpaSearchDate(date).catch(() => {});
}

export function isSpaDateOnlyNavigation(current: URL, target: URL) {
  if (current.origin !== target.origin || current.pathname !== target.pathname
    || !/^\/(?:en\/|fr\/|ru\/)?spas\/?$/.test(current.pathname)
    || current.hash || target.hash || current.search === target.search) return false;
  function withoutDate(url: URL) {
    const query = new URLSearchParams(url.search);
    query.delete("date");
    query.delete("withoutDate");
    query.sort();
    return query.toString();
  }
  return ["date", "withoutDate"].some(key => current.searchParams.get(key) !== target.searchParams.get(key))
    && withoutDate(current) === withoutDate(target);
}
