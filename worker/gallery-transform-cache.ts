import { localGalleryFilename } from "./optimized-media-source.ts";
import { claimPublicCacheCapture, readBoundedCacheBody } from "./public-cache-work.ts";

type ImageCache = Pick<Cache, "match" | "put">;
type ImageCacheContext = { waitUntil(promise: Promise<unknown>): void };

function variantKey(request: Request, allowedWidths: readonly number[]) {
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("Range")) return null;
  const url = new URL(request.url);
  const width = url.searchParams.get("w");
  const quality = url.searchParams.get("q");
  const filename = localGalleryFilename(url.searchParams.get("url") || "");
  if (url.searchParams.size !== 3 || !filename || !width || !/^\d{2,4}$/.test(width) || !allowedWidths.includes(Number(width)) || (quality !== "82" && quality !== "88")) return null;
  const accept = request.headers.get("Accept") || "";
  // Use the output formats and order of the existing Vinext image renderer.
  const format = accept.includes("image/avif") ? "avif" : accept.includes("image/webp") ? "webp" : "jpeg";
  const key = new URL(`/__vii-media-cache/v1/${encodeURIComponent(filename)}/${width}/${quality}/${format}`, url.origin);
  return new Request(key);
}

function mark(response: Response, status: "HIT" | "MISS") {
  const headers = new Headers(response.headers);
  headers.set("Vary", "Accept");
  headers.set("X-VII-Image-Cache", status);
  return new Response(response.body, { status: response.status, headers });
}

export async function cachedGalleryTransform(request: Request, widths: readonly number[], ctx: ImageCacheContext,
  render: () => Promise<Response>, cache = (globalThis.caches as CacheStorage & { default?: ImageCache } | undefined)?.default) {
  const key = cache && variantKey(request, widths);
  if (!key || !cache) return render();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const hit = await Promise.race([cache.match(key), new Promise<undefined>(resolve => { timer = setTimeout(resolve, 100); })]);
    if (hit) return mark(hit, "HIT");
  } catch { /* A cache failure must never delay or replace the image renderer. */ }
  finally { if (timer) clearTimeout(timer); }

  const response = await render();
  const type = response.headers.get("Content-Type") || "";
  if (response.status === 200 && response.headers.get("X-VII-Image-Engine") === "cloudflare-images"
    && /^image\/(?:avif|webp|jpeg)(?:;|$)/i.test(type) && !response.headers.has("Set-Cookie")) {
    const release = claimPublicCacheCapture();
    if (release) ctx.waitUntil((async () => {
      try {
        const bytes = await readBoundedCacheBody(response.clone().body, 2 * 1024 * 1024);
        if (!bytes?.byteLength) return;
        const headers = new Headers(response.headers);
        // The synthetic key already names the format, width, quality and image.
        headers.delete("Vary");
        headers.delete("Content-Length");
        await cache.put(key, new Response(bytes, { headers }));
      } finally { release(); }
    })().catch(() => undefined));
  }
  return mark(response, "MISS");
}
