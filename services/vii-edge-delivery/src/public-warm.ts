export const publicWarmRoutes = Object.freeze(["/", "/events", "/spas", "/hourly", "/search", "/providers", "/trails", "/attractions"]);
export const browserRscHashes:Readonly<Record<string,string>>={"/":"KsQaSH2L7Z4e6Q5N","/events":"zkS6omdGqgfCMlsE","/spas":"SUw32WOW_LzIbw0P","/hourly":"5gqXZVlY2FBD7V01","/search":"hEdSYtBncL1HUmIT","/providers":"fVB6U_iOKdUZnnY3","/trails":"inFMqFrRJT8v6E5h","/attractions":"okZjvgKglkbPfXLp","/business":"iH5GzKL3Zr4VGpJv"};
// Hashes are the Vinext createRscRequestUrl SHA-256/96-bit digest of the
// exact navigation headers: 0,0,0,0,<interception-context>,0,0.
const publicWarmRscPairs=[
  ...publicWarmRoutes.filter(path=>path!=='/').map(path=>({target:path,context:'/'})),
  ...publicWarmRoutes.filter(path=>path!=='/').map(context=>({target:'/',context})),
  {target:'/',context:'/business'},
];
// Existing period pages are small public shells. Warm their HTML and the
// exact home-to-period Flight variant without inventing reverse-context hashes.
const periodWarmPaths = ['/last-minute', '/weekend/thursday-to-saturday', '/weekend/friday-to-sunday', '/weekend/thursday-night', '/weekend/friday-night'];
export const regionalWarmPaths = Object.freeze(['north','kinneret','western-galilee','haifa-carmel','center','tel-aviv','tel-aviv-area','jerusalem','dead-sea','south-negev','eilat'].map(region=>`/vacations/${region}`));
export const publicWarmRequests: ReadonlyArray<{path:string;headers:Record<string,string>}> = Object.freeze([
  ...publicWarmRoutes.map(path=>({path,headers:{Accept:'text/html'} as Record<string,string>})),
  ...publicWarmRscPairs.map(({target,context})=>({path:`${target==='/'?'/.rsc':`${target}.rsc`}?_rsc=${browserRscHashes[context]}`,headers:{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':context} as Record<string,string>})),
  ...periodWarmPaths.map(path=>({path,headers:{Accept:'text/html'} as Record<string,string>})),
  ...periodWarmPaths.map(path=>({path:`${path}.rsc?_rsc=${browserRscHashes['/']}`,headers:{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/'} as Record<string,string>})),
  ...regionalWarmPaths.flatMap(path=>[
    {path,headers:{Accept:'text/html'} as Record<string,string>},
    {path:`${path}?guests=2`,headers:{Accept:'text/html'} as Record<string,string>},
    {path:`${path}.rsc?_rsc=${browserRscHashes['/']}`,headers:{Accept:'text/x-component',RSC:'1','X-Vinext-Interception-Context':'/'} as Record<string,string>},
  ]),
]);
type Context = { waitUntil(promise: Promise<unknown>): unknown };
type WarmTarget = string | { path: string; headers: Record<string, string> };

/** Keep a small set of canonical public routes warm between releases. The steady-state
 * pass is sequential and stops at the miss limit or first failure. The rotating start
 * prevents one route from always being last. */
export async function warmCoreDocuments(read: (request: Request, ctx: Context) => Promise<Response>, ctx: Context, cycleStart = 0, routes: readonly WarmTarget[] = publicWarmRoutes, missLimit = 2) {
  const started = Date.now();
  const report = { policy: 'core-html-v1', attempted: 0, completed: 0, hits: 0, misses: 0, failed: 0, skipped: 0, failedPath: '', elapsedMs: 0 };
  const offset = Math.floor(cycleStart / 120_000) % routes.length;
  const targets = [...routes.slice(offset), ...routes.slice(0, offset)];
  for (const target of targets) {
    if (Date.now() - started >= 30_000 || report.misses >= missLimit || report.failed) break;
    const { path, headers } = typeof target === "string" ? { path: target, headers: { Accept: "text/html" } } : target;
    report.attempted++;
    const controller = new AbortController();
    const tasks = new Set<Promise<unknown>>();
    const ownedContext = { waitUntil(promise: Promise<unknown>) {
      tasks.add(promise); ctx.waitUntil(promise);
      void promise.finally(() => tasks.delete(promise)).catch(() => undefined);
    } };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const work = (async () => {
        const response = await read(new Request(`https://vii.spaplus.co${path}`, {
          method: 'GET', headers: { ...headers, 'Accept-Language': 'he-IL,he;q=0.9,en;q=0.8' }, signal: controller.signal,
        }), ownedContext);
        await response.arrayBuffer();
        while (tasks.size) await Promise.allSettled([...tasks]);
        if (!response.ok || response.headers.has('X-VII-Edge-Cache-Skip')) throw new Error('core_warm_not_admitted');
        const delivery = response.headers.get('X-VII-Edge-Delivery');
        if (delivery !== 'HIT' && delivery !== 'MISS') throw new Error('core_warm_delivery_unknown');
        report[delivery === 'HIT' ? 'hits' : 'misses']++;
      })();
      const deadline = new Promise((_, reject) => { timer = setTimeout(() => {
        controller.abort(new DOMException('Core warming deadline', 'TimeoutError')); reject(new Error('core_warm_timeout'));
      }, 10_000); });
      await Promise.race([work, deadline]);
      report.completed++;
    } catch {
      report.failed++;
      report.failedPath = path;
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
    }
  }
  report.skipped = targets.length - report.attempted;
  report.elapsedMs = Date.now() - started;
  return report;
}

/** Fixed anonymous HTML and ordinary navigation reads only. The caller supplies the SAME cache
 * admission path as a visitor; this cannot warm APIs or transactional reads. */
export async function warmPublicDocuments(read: (request: Request, ctx: Context) => Promise<Response>, ctx: Context, cycleStart = 0) {
  const started = Date.now();
  const report = { policy: 'regional-v2', attempted: 0, completed: 0, failed: 0, skipped: 0, failedPaths: [] as string[], elapsedMs: 0 };
  // Alternate the leading half every two-minute schedule. A slow origin can
  // exhaust the bounded budget, but cannot permanently starve the same tail.
  const offset = Math.floor(cycleStart / 120_000) % 2 ? Math.ceil(publicWarmRequests.length / 2) : 0;
  const targets = [...publicWarmRequests.slice(offset), ...publicWarmRequests.slice(0, offset)];
  let next = 0;
  const lane = async () => { while (next < targets.length) {
    const remaining = 90_000 - (Date.now() - started);
    if (remaining <= 0) break;
    const target = targets[next++];
    const controller = new AbortController();
    const tasks = new Set<Promise<unknown>>();
    const ownedContext = { waitUntil(promise: Promise<unknown>) {
      tasks.add(promise); ctx.waitUntil(promise);
      void promise.finally(() => tasks.delete(promise)).catch(() => undefined);
    } };
    let timer: ReturnType<typeof setTimeout> | undefined;
    report.attempted++;
    const work = (async () => {
      const response = await read(new Request(`https://vii.spaplus.co${target.path}`, {
        method: "GET", headers: target.headers, signal: controller.signal,
      }), ownedContext);
      const reader = response.body?.getReader();
      let bytes = 0;
      try {
        if (reader) while (true) {
          const part = await reader.read(); if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 2 * 1024 * 1024) throw new Error("warm_document_oversize");
        }
      } finally { reader?.releaseLock(); }
      while (tasks.size) await Promise.allSettled([...tasks]);
      // A 200 can still be rejected for a mismatched build, private response or
      // unsupported variant. It is not evidence of a warmed cache entry.
      if (!response.ok || !["HIT", "MISS"].includes(response.headers.get("X-VII-Edge-Delivery") || "") || response.headers.has("X-VII-Edge-Cache-Skip")) throw new Error("warm_document_not_admitted");
    })().then(() => true, () => false);
    const deadline = new Promise<false>(resolve => { timer = setTimeout(() => {
      controller.abort(new DOMException("Public warming deadline", "TimeoutError")); resolve(false);
    }, Math.min(10_000, remaining)); });
    try { if (await Promise.race([work, deadline])) report.completed++; else { report.failed++; report.failedPaths.push(target.path); } }
    finally { if (timer) clearTimeout(timer); controller.abort(); }
  } };
  // At most two complete document reads, including their owned cache writes.
  // No unbounded Promise.all across the catalog or supplier API is introduced.
  await Promise.all([lane(), lane()]);
  report.skipped = targets.length - report.attempted;
  report.elapsedMs = Date.now() - started;
  return report;
}
