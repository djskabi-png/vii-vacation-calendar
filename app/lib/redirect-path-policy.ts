const protectedPrefixes = ["/api", "/admin", "/_next", "/_vinext", "/assets", "/favicon", "/robots", "/sitemap"];
const currentRoutes = ["/", "/search", "/events", "/spas", "/hourly", "/business", "/booking", "/discover", "/providers", "/platform", "/guides", "/legal", "/accessibility", "/join", "/contact", "/favorites", "/account", "/activities", "/attractions", "/corporate", "/destinations", "/gift-card", "/questions", "/trails", "/handoff", "/villas", "/suite-complexes", "/luxury-suites", "/vacation-apartments", "/vacations"];

function prefixMatch(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isProtectedRedirectPath(path: string) {
  return protectedPrefixes.some(prefix => prefixMatch(path, prefix));
}

export function shouldCheckRedirect(path: string) {
  if (!path.startsWith("/") || (/\.[^/]+$/.test(path) && !/\.(html?|php)$/i.test(path))) return false;
  if (/^\/events\/s(?:\/|$)/i.test(path)) return true;
  return !currentRoutes.some(prefix => prefixMatch(path, prefix)) && !isProtectedRedirectPath(path);
}

// Keep the redirect inventory out of the entry and cache-hit paths of the
// most-used canonical pages. Unknown paths still use the full legacy policy.
// Its inventory parity test covers every registered and retired source.
const commonCanonicalRoute = /^\/(?:business|search|spas|events|hourly|vacations(?:\/[^/]+)*|events\/(?:search(?:\/[^/]+)*|place\/event-\d+)|discover\/place\/(?:spa|hourly)-\d+)\/?$/;

export function mayHaveLegacyRedirect(pathname: string) {
  return pathname !== "/" && !/\.rsc$/i.test(pathname) && !isProtectedRedirectPath(pathname) && !commonCanonicalRoute.test(pathname);
}
