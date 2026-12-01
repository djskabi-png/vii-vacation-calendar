import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedGalleryTransform } from "../worker/gallery-transform-cache.ts";

const origin = "https://vii.spaplus.co";
const path = "/_vinext/image?url=%2Fapi%2Fvii%2Fmedia%2Fgallery-001.webp&w=640&q=88";

test("only a successful public native transform is reused for the matching output format", async () => {
  const stored = new Map();
  const pending = [];
  let renders = 0;
  const cache = {
    match: async key => stored.get(key.url)?.clone(),
    put: async (key, response) => { stored.set(key.url, response); },
  };
  const ctx = { waitUntil: promise => pending.push(promise) };
  const run = (href, accept, init) => cachedGalleryTransform(
    new Request(origin + href, { headers: { Accept: accept, ...init } }), [640], ctx,
    async () => {
      renders++;
      return new Response("image bytes", { headers: {
        "Content-Type": accept.includes("image/avif") ? "image/avif" : "image/webp",
        "X-VII-Image-Engine": "cloudflare-images",
        "Cache-Control": "public, max-age=31536000, immutable",
      }});
    }, cache,
  );
  assert.equal((await run(path, "image/avif,image/webp")).headers.get("X-VII-Image-Cache"), "MISS");
  await Promise.all(pending);
  const hit = await run(path, "image/avif,*/*");
  assert.equal(hit.headers.get("X-VII-Image-Cache"), "HIT");
  assert.equal(hit.headers.get("Vary"), "Accept");
  assert.equal(await hit.text(), "image bytes");
  assert.equal(renders, 1);
  assert.equal((await run(path, "image/webp")).headers.get("X-VII-Image-Cache"), "MISS");
  await Promise.all(pending);
  assert.equal(stored.size, 2);
  assert.equal((await run(path, "image/avif", { Range: "bytes=0-1" })).headers.has("X-VII-Image-Cache"), false);
  assert.equal((await run(path.replace("api%2Fvii%2Fmedia", "private"), "image/avif")).headers.has("X-VII-Image-Cache"), false);
  const fallback = await cachedGalleryTransform(new Request(origin + path, { headers: { Accept: "image/webp" } }), [640], ctx,
    async () => new Response("original fallback", { headers: { "Content-Type": "image/webp" } }),
    { match: async () => undefined, put: async () => assert.fail("fallback was stored") });
  assert.equal(await fallback.text(), "original fallback");
  await Promise.all(pending);
});
