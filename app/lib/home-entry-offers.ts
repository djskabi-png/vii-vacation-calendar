import type { SiteLanguage } from "../i18n/locale-routing";
import { eventOfferHref } from "./event-place-href";
import { EVENT_DISCOVERY_MAX_AGE_MS } from "./event-discovery-contract";
import { readHomeDealsTabs } from "./home-deals-snapshot";
import { readHomeEventTabs } from "./home-event-snapshot";
import { readHomeHolidayTabs } from "./home-holiday-snapshot";
import { readHomeSpaOffers } from "./home-spa-snapshot";
import { isFreshHomeOffer } from "./home-offer-freshness";
import { SPA_DISCOVERY_POLICY } from "./spa-discovery-cache-key";
import type { SpaDealAudience } from "./spa-package-deals";
import type { HomeDeal } from "./vii-home-deals";
import type { WorldAvailability } from "./world-availability";

type EntryCard = { id: number; name: string; city: string; image: string; href: string };
export type HomeEntryDeals = {
  kind: "nearby" | "holiday" | "spa" | "events";
  clockKey: string;
  cache: { checkedAt: string };
  expiresAt?: string;
  deals: EntryCard[];
};

function vacationCard(deal: HomeDeal, source: string, period: string): EntryCard {
  const query = new URLSearchParams({
    id: `vacation-${deal.siteID}`, from: deal.from, till: deal.till, guests: String(deal.priceGuests), source, period,
  });
  if (deal.roomID) query.set("roomID", String(deal.roomID));
  return { id: deal.siteID, name: deal.name, city: deal.city, image: deal.image, href: `/business?${query}` };
}

const previewBudgetMs = 1_150;
const seedCache = new Map<SiteLanguage, { until: number; values: HomeEntryDeals[] }>();

function previewImage(image: string) {
  if (/^\/api\/vii\/(?:media|supplier-media)\/[^/?#]+$/.test(image)) return `${image}?stored=1`;
  return image.startsWith("/media/") ? image : "";
}

/** Prime a few real links from the same readers and in the same order as Home.
 * Each small result must carry its own expiry, and none can refresh a supplier. */
export async function readHomeEntryDeals(locale: SiteLanguage, availability: Promise<WorldAvailability>) {
  const now = new Date();
  const options = { guests: 2, locale, now };
  const cached = seedCache.get(locale);
  if (cached && cached.until > +now) return selectAllowedSeed(cached.values, await availability);

  const readers: Array<Promise<HomeEntryDeals | null>> = [
    readHomeDealsTabs(options).then(tabs => {
      const tab = tabs.find(item => item.period === item.display.defaultPeriod);
      if (!tab?.cache) return null;
      return { kind: "nearby", clockKey: tab.clockKey, cache: tab.cache,
        deals: tab.deals.map(deal => vacationCard(deal, "home-deals", tab.period)) };
    }),
    readHomeHolidayTabs(options).then(([tab]) => tab ? {
      kind: "holiday", clockKey: tab.clockKey, cache: tab.cache, expiresAt: tab.expiresAt,
      deals: tab.deals.map(deal => vacationCard(deal, "home-holidays", String(tab.holiday.id))),
    } : null),
    availability.then(worlds => worlds.spa ? readHomeSpaOffers(now) : null).then(result => {
      if (!result) return null;
      const offers = result.offers[result.days[0]];
      const audiences: SpaDealAudience[] = ["single", "couple", "group"];
      const first = audiences.find(audience => offers[audience].length);
      if (!first) return null;
      return { kind: "spa", clockKey: result.clockKey, cache: { checkedAt: result.checkedAt },
        expiresAt: new Date(Date.parse(result.checkedAt) + SPA_DISCOVERY_POLICY.staleMs).toISOString(),
        deals: offers[first].map(offer => ({
          id: offer.siteId, name: offer.title, city: offer.city, image: offer.image, href: offer.href,
        })) };
    }),
    availability.then(worlds => worlds.events ? readHomeEventTabs(now) : []).then(([tab]) => {
      if (!tab) return null;
      const places = new Map(tab.places.map(place => [place.slug, place]));
      return { kind: "events", clockKey: tab.clockKey, cache: { checkedAt: tab.checkedAt },
        expiresAt: new Date(Date.parse(tab.checkedAt) + EVENT_DISCOVERY_MAX_AGE_MS).toISOString(),
        deals: tab.offers.flatMap(offer => {
          const place = places.get(`event-${offer.siteID}`);
          if (!place || !offer.from || !offer.slot) return [];
          const query = new URLSearchParams({ from: offer.from, guests: String(tab.guests), slot: offer.slot });
          if (offer.roomID) query.set("roomID", String(offer.roomID));
          return [{ id: offer.siteID, name: place.name, city: place.location, image: place.image, href: eventOfferHref(place, query) }];
        }) };
    }),
  ];
  const settled: Array<HomeEntryDeals | null | undefined> = readers.map(() => undefined);
  const verified = readers.map((reader, index) => reader.catch(() => null).then(seed => {
    settled[index] = seed?.deals.length
      ? { ...seed, deals: seed.deals.slice(0, 3).map(deal => ({ ...deal, image: previewImage(deal.image) })) }
      : null;
  }));
  const leading = async () => {
    for (const [index, read] of verified.entries()) {
      await read;
      if (settled[index]) return;
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([leading(), new Promise<void>(resolve => { timer = setTimeout(resolve, previewBudgetMs); })]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const values = settled.filter((seed): seed is HomeEntryDeals => Boolean(seed));
  if (values.length) seedCache.set(locale, { until: +now + 15_000, values });
  return selectAllowedSeed(values, await availability);
}

function selectAllowedSeed(values: HomeEntryDeals[], worlds: WorldAvailability) {
  if (!worlds.vacation) return null;
  return values.find(seed => isFreshHomeOffer(seed)
    && (seed.kind !== "spa" || worlds.spa)
    && (seed.kind !== "events" || worlds.events)) ?? null;
}
