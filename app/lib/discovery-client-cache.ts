// Navigation reuse is discovery-only. Final detail and booking checks never use it.
type DiscoveryRequestInit = RequestInit & {
  timeoutMs?: number;
  totalTimeoutMs?: number;
  retries?: number;
  /** Explicit opt-in for an idempotent read-only POST discovery request. */
  retrySafe?: boolean;
  freshMs?: number;
  staleMs?: number;
  persist?: boolean;
  staleWhileRevalidate?: boolean;
  shouldCache?: (value: unknown) => boolean;
  validateResponse?: (value: unknown) => boolean;
};

type Entry = { value: unknown; freshUntil: number; staleUntil: number; method?: string };
const entries = new Map<string, Entry>();
const storagePrefix = "vii-discovery-v2:";
const defaultTimeoutMs = 5_000;
const defaultFreshMs = 120_000;
const defaultStaleMs = 86_400_000;
let initialDocumentReady: Promise<void> | undefined;

declare global {
  interface Window {
    __viiEarlyResultsCatalog?: { url: string; promise: Promise<unknown> };
  }
}

/** Start discovery I/O immediately, but never commit a cached or network
 * result while the initial document is still being parsed. Waiting for the
 * full window load also waits for unrelated images and can strand rails on a
 * skeleton even though their JSON is already available. */
function waitForInitialDocument(): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.resolve();
  if (initialDocumentReady) return initialDocumentReady;
  initialDocumentReady = new Promise((resolve) => {
    const afterLoad = () => {
      // Background/new tabs may suspend animation frames. Parsing remains the
      // boundary, but a paused frame must never strand an available result.
      const fallback = setTimeout(resolve, 100);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(fallback); resolve(); }));
    };
    if (document.readyState !== "loading") afterLoad();
    else document.addEventListener("DOMContentLoaded", afterLoad, { once: true });
  });
  return initialDocumentReady;
}

class DiscoveryResponseError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("discovery_unavailable");
    this.status = status;
  }
}

function clone<T>(value: unknown) {
  return structuredClone(value) as T;
}

function storageKey(key: string) {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${storagePrefix}${(hash >>> 0).toString(36)}`;
}

function readPersisted(key: string): Entry | undefined {
  if (typeof sessionStorage === "undefined") return undefined;
  try {
    const stored = sessionStorage.getItem(storageKey(key));
    if (!stored) return undefined;
    const parsed = JSON.parse(stored) as { key?: unknown; entry?: Partial<Entry> };
    const entry = parsed.entry;
    if (parsed.key !== key || !entry || !("value" in entry) || !Number.isFinite(entry.freshUntil)
      || !Number.isFinite(entry.staleUntil) || Number(entry.staleUntil) <= Date.now()) {
      sessionStorage.removeItem(storageKey(key));
      return undefined;
    }
    return { value: entry.value, freshUntil: Number(entry.freshUntil), staleUntil: Number(entry.staleUntil) };
  } catch { return undefined; }
}

function remember(key: string, entry: Entry, persist: boolean) {
  entries.delete(key);
  entries.set(key, entry);
  while (entries.size > 64) entries.delete(entries.keys().next().value!);
  if (!persist || typeof sessionStorage === "undefined") return;
  try {
    const encoded = JSON.stringify({ key, entry });
    if (encoded.length <= 350_000) sessionStorage.setItem(storageKey(key), encoded);
  } catch { /* A storage quota or privacy mode must not break discovery. */ }
}

function timeoutError() {
  return new DOMException("Discovery request timed out", "TimeoutError");
}

async function fetchWithDeadline(url: string, init: RequestInit, timeoutMs: number) {
  const callerSignal = init.signal;
  if (callerSignal?.aborted) throw callerSignal.reason ?? new DOMException("Aborted", "AbortError");
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(callerSignal?.reason ?? new DOMException("Aborted", "AbortError"));
  callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = timeoutError();
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    const completeJson = async () => {
      const early = typeof window === "undefined" ? undefined : window.__viiEarlyResultsCatalog;
      if (early?.url === url && init.cache === "default" && (!init.method || init.method.toUpperCase() === "GET") && !init.headers && !init.body && !init.credentials) {
        delete window.__viiEarlyResultsCatalog;
        const value = await early.promise;
        if (controller.signal.aborted) throw controller.signal.reason;
        if (value !== undefined) return value;
      }
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (!response.ok) throw new DiscoveryResponseError(response.status);
      return await response.json();
    };
    return await Promise.race([completeJson(), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
    callerSignal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function discoveryJson<T>(url: string, scope: string, init: DiscoveryRequestInit = {}): Promise<T> {
  const {
    timeoutMs = defaultTimeoutMs,
    totalTimeoutMs,
    retries = 1,
    retrySafe = false,
    freshMs = defaultFreshMs,
    staleMs = defaultStaleMs,
    persist = false,
    staleWhileRevalidate = true,
    shouldCache = () => true,
    validateResponse = () => true,
    ...requestInit
  } = init;
  const key = JSON.stringify([url, scope, requestInit.body ?? null]);
  const candidate = entries.get(key) ?? (persist ? readPersisted(key) : undefined);
  // A client TTL must never extend the source offer's own expiry. Recheck the
  // current caller's policy even when an entry was accepted minutes earlier.
  const previous = candidate && shouldCache(candidate.value) && validateResponse(candidate.value) ? candidate : undefined;
  if (candidate && !previous) {
    entries.delete(key);
    if (persist && typeof sessionStorage !== "undefined") {
      try { sessionStorage.removeItem(storageKey(key)); } catch { /* Private mode. */ }
    }
  }
  if (previous) {
    entries.delete(key);
    entries.set(key, previous);
  }
  const method = (requestInit.method || "GET").toUpperCase();
  const allowedRetries = method === "GET" || retrySafe ? Math.max(0, Math.min(1, Math.trunc(retries))) : 0;
  const boundedTimeout = Math.max(10, Math.min(20_000, Math.trunc(timeoutMs)));
  const load = async () => {
    const deadline = totalTimeoutMs === undefined ? null : Date.now() + Math.max(1, Math.min(20_000, totalTimeoutMs));
    let failure: unknown;
    for (let attempt = 0; attempt <= allowedRetries; attempt += 1) {
      if (requestInit.signal?.aborted) throw requestInit.signal.reason ?? new DOMException("Aborted", "AbortError");
      try {
        const remaining = deadline === null ? boundedTimeout : Math.min(boundedTimeout, deadline - Date.now());
        if (remaining <= 0) throw timeoutError();
        // The second read-only attempt deliberately bypasses a possibly wedged
        // browser HTTP-cache path. POST/live transaction checks never retry.
        const value = await fetchWithDeadline(url, {
          ...requestInit,
          cache: attempt || candidate && !previous ? "reload" : requestInit.cache ?? (method === "GET" ? "default" : "no-store"),
        }, remaining);
        // A200 can still be an expired HTTP-cache offer. One cache-bypassing
        // GET retry is allowed, within the same deadline as transport recovery.
        if (!validateResponse(value)) throw new Error("discovery_invalid_response");
        if (requestInit.signal?.aborted) throw requestInit.signal.reason ?? new DOMException("Aborted", "AbortError");
        if (shouldCache(value)) {
          const now = Date.now();
          remember(key, { value, freshUntil: now + Math.max(1, freshMs), staleUntil: now + Math.max(freshMs, staleMs), method }, persist && method === "GET");
        }
        return clone<T>(value);
      } catch (error) {
        if (requestInit.signal?.aborted) throw requestInit.signal.reason ?? new DOMException("Aborted", "AbortError");
        failure = error;
        if (error instanceof DiscoveryResponseError && error.status < 500) break;
      }
    }
    if (previous && previous.staleUntil > Date.now()) return clone<T>(previous.value);
    throw failure ?? new Error("discovery_unavailable");
  };
  const release = async <Value>(pending: Promise<Value> | Value) => {
    const result = await pending;
    await waitForInitialDocument();
    if (requestInit.signal?.aborted) throw requestInit.signal.reason ?? new DOMException("Aborted", "AbortError");
    return result;
  };
  if (requestInit.signal?.aborted) throw requestInit.signal.reason ?? new DOMException("Aborted", "AbortError");
  if (previous?.freshUntil && previous.freshUntil > Date.now()) return release(clone<T>(previous.value));
  if (staleWhileRevalidate && previous?.staleUntil && previous.staleUntil > Date.now()) {
    void load().catch(() => {});
    return release(clone<T>(previous.value));
  }
  return release(load());
}

/** Read-only synchronous access for an already accepted, in-memory fresh
 * discovery result. It never reads sessionStorage, never serves stale data,
 * and is unavailable during SSR. */
export function peekFreshDiscoveryJson<T>(url: string, scope: string, init: DiscoveryRequestInit = {}): T | null {
  const value = freshDiscoveryValue(url, scope, init);
  return value === undefined ? null : clone<T>(value);
}

export function hasFreshDiscoveryJson(url: string, scope: string, init: DiscoveryRequestInit = {}): boolean {
  return freshDiscoveryValue(url, scope, init) !== undefined;
}

function freshDiscoveryValue(url: string, scope: string, init: DiscoveryRequestInit): unknown {
  if (typeof window === "undefined") return undefined;
  const method = (init.method || "GET").toUpperCase();
  if (method !== "GET") return undefined;
  const key = JSON.stringify([url, scope, init.body ?? null]);
  const candidate = entries.get(key);
  if (!candidate || candidate.method !== "GET" || candidate.freshUntil <= Date.now()) return undefined;
  try {
    if (init.shouldCache && !init.shouldCache(candidate.value)) return undefined;
    if (init.validateResponse && !init.validateResponse(candidate.value)) return undefined;
    return candidate.value;
  } catch { return undefined; }
}
