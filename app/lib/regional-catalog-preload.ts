const regionalVacationSlugs = new Set(["north", "kinneret", "western-galilee", "haifa-carmel", "center", "tel-aviv", "tel-aviv-area", "jerusalem", "dead-sea", "south-negev", "eilat"]);

/** Starts the same request-local vacation catalog read used by regional pages.
 * It is deliberately fire-and-forget: layout availability and disabled-world
 * redirects remain authoritative and are never delayed or bypassed by this hint. */
export function regionalVacationPreloadPath(pathname: string, isAdmin: boolean): string | null {
  if (isAdmin) return null;
  const match = /^\/vacations\/([^/?#]+)$/.exec(pathname);
  return match && regionalVacationSlugs.has(match[1]) ? match[0] : null;
}

export function initialResultsCatalogBootstrap(pathname: string): string {
  const path = pathname.replace(/\/$/, "");
  const url = path === "/spas" ? "/api/catalog?world=spa&view=cards"
    : path === "/search" || regionalVacationPreloadPath(path, false) ? "/api/catalog?world=vacations&view=search" : null;
  if (!url) return "";

  // Begin the same public GET that the hydrated results will consume. Native
  // fetch preloads are not reliably reused by WebKit for this request.
  return `(function(url){
    var controller=new AbortController();
    var entry={url:url,promise:null};
    setTimeout(function(){
      controller.abort();
      if(window.__viiEarlyResultsCatalog===entry)delete window.__viiEarlyResultsCatalog;
    },10000);
    entry.promise=fetch(url,{signal:controller.signal}).then(function(response){
      return response.ok?response.json():undefined;
    }).catch(function(){return undefined});
    window.__viiEarlyResultsCatalog=entry;
  })(${JSON.stringify(url)});`;
}

export function preloadRegionalVacationCatalog(pathname: string, isAdmin: boolean, freshClientNavigation = false): void {
  // Only a sanitized fresh-client hint skips the read. Ordinary Flight and
  // HTML retain their complete server seed and failure behavior.
  if (freshClientNavigation) return;
  if (!regionalVacationPreloadPath(pathname, isAdmin)) return;
  // Keep the catalog reader out of the root layout's eager dependency graph.
  // It owns the request-local read key, so the child consumes the same promise.
  void import("./cached-public-vacation-search.ts").then(({ publicRegionalVacationSearch }) => publicRegionalVacationSearch()).catch(() => undefined);
}
