import { HomeLiveSections } from "./home-showcase";
import { readHomeDealsTabs } from "../lib/home-deals-snapshot";
import { readHomeHolidayTabs } from "../lib/home-holiday-snapshot";
import { readHomeSpaOffers } from "../lib/home-spa-snapshot";
import { readHomeEventTabs } from "../lib/home-event-snapshot";
import { readWorldAvailability } from "../lib/world-availability";
import { SpaPackageDeals } from "./spa-package-deals";
import { EventLastMinute } from "./event-last-minute";
import { headers } from "next/headers";

/** One read-only D1 attempt inside a streamed boundary. Native D1 reads are not
 * abortable: after the UI deadline a single outstanding read may finish, but
 * no supplier call or retry loop is started by this server component. */
export async function HomeLiveSectionsSeeded() {
  const requested = (await headers()).get("x-vii-locale") || "he";
  const locale = (["he", "en", "ru", "fr"].includes(requested) ? requested : "he") as "he" | "en" | "ru" | "fr";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const now = new Date();
    const deadline = new Promise<[]>(resolve => { timer = setTimeout(() => resolve([]), 1500); });
    const [nearby, holidays] = await Promise.all([
      Promise.race([readHomeDealsTabs({ guests: 2, locale, now }).catch(() => []), deadline]),
      Promise.race([readHomeHolidayTabs({ guests: 2, locale, now }).catch(() => []), deadline]),
    ]);
    return <HomeLiveSections nearby={nearby} holidays={holidays} />;
  } finally { if (timer !== undefined) clearTimeout(timer); }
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
