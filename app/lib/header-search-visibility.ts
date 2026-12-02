const accommodationSearchRoots = [
  "/hospitality-complexes",
  "/indian-tents",
  "/luxury-suites",
  "/stone-zimmers",
  "/suite-complexes",
  "/vacation-apartments",
  "/vacation-caves",
  "/villas",
  "/wood-cabins",
  "/zimmers",
] as const;

function isRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}
function isSpaSearchLanding(pathname: string) {
  if (pathname === "/spas" || pathname === "/spas/near-me" || isRoute(pathname, "/spas/search")) return true;
  if (!pathname.startsWith("/spas/")) return false;
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 2) return false;
  return !["today", "tomorrow", "day"].includes(segments[1]);
}

/**
 * Header search is a fallback entry point. Pages that already own a full
 * search surface must omit it during the first render, not hide it after
 * hydration. Keep this route inventory aligned with SearchBox and
 * SpecialWorldSearch consumers.
 */
export function hasInPageSearchSurface(rawPathname: string) {
  const pathname = rawPathname !== "/" ? rawPathname.replace(/\/+$/, "") : rawPathname;

  if (pathname === "/" || isRoute(pathname, "/search")) return true;
  if (isRoute(pathname, "/vacations")) return true;
  if (accommodationSearchRoots.some((route) => isRoute(pathname, route))) return true;

  if (pathname === "/events" || pathname === "/events/near-me" || isRoute(pathname, "/events/search")) return true;
  if (isSpaSearchLanding(pathname)) return true;
  if (pathname === "/hourly" || pathname === "/hourly/near-me" || isRoute(pathname, "/hourly/search")) return true;

  if (isRoute(pathname, "/providers")) return true;
  if (pathname === "/guides") return true;
  if (pathname === "/attractions" || pathname === "/attractions/near-me" || isRoute(pathname, "/attractions/explore")) return true;
  if (pathname === "/trails" || pathname === "/trails/near-me" || isRoute(pathname, "/trails/explore")) return true;

  return false;
}

const worldResultKeys = ["location", "maxPrice", "guests", "date", "from", "features", "spaFor"];

export const OPEN_RESULT_SEARCH = "vii:open-result-search";
export const QUICK_CHOICES_DOCUMENT_SEED = "vii-quick-choices-seed";

export function hasQuickChoicesDocumentSeed(rawPathname: string) {
  const pathname = rawPathname.replace(/^\/(?:en|ru|fr)(?=\/|$)/, "") || "/";
  return pathname === "/" || pathname === "/business" || pathname === "/business/"
    || ["/search", "/vacations", "/events", "/spas", "/hourly", ...accommodationSearchRoots].some(route => isRoute(pathname, route))
    || /^\/(?:discover\/place\/(?:spa|hourly)-\d+|events\/place\/[^/]+)\/?$/.test(pathname);
}

export function usesHeaderSearchForResults(pathname: string, searchParams: Pick<URLSearchParams, "has">) {
  if (isRoute(pathname, "/search") || isRoute(pathname, "/vacations")) return true;
  if (accommodationSearchRoots.some((route) => isRoute(pathname, route))) return true;
  if (/^\/(?:events|spas|hourly)\/.+/.test(pathname)) return true;
  return /^\/(?:events|spas|hourly)\/?$/.test(pathname) && worldResultKeys.some(key => searchParams.has(key));
}

export function showsHeaderSearch(rawPathname: string, searchParams: Pick<URLSearchParams, "has">) {
  const pathname = rawPathname.replace(/\/+$/, "") || "/";
  // The events landing always presents its discovery search in the hero.
  if (pathname === "/events") return false;
  return !hasInPageSearchSurface(pathname) || usesHeaderSearchForResults(pathname, searchParams);
}
