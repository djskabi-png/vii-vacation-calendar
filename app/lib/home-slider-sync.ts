import type { D1Database } from "../../types/cloudflare-runtime";
import { cachedDiscovery, discoveryCacheIdentity, readCachedDiscovery, readDiscoveryObservations, retainHomeDiscoverySnapshots } from "./discovery-offer-cache.ts";
import { getDiscoveryHolidays, readDiscoveryHolidays } from "./discovery-holidays.ts";
import { firstDealDate } from "./deal-clock.ts";
import { discoveryVacationCatalog, type DiscoveryVacationPlace } from "./discovery-vacation-catalog.ts";
import { eventDealDate, eventDealPresets } from "./event-deal-dates.ts";
import { eventDiscoveryKey, eventDiscoveryValidator, EVENT_DISCOVERY_POLICY, loadEventDiscovery } from "./event-discovery-offers.ts";
import { holidayDiscoveryFreshness } from "./holiday-discovery-freshness.ts";
import { applyHolidayDisplaySettings, readHomeDisplaySettings } from "./home-display-settings.ts";
import { homeDealDates, type HomeDealPeriod } from "./home-deal-dates.ts";
import { publicCatalogSummaries } from "./public-catalog-read.ts";
import { publicDiscoveryCatalogIndex } from "./discovery-public-index.ts";
import { publishedSupplierIds } from "./published-supplier-ids.ts";
import { readSpaAvailability, type SpaAvailabilityRow } from "./spa-availability.ts";
import { spaDealDays } from "./spa-deal-window.ts";
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from "./spa-discovery-cache-key.ts";
import { getHomeHolidayDeals, type HomeHoliday } from "./vii-home-holidays.ts";
import { supplierToken } from "./vii-supplier-token.ts";
import { holidayDiscoveryKey } from "./warm-holiday-discovery-cache.ts";
import { refreshVacationDiscoveryPeriod, vacationPeriodRefreshPolicy, validVacationDiscoverySnapshot } from "./warm-vacation-discovery-cache.ts";
import { readWorldAvailability, type WorldAvailability } from "./world-availability.ts";
import { readHomeDealsTabs } from "./home-deals-snapshot.ts";
import { readHomeHolidayTabs } from "./home-holiday-snapshot.ts";
import { readHomeSpaOffers } from "./home-spa-snapshot.ts";
import { readHomeEventTabs } from "./home-event-snapshot.ts";

const minute = 60_000;
const retryDelay = 2 * minute;
const settingTable = "vii_home_slider_sync_settings";
const lockKey = "$scheduler";
const groupLabels = { near: "נופש קרוב", holiday: "חגים", event: "אירועים", spa: "ספא" } as const;
type Group = keyof typeof groupLabels;
type Policy = { freshMs: number; staleMs: number };
type Target = {
  id: string; group: Group; label: string; from: string; till: string; policy: Policy;
  key: readonly unknown[]; enabled: boolean; period?: HomeDealPeriod; holiday?: HomeHoliday;
  requestedFrom?: string; requestedTill?: string;
};
type Setting = { id: string; interval_minutes: number | null; requested_at: number; locked_until: number };
type Observation = NonNullable<ReturnType<Awaited<ReturnType<typeof readDiscoveryObservations>>["get"]>>;
type ScheduledTarget = Target & { identity: string; interval: number; options: number[]; requested: number; observation?: Observation };
type Batch = { current: ScheduledTarget[]; groups: Map<string, ScheduledTarget[]>; calendarMissing: boolean };

function optionsFor(policy: Policy) {
  return [5, 10, 15, 20, 30, 45, 60, 90, 120, 180].filter(minutes => minutes * minute <= policy.staleMs - 5 * minute);
}

async function ensureSettings(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ${settingTable} (
    id TEXT PRIMARY KEY NOT NULL, interval_minutes INTEGER, requested_at INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0, lock_token TEXT,
    latest_tick INTEGER NOT NULL DEFAULT 0, latest_completed INTEGER NOT NULL DEFAULT 0
  )`).run();
}

export async function homeSliderTargets(db: D1Database, now: Date, worlds: WorldAvailability, scheduled = false) {
  const [display, holidays] = await Promise.all([
    readHomeDisplaySettings(db, "he"),
    (scheduled && worlds.vacation ? getDiscoveryHolidays(supplierToken, now, db) : readDiscoveryHolidays(db, now)).catch(() => null),
  ]);
  const targets: Target[] = display.periods.map(({ id, label }) => {
    const dates = homeDealDates(id, now);
    return { id: `near:${id}`, group: "near", period: id, label, from: dates.from, till: dates.till,
      key: ["vacation-near", dates.from, dates.till, 2], policy: vacationPeriodRefreshPolicy(id), enabled: worlds.vacation };
  });
  const supplierById = new Map(holidays?.map(holiday => [holiday.id, holiday]));
  for (const visible of applyHolidayDisplaySettings(holidays ?? [], display)) {
    const source = supplierById.get(visible.id)!;
    const requestedFrom = visible.exactStay ? visible.from : undefined;
    const requestedTill = visible.exactStay ? visible.till : undefined;
    targets.push({ id: `holiday:${visible.id}`, group: "holiday", label: visible.name, from: visible.from, till: visible.till,
      holiday: source, requestedFrom, requestedTill, enabled: worlds.vacation,
      key: holidayDiscoveryKey({ id: source.id, from: source.from, till: source.till, guests: 2, part: "all", requestedFrom, requestedTill }),
      policy: holidayDiscoveryFreshness(visible.from, now) });
  }
  const eventLabels = { lastminute: "ברגע האחרון", thursday: "פנוי לחמישי", friday: "פנוי לשישי" };
  for (const preset of eventDealPresets(now)) {
    targets.push({ id: `event:${preset.id}`, group: "event", label: eventLabels[preset.id as keyof typeof eventLabels],
      from: preset.date, till: preset.date, policy: EVENT_DISCOVERY_POLICY, enabled: worlds.events, key: eventDiscoveryKey(preset.date, 20) });
  }
  const weekdays = new Intl.DateTimeFormat("he-IL", { weekday: "long", timeZone: "UTC" });
  const today = eventDealDate(0, now);
  for (const date of spaDealDays(now)) {
    const offset = (Date.parse(date) - Date.parse(today)) / 86_400_000;
    targets.push({ id: `spa:${offset}`, group: "spa", label: offset === 0 ? "היום" : offset === 1 ? "מחר" : weekdays.format(new Date(date)),
      from: date, till: date, policy: SPA_DISCOVERY_POLICY, enabled: worlds.spa, key: spaDiscoveryAvailabilityCacheKey });
  }
  return { targets, holidays: holidays ?? [], calendarMissing: worlds.vacation && holidays === null };
}

async function prepare(db: D1Database, targets: readonly Target[], calendarMissing: boolean): Promise<Batch> {
  await ensureSettings(db);
  const identities = await Promise.all(targets.map(target => discoveryCacheIdentity(target.key)));
  const [settings, observations] = await Promise.all([
    db.prepare(`SELECT id, interval_minutes, requested_at, locked_until FROM ${settingTable} WHERE id <> ?`).bind(lockKey).all<Setting>(),
    readDiscoveryObservations(db, identities),
  ]);
  const byId = new Map(settings.results.map(row => [row.id, row]));
  const groups = new Map<string, ScheduledTarget[]>();
  const current = targets.map((target, index): ScheduledTarget => {
    const identity = identities[index];
    const setting = byId.get(target.id);
    const options = optionsFor(target.policy);
    const interval = setting?.interval_minutes && options.includes(setting.interval_minutes) ? setting.interval_minutes : target.policy.freshMs / minute;
    const item = { ...target, identity, options, interval, requested: setting?.requested_at || 0, observation: observations.get(identity) };
    const siblings = groups.get(identity) ?? [];
    siblings.push(item);
    groups.set(identity, siblings);
    return item;
  });
  return { current, groups, calendarMissing };
}

export function homeSliderSyncTiming(rows: readonly ScheduledTarget[], now: number) {
  const effectiveMinutes = Math.min(...rows.map(row => row.interval));
  const observation = rows[0].observation;
  const requested = rows.some(row => row.requested > (observation?.checked_at ?? 0));
  const recentSuccess = observation?.checked_at && observation.stale_until > now;
  const periodic = recentSuccess && observation ? observation.checked_at + effectiveMinutes * minute : 0;
  const next = Math.max(requested ? now : periodic, observation?.retry_after || 0, observation?.lease_until || 0);
  return { effectiveMinutes, requested, next };
}

async function refreshTarget(db: D1Database, target: Target, now: Date, holidays: HomeHoliday[], policy: Policy, spaToken?: string) {
  if (target.period) return refreshVacationDiscoveryPeriod(db, target.period, 2, now, policy);
  const common = { db, key: target.key, policy, requireDurable: true, waitForRefresh: true, keepHomeSnapshot: true };
  if (target.holiday) {
    const holiday = target.holiday;
    return cachedDiscovery({ ...common, validate: validDeals,
      load: async () => {
        const [token, index, summaries] = await Promise.all([supplierToken(), publicDiscoveryCatalogIndex("vacations", db), publicCatalogSummaries<DiscoveryVacationPlace>("vacations")]);
        return getHomeHolidayDeals({ id: holiday.id, token, holidays, now, publicSiteIds: index.publishedIds,
          publicNames: new Map(index.places.map(place => [place.supplierId, place.name])), resolveCatalog: discoveryVacationCatalog(summaries, db),
          from: target.requestedFrom, till: target.requestedTill, guests: 2, part: "all", sequentialDateQueries: true });
      } });
  }
  if (target.group === "spa") return cachedDiscovery({ ...common, validate: Array.isArray, load: () => readSpaAvailability(spaToken) });
  return cachedDiscovery({ ...common, validate: eventDiscoveryValidator(target.from, 20),
    load: async () => {
      const [token, publishedIds] = await Promise.all([supplierToken(), publishedSupplierIds("events", db)]);
      return loadEventDiscovery({ date: target.from, guests: 20, token, publishedIds });
    } });
}

function validDeals(value: unknown): value is { deals: { siteID: number }[] } {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { deals?: unknown }).deals));
}

async function readCount(db: D1Database, target: ScheduledTarget, samples: Map<string, Promise<unknown>>, now: number) {
  if (!samples.has(target.identity)) {
    const validate = target.group === "event" ? eventDiscoveryValidator(target.from, 20)
      : target.group === "spa" ? Array.isArray : target.group === "near"
        ? (value: unknown) => validVacationDiscoverySnapshot(value, {
          from: target.from, till: target.till, nights: (Date.parse(target.till) - Date.parse(target.from)) / 86_400_000,
        }) : validDeals;
    samples.set(target.identity, readCachedDiscovery({ db, key: target.key, policy: target.policy, validate, now: () => now }).then(row => row.value).catch(() => null));
  }
  const value = await samples.get(target.identity);
  if (target.group === "spa") {
    if (!Array.isArray(value)) return null;
    const rows = (value as SpaAvailabilityRow[]).filter(row => row && row.date === target.from);
    return rows.length ? new Set(rows.filter(row => row.available > 0).map(row => row.siteID)).size : null;
  }
  if (target.group === "event") {
    return eventDiscoveryValidator(target.from, 20)(value) ? new Set(value.eventSlots.map(row => row.siteID)).size : null;
  }
  return validDeals(value) ? new Set(value.deals.map(deal => deal.siteID)).size : null;
}

export async function readHomeSliderSync(db: D1Database, now = new Date(), worlds = readWorldAvailability()) {
  const enabled = await worlds;
  const { targets, calendarMissing } = await homeSliderTargets(db, now, enabled);
  const batch = await prepare(db, targets, calendarMissing);
  const [near, holidays, spa, events, scheduler] = await Promise.all([
    enabled.vacation ? readHomeDealsTabs({ guests: 2, locale: "he", now }).catch(() => null) : null,
    enabled.vacation ? readHomeHolidayTabs({ guests: 2, locale: "he", now }).catch(() => null) : null,
    enabled.spa ? readHomeSpaOffers(now).catch(() => undefined) : null,
    enabled.events ? readHomeEventTabs(now).catch(() => null) : null,
    db.prepare(`SELECT latest_tick, latest_completed FROM ${settingTable} WHERE id = ?`).bind(lockKey).first<{ latest_tick: number; latest_completed: number }>(),
  ]);
  const samples = new Map<string, Promise<unknown>>();
  const stamp = now.getTime();
  const rows = await Promise.all(batch.current.map(async target => {
    const timing = homeSliderSyncTiming(batch.groups.get(target.identity)!, stamp);
    const observation = target.observation;
    const supplierCount = await readCount(db, target, samples, stamp);
    const visible = target.group === "near" ? near?.some(tab => tab.period === target.period)
      : target.group === "holiday" ? holidays?.some(tab => tab.holiday.id === target.holiday?.id)
      : target.group === "event" ? events?.some(tab => `event:${tab.id}` === target.id)
      : spa === undefined ? undefined : Boolean(spa?.days.includes(target.from));
    const failure = observation?.retry_after && observation.retry_after > observation.checked_at ? observation.retry_after - retryDelay : null;
    const state = !target.enabled ? "disabled" : failure ? "failed" : supplierCount === null ? "missing" : supplierCount === 0 ? "empty"
      : visible === false ? "filtered" : "available";
    return { id: target.id, group: groupLabels[target.group], label: target.label, from: target.from, till: target.till, count: supplierCount, state,
      visible: target.enabled ? visible ?? null : false,
      enabled: target.enabled, options: target.options, interval: target.interval, defaultInterval: target.policy.freshMs / minute,
      effectiveInterval: timing.effectiveMinutes, pending: target.requested > (observation?.checked_at || 0), failedAt: failure,
      checkedAt: observation?.checked_at || null, nextAt: target.enabled ? Math.max(stamp, timing.next) : null };
  }));
  return { rows, calendarMissing, calendarFrom: firstDealDate(now), checkedAt: stamp,
    latestScheduledAt: scheduler?.latest_tick || null, latestCompletedAt: scheduler?.latest_completed || null };
}

export async function setHomeSliderSync(db: D1Database, id: string, interval: number | null, refresh: boolean, now = new Date()) {
  const { targets } = await homeSliderTargets(db, now, await readWorldAvailability());
  const target = targets.find(item => item.id === id);
  if (!target || refresh && !target.enabled) return false;
  if (!refresh && interval !== null && !optionsFor(target.policy).includes(interval)) return false;
  await ensureSettings(db);
  if (refresh) {
    const identity = await discoveryCacheIdentity(target.key);
    const observation = (await readDiscoveryObservations(db, [identity])).get(identity);
    await db.prepare(`INSERT INTO ${settingTable} (id, requested_at) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET requested_at = excluded.requested_at
      WHERE requested_at <= ?`).bind(id, now.getTime(), observation?.checked_at || 0).run();
  } else {
    await db.prepare(`INSERT INTO ${settingTable} (id, interval_minutes) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET interval_minutes = excluded.interval_minutes`).bind(id, interval).run();
  }
  return true;
}

export async function runHomeSliderSync(db: D1Database, now = new Date(), input: { only?: string; spaToken?: string; worlds?: WorldAvailability } = {}) {
  await ensureSettings(db);
  const token = crypto.randomUUID();
  const acquiredAt = Date.now();
  if (!input.only) {
    const lock = await db.prepare(`INSERT INTO ${settingTable} (id, locked_until, lock_token, latest_tick) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET locked_until = excluded.locked_until, lock_token = excluded.lock_token, latest_tick = excluded.latest_tick
      WHERE locked_until < ?`).bind(lockKey, acquiredAt + 115_000, token, now.getTime(), acquiredAt).run();
    if (!lock.meta.changes) return { refreshed: 0, failed: 0, skipped: true };
  }
  let completed = false;
  try {
    const { targets, holidays, calendarMissing } = await homeSliderTargets(db, now, input.worlds ?? await readWorldAvailability(), !input.only);
    const batch = await prepare(db, targets.filter(target => target.enabled), calendarMissing);
    if (!input.only) {
      await retainHomeDiscoverySnapshots(db, [...batch.groups.keys()], Date.now()).catch(() => {
        console.warn("VII home discovery retention update failed");
      });
    }
    const jobs = [...batch.groups.values()].flatMap(rows => {
      if (input.only && !rows.some(row => row.id === input.only)) return [];
      const timing = homeSliderSyncTiming(rows, Date.now());
      return timing.next <= Date.now() ? [{ rows, timing }] : [];
    }).sort((left, right) => Number(right.timing.requested) - Number(left.timing.requested) || left.timing.next - right.timing.next);
    let refreshed = 0;
    let failed = 0;
    let cursor = 0;
    async function drain() {
      while (cursor < jobs.length && Date.now() - acquiredAt < 70_000) {
        const { rows, timing } = jobs[cursor++];
        const target = rows[0];
        try {
          const result = await refreshTarget(db, target, now, holidays, {
            freshMs: timing.requested ? 1 : timing.effectiveMinutes * minute,
            staleMs: target.policy.staleMs,
          }, input.spaToken);
          if (result.cache.status === "refreshed") refreshed++;
          if (result.cache.status === "stale") {
            const update = (await readDiscoveryObservations(db, [rows[0].identity])).get(rows[0].identity);
            if (update && update.retry_after > update.checked_at) failed++;
          }
          if (result.cache.status !== "stale" && rows.some(row => row.requested)) {
            const checkedAt = Date.parse(result.cache.checkedAt);
            await Promise.all(rows.filter(row => row.requested && row.requested <= checkedAt).map(row =>
              db.prepare(`UPDATE ${settingTable} SET requested_at = 0 WHERE id = ? AND requested_at = ?`).bind(row.id, row.requested).run()));
          }
        } catch { failed++; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, jobs.length) }, drain));
    completed = true;
    return { refreshed, failed, skipped: false };
  } finally {
    if (!input.only) await db.prepare(`UPDATE ${settingTable} SET locked_until = 0, lock_token = NULL, latest_completed = COALESCE(?, latest_completed)
      WHERE id = ? AND lock_token = ?`).bind(completed ? Date.now() : null, lockKey, token).run();
  }
}
