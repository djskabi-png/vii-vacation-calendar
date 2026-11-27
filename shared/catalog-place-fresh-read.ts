export type EditableCatalogWorld = "vacations" | "events";

/** The current catalog revision is part of the cache key for these routes. */
export function catalogPlaceWorld(url: URL): EditableCatalogWorld | null {
  if (url.pathname === "/api/catalog" || url.pathname === "/api/vii/place-detail") {
    const world = url.searchParams.get("world");
    return world === "vacations" || world === "events" ? world : null;
  }
  const path = url.pathname.replace(/\.rsc$/, "").replace(/^\/(?:en|ru|fr)(?=\/|$)/, "");
  if (/^\/business\/?$/.test(path)) {
    const id = url.searchParams.get("id") || "";
    return /^vacation-\d+$/.test(id) ? "vacations" : /^event-\d+$/.test(id) ? "events" : null;
  }
  if (/^\/events(?:\/|$)|^\/discover\/place\/event-\d+\/?$/.test(path)) return "events";
  return /^\/(?:search|vacations|last-minute|weekend|holidays|villas|zimmers|suites|luxury-suites|suite-complexes|vacation-apartments|hospitality-complexes)(?:\/|$)/.test(path)
    || /^\/discover\/place\/vacation-\d+\/?$/.test(path) ? "vacations" : null;
}
