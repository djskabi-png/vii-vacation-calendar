import type { D1Database } from "../../types/cloudflare-runtime";
import { cachedDiscovery, readCachedDiscovery } from "./discovery-offer-cache.ts";
import { runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import { getHomeHolidays, type HomeHoliday } from "./vii-home-holidays.ts";
import { firstDealDate } from "./deal-clock.ts";

export async function getDiscoveryHolidays(token: string | (() => Promise<string>), now = new Date(), scheduledDatabase?: D1Database) {
  const first = firstDealDate(now);
  const result = await cachedDiscovery({ key: ["holiday-calendar", first], db: scheduledDatabase ?? await runtimeCatalogDatabase(),
    load: async () => getHomeHolidays({ token: typeof token === "string" ? token : await token(), now }), validate: Array.isArray,
    ...(scheduledDatabase ? { waitForRefresh: true, requireDurable: true } : {}),
  });
  return result.value.filter(holiday => holiday.till >= first);
}

export async function readDiscoveryHolidays(db: D1Database | null, now = new Date()) {
  const first = firstDealDate(now);
  if (!db) throw new Error("holiday_calendar_unavailable");
  const result = await readCachedDiscovery<HomeHoliday[]>({ key: ["holiday-calendar", first], db, validate: Array.isArray });
  return result.value.filter(holiday => holiday.till >= first);
}
