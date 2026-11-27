/** These routes show editable vacation/event catalog facts. Keep the scoped
 * read model warm, but never serve a stale complete response after an edit. */
export function catalogPlaceFreshRead(url: URL): boolean {
  if (url.pathname === "/api/vii/place-detail") return true;
  if (url.pathname === "/api/catalog") {
    const world = url.searchParams.get("world");
    return world === "vacations" || world === "events";
  }
  const path = url.pathname.replace(/\.rsc$/, "").replace(/^\/(?:en|ru|fr)(?=\/|$)/, "");
  if (/^\/business\/?$/.test(path)) return /^(?:vacation|event)-\d+$/.test(url.searchParams.get("id") || "");
  return /^\/(?:search|vacations|last-minute|weekend|holidays|events|villas|zimmers|suites|luxury-suites|suite-complexes|vacation-apartments|hospitality-complexes)(?:\/|$)/.test(path)
    || /^\/discover\/place\/(?:vacation|event)-\d+\/?$/.test(path);
}
