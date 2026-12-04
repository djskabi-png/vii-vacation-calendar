import { HomeLiveSections } from "./home-showcase";
import { readHomeDealsTabs } from "../lib/home-deals-snapshot";
import { readHomeHolidayTabs } from "../lib/home-holiday-snapshot";
import { readHomeSpaOffers } from "../lib/home-spa-snapshot";
import { readHomeEventTabs } from "../lib/home-event-snapshot";
import { readWorldAvailability } from "../lib/world-availability";
import { SpaPackageDeals } from "./spa-package-deals";
import { EventLastMinute } from "./event-last-minute";
import type { SiteLanguage } from "../i18n/locale-routing";

// The search shell stays interactive while these readers produce the lower
// page. Home reveals the sections together so a later rail cannot shift them.
export async function HomeNearbyDealsSeeded({ locale }: { locale: SiteLanguage }) {
  const nearby = await readHomeDealsTabs({ guests: 2, locale }).catch(() => []);
  return nearby.length ? <HomeLiveSections nearby={nearby} holidays={[]} /> : null;
}

export async function HomeHolidayDealsSeeded({ locale }: { locale: SiteLanguage }) {
  const holidays = await readHomeHolidayTabs({ guests: 2, locale }).catch(() => []);
  return holidays.length ? <HomeLiveSections nearby={[]} holidays={holidays} /> : null;
}

export async function HomeSpaDealsSeeded() {
  const availability = await readWorldAvailability();
  if (!availability.spa) return null;
  const prepared = await readHomeSpaOffers(new Date()).catch(() => null);
  return prepared ? <SpaPackageDeals deferUntilNearViewport prepared={prepared} /> : null;
}

export async function HomeEventDealsSeeded() {
  const availability = await readWorldAvailability();
  if (!availability.events) return null;
  const now = new Date();
  const tabs = await readHomeEventTabs(now).catch(() => []);
  return tabs.length ? <EventLastMinute places={[]} sectionId="home-event-deals" deferUntilNearViewport
    prepared={{ tabs, renderedAt: now.toISOString() }} /> : null;
}
