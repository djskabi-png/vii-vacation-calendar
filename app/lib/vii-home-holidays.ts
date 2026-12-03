import { getHomeDealsForDates, type HomeDeal } from "./vii-home-deals.ts";
import { availableHolidayParts, holidayDealWindow, holidayParts, holidayStayPlan, type HolidayPart } from "./holiday-deal-selection.ts";
import { firstDealDate } from "./deal-clock.ts";

const API_ROOT = "https://bizonline.co.il/api/ai/vii";

export type HomeHoliday = { id: number; name: string; from: string; till: string; nights: number; windowSearch: boolean; exactStay?: boolean; href?: string };

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed;
}

function israelToday(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return new Date(Date.UTC(value("year"), value("month") - 1, value("day")));
}

export async function getHomeHolidays(options: { token: string; now?: Date; fetchImpl?: typeof fetch }) {
  if (!options.token) throw new Error("missing_token");
  const response = await (options.fetchImpl ?? fetch)(`${API_ROOT}/holidays`, {
    headers: { Authorization: `Bearer ${options.token}`, Accept: "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("supplier_unavailable");
  const source = record(await response.json());
  if (!Array.isArray(source.holidays)) throw new Error("invalid_supplier_response");
  const today = new Date(`${firstDealDate(options.now ?? new Date())}T00:00:00Z`);
  const holidays: HomeHoliday[] = [];
  for (const value of source.holidays) {
    const item = record(value);
    const start = date(item.dateStart);
    const end = date(item.dateEnd);
    const id = item.holidayID;
    const name = typeof item.holidayName === "string" ? item.holidayName.trim() : "";
    if (!Number.isSafeInteger(id) || (id as number) <= 0 || !name || item.shown !== 1 || !start || !end || end < start || end < today) continue;
    const arrival = start < today ? today : start;
    const windowDays = Math.round((end.valueOf() - arrival.valueOf()) / 86_400_000);
    if (windowDays > 30) continue;
    const nights = Math.min(2, Math.max(1, windowDays));
    const windowSearch = item.windowSearch === 1 || item.isWindowSearch === 1;
    const checkout = new Date(arrival);
    checkout.setUTCDate(checkout.getUTCDate() + nights);
    const windowTill = end > arrival ? end : checkout;
    holidays.push({ id: id as number, name, from: arrival.toISOString().slice(0, 10), till: windowTill.toISOString().slice(0, 10), nights, windowSearch });
  }
  return holidays.sort((a, b) => a.from.localeCompare(b.from) || a.id - b.id);
}

export async function getHomeHolidayDeals(options: {
  id: number; token: string; publicSiteIds: ReadonlySet<number>; publicNames?: ReadonlyMap<number, string>; now?: Date; fetchImpl?: typeof fetch; from?: string; till?: string; guests?: number; part?: HolidayPart;
  holidays?: HomeHoliday[];
  resolveCatalog?: Parameters<typeof getHomeDealsForDates>[0]["resolveCatalog"];
  sequentialDateQueries?: boolean;
}) {
  const guests = options.guests ?? 2;
  if (![2, 6, 20].includes(guests) || (options.part && !holidayParts.includes(options.part))) throw new Error("invalid_selection");
  if (options.part && options.part !== "all" && (options.from !== undefined || options.till !== undefined)) throw new Error("invalid_stay");
  const holidays = options.holidays ?? await getHomeHolidays(options);
  const holiday = holidays.find((item) => item.id === options.id);
  if (!holiday) throw new Error("invalid_holiday");
  if (options.part && !availableHolidayParts(holiday).includes(options.part)) throw new Error("invalid_selection");
  if (options.from !== undefined || options.till !== undefined) {
    const from = date(options.from);
    const till = date(options.till);
    if (!from || !till || options.from! < holiday.from || options.till! > holiday.till
      || Math.round((till.valueOf() - from.valueOf()) / 86_400_000) !== holiday.nights) throw new Error("invalid_stay");
    return { holiday, ...await getHomeDealsForDates({ ...options, dates: { from: options.from!, till: options.till!, nights: holiday.nights } }) };
  }
  const window = holidayDealWindow(holiday, options.part ?? "all");
  const plan = holidayStayPlan(holiday, options.part ?? "all");
  const load = (query: typeof plan[number]) => getHomeDealsForDates({
    ...options,
    guests,
    dates: query.dates,
    ...(query.window ? { window: query.window } : {}),
  });
  const bySite = new Map<number, HomeDeal>();
  let checkedAt: string | null = null;
  function merge(result: Awaited<ReturnType<typeof load>>) {
    if (!checkedAt && result.checkedAt) checkedAt = result.checkedAt;
    for (const deal of result.deals) {
      const current = bySite.get(deal.siteID);
      if (!current || deal.nights < current.nights || deal.nights === current.nights && (deal.total ?? Infinity) < (current.total ?? Infinity)) bySite.set(deal.siteID, deal);
    }
  }
  if (options.sequentialDateQueries) {
    for (const query of plan) merge(await load(query));
  } else {
    for (const result of await Promise.all(plan.map(load))) merge(result);
  }
  const dates = { from: window.from, till: new Date(Date.parse(`${window.from}T00:00:00Z`) + window.nights * 86_400_000).toISOString().slice(0, 10), nights: window.nights };
  return { holiday, dates, checkedAt, deals: [...bySite.values()],
    stayPlan: { minNights: plan[0]?.dates.nights ?? window.nights, maxNights: plan.at(-1)?.dates.nights ?? window.nights } };
}
