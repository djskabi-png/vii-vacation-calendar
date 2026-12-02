export const SITE_URL = "https://vii.spaplus.co";

export function discoveryPlacePath(item: { id: string; spaDayPassOnly?: boolean; spaMealOnly?: boolean; spaRequestedDate?: string; spaSelectedAudience?: string; spaSelectedServices?: readonly string[] }, date = item.spaRequestedDate) {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (item.spaDayPassOnly) params.set("spaFor", "day-pass");
  if (item.spaSelectedAudience) params.set("spaAudience", item.spaSelectedAudience);
  const packageFilters = [...(item.spaMealOnly ? ["meal"] : []), ...(item.spaSelectedServices || [])];
  if (packageFilters.length) params.set("features", packageFilters.join(","));
  return `/discover/place/${item.id}${params.size ? "?" + params : ""}${item.spaDayPassOnly || packageFilters.length || item.spaSelectedAudience ? "#spa-packages" : ""}`;
}

export function absoluteUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const [pathname, query] = normalized.split("?", 2);
  const canonicalPath = pathname === "/" ? pathname : pathname.replace(/\/$/, "");
  return `${SITE_URL}${canonicalPath}${query ? `?${query}` : ""}`;
}
