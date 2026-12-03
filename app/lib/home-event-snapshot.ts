import { dealClockKey } from "./deal-clock.ts";
import { readCachedDiscovery } from "./discovery-offer-cache.ts";
import { EVENT_DISCOVERY_POLICY, eventDiscoveryKey, eventDiscoveryValidator, eventOffersForSlot, type EventDiscoverySnapshot } from "./event-discovery-offers.ts";
import { eventDealPresets } from "./event-deal-dates.ts";
import type { EventDealPlace } from "./event-deal-labels.ts";
import { publicCatalogSelectedSummaries, publicEventResultSummaries } from "./public-catalog-read.ts";
import { publishedSupplierIds, runtimeCatalogDatabase } from "./published-supplier-ids.ts";
import type { LiveSearchResult } from "./vii-live-search.ts";

export type PreparedEventTab = ReturnType<typeof eventDealPresets>[number] & {
  guests: number;
  clockKey: string;
  checkedAt: string;
  offers: LiveSearchResult[];
  places: EventDealPlace[];
};

export async function readHomeEventTabs(now: Date): Promise<PreparedEventTab[]> {
  const db = await runtimeCatalogDatabase();
  if (!db) return [];
  const guests = 20;
  const presets = eventDealPresets(now);
  const dates = [...new Set(presets.map(preset => preset.date))];
  const [publicIds, snapshots] = await Promise.all([
    publishedSupplierIds("events", db),
    Promise.all(dates.map(date => readCachedDiscovery<EventDiscoverySnapshot>({
      key: eventDiscoveryKey(date, guests), db,
      policy: EVENT_DISCOVERY_POLICY, validate: eventDiscoveryValidator(date, guests),
    }).catch(() => null))),
  ]);
  const byDate = new Map(dates.flatMap((date, index) => {
    const snapshot = snapshots[index];
    if (!snapshot) return [];
    const checked = Date.parse(snapshot.cache.checkedAt);
    if (!Number.isFinite(checked) || checked > now.getTime()
      || now.getTime() - checked >= EVENT_DISCOVERY_POLICY.staleMs - 6 * 60_000) return [];
    const eligible = eventOffersForSlot(snapshot.value.eventSlots.filter(offer => publicIds.has(offer.siteID)));
    return [[date, { checkedAt: snapshot.cache.checkedAt, offers: eligible.slice(0, 12) }] as const];
  }));
  const ids = [...new Set([...byDate.values()].flatMap(snapshot => snapshot.offers.map(offer => offer.siteID)))];
  if (!ids.length) return [];
  const summaries = ids.length > 20 ? await publicEventResultSummaries<EventDealPlace>(ids)
    : await publicCatalogSelectedSummaries<EventDealPlace>("events", ids);
  const bySlug = new Map(summaries.filter(place => place.image).map(place => [place.slug, place]));
  return presets.flatMap(preset => {
    const snapshot = byDate.get(preset.date);
    if (!snapshot) return [];
    const offers = snapshot.offers.filter(offer => bySlug.has(`event-${offer.siteID}`)).slice(0, 6);
    if (!offers.length) return [];
    const places = offers.map(offer => {
      const place = bySlug.get(`event-${offer.siteID}`)!;
      return {
        slug: place.slug, name: place.name, location: place.location, area: place.area, type: place.type, guests: place.guests,
        image: place.image, images: (place.images ?? []).slice(0, 3), sourceUrl: place.sourceUrl,
        sourcePropertySlug: place.sourcePropertySlug, contact: place.contact,
      };
    });
    return [{ ...preset, offers, places, guests, clockKey: dealClockKey(now), checkedAt: snapshot.checkedAt }];
  });
}
