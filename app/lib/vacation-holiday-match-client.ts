import type { SiteLanguage } from "../i18n/locale-routing.ts";
import { discoveryJson } from "./discovery-client-cache.ts";
import { vacationStayFromSearch } from "./vacation-date-range.ts";

type Dates = { from: string; till: string };
const pending = new Map<string, Promise<unknown>>();

export function matchVacationHoliday({ from, till }: Dates, guests: number, part: string) {
  const key = `vacations-holiday|match:${from}|${till}|${guests}|${part}|0:attempt:0`;
  const active = pending.get(key);
  if (active) return active;
  const params = new URLSearchParams({ guests: String(guests), part, proof: "verified-offers-v1", matchFrom: from, matchTill: till });
  const operation = discoveryJson(`/api/vii/home-holiday-deals?${params}`, key, {
    cache: "no-store", retries: 0, staleWhileRevalidate: false,
  });
  pending.set(key, operation);
  const clear = () => pending.delete(key);
  void operation.then(clear, clear);
  return operation;
}

export function startVacationHolidayMatch(params: URLSearchParams, language: SiteLanguage) {
  if (params.has("holiday") || params.has("dateMode") || pending.size >= 6) return;
  const guests = Number(params.get("guests") || (Number(params.get("adults") || 2) + Number(params.get("children") || 0)));
  if (![2, 6, 20].includes(guests)) return;
  const dates = vacationStayFromSearch(params, language);
  if (!dates) return;
  const inputPart = params.get("holidayPart") || "";
  const part = ["all", "opening", "middle", "ending"].includes(inputPart) ? inputPart : "all";
  void matchVacationHoliday(dates, guests, part).catch(() => {});
}
