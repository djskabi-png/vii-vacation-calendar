export const SITE_URL = "https://vii.spaplus.co";

export function discoveryPlacePath(item: { id: string; spaDayPassOnly?: boolean; spaMealOnly?: boolean }, date?: string) {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (item.spaDayPassOnly) params.set("spaFor", "day-pass");
  if (item.spaMealOnly) params.set("features", "meal");
  return `/discover/place/${item.id}${params.size ? "?" + params : ""}${item.spaDayPassOnly || item.spaMealOnly ? "#spa-packages" : ""}`;
}

export function absoluteUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const [pathname, query] = normalized.split("?", 2);
  const canonicalPath = pathname === "/" ? pathname : pathname.replace(/\/$/, "");
  return `${SITE_URL}${canonicalPath}${query ? `?${query}` : ""}`;
}
