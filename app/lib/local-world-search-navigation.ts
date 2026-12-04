export function canUpdateWorldSearchLocally(current: URL, target: URL, world: "events" | "hourly") {
  if (current.origin !== target.origin || current.pathname !== target.pathname
    || current.hash || target.hash || current.search === target.search) return false;
  const path = current.pathname.replace(/^\/(?:en|fr|ru)(?=\/)/, "").replace(/\/$/, "");
  const limit = world === "events" ? ["from", "to", "guests", "slot"] : ["maxPrice"];
  return (world === "events" ? path === "/events/search" || path.startsWith("/events/search/") || path === "/events/near-me"
    : path === "/hourly" || path.startsWith("/hourly/search/") || path === "/hourly/near-me")
    && limit.some(key => current.searchParams.get(key) !== target.searchParams.get(key))
    && untouchedQuery(current, limit) === untouchedQuery(target, limit);
}

function untouchedQuery(url: URL, filterKeys: string[]) {
  const params = new URLSearchParams(url.search);
  for (const key of filterKeys) params.delete(key);
  params.sort();
  return params.toString();
}
