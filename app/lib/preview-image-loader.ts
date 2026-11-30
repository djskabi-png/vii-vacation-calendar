/** Bounded warming. Constructing the loader never starts a request. */
type ResponsivePreview = { srcSet?: string; sizes?: string };

export function canWarmGalleryImages() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !connection?.saveData && !/(^|-)2g$/.test(connection?.effectiveType || "");
}

export function createPreviewImageLoader(createImage: () => HTMLImageElement = () => new Image()) {
  const ready = new Map<string, true>();
  type Job = { key: string; src: string; urgent: boolean; responsive?: ResponsivePreview; promise: Promise<boolean>; resolve: (ready: boolean) => void };
  const pending = new Map<string, Job>();
  const queue: Job[] = [];
  let active = 0;

  function pump() {
    while (active < 2 && queue.length) {
      const job = queue.shift()!;
      active++;
      const image = createImage();
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        image.onload = image.onerror = null;
        if (!ok) image.removeAttribute("src");
        active--;
        pending.delete(job.key);
        if (ok) {
          ready.set(job.key, true);
          if (ready.size > 48) ready.delete(ready.keys().next().value!);
        }
        job.resolve(ok);
        pump();
      };
      const timer = setTimeout(() => finish(false), 12_000);
      image.onload = () => {
        if (!image.naturalWidth) { finish(false); return; }
        if (typeof image.decode === "function") image.decode().then(() => finish(true), () => finish(false));
        else finish(true);
      };
      image.onerror = () => finish(false);
      image.decoding = "async";
      image.fetchPriority = job.urgent ? "auto" : "low";
      if (job.responsive?.sizes) image.sizes = job.responsive.sizes;
      if (job.responsive?.srcSet) image.srcset = job.responsive.srcSet;
      image.src = job.src;
    }
  }

  function load(src: string, urgent = true, responsive?: ResponsivePreview): Promise<boolean> {
    if (!src) return Promise.resolve(false);
    const key = JSON.stringify([src, responsive?.srcSet, responsive?.sizes]);
    if (ready.has(key)) {
      ready.delete(key);
      ready.set(key, true);
      return Promise.resolve(true);
    }
    const existing = pending.get(key);
    if (existing) {
      const position = queue.indexOf(existing);
      if (urgent && position >= 0) {
        existing.urgent = true;
        if (position > 0) queue.unshift(...queue.splice(position, 1));
      }
      return existing.promise;
    }
    let resolve!: (ok: boolean) => void;
    const promise = new Promise<boolean>((done) => { resolve = done; });
    const job = { key, src, urgent, responsive, promise, resolve };
    pending.set(key, job);
    if (urgent) queue.unshift(job); else queue.push(job);
    // Keep the most recent intent. Resolve discarded work so callers never hang.
    while (queue.length > 8) {
      const discarded = queue.pop()!;
      pending.delete(discarded.key);
      discarded.resolve(false);
    }
    pump();
    return promise;
  }

  return { load };
}

export const previewImageLoader = createPreviewImageLoader();

/**
 * Supplier galleries occasionally retain stale URLs that return an HTML page
 * instead of image bytes. Walk in the requested direction until a decodable
 * photo is found so one bad supplier asset cannot blank the whole card.
 */
export async function findReadyPreviewImage(
  images: string[],
  startIndex: number,
  direction: -1 | 1,
  load: (src: string) => Promise<boolean> = previewImageLoader.load,
) {
  for (let index = startIndex; index >= 0 && index < images.length; index += direction) {
    if (await load(images[index])) return index;
  }
  return null;
}
