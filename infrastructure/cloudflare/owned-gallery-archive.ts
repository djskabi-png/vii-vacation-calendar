import type { R2Bucket } from "../../types/cloudflare-runtime";
import { sourceImageMagic } from "../../app/lib/catalog-media-origin-recovery.ts";
import { PUBLIC_GALLERY_OBJECT_PREFIX, storedGalleryContentType, validGalleryFilename } from "../../app/lib/gallery-media-identity.ts";
import { canonicalSupplierMediaSource, supplierMediaToken } from "../../app/lib/supplier-media-identity.ts";
import { archiveSupplierMedia, storedSupplierMedia } from "../../app/lib/supplier-media-store.ts";

const namespace = "operations/owned-gallery-archive/v1/";
const stateKey = namespace + "state.json";
const maxBytes = 12_000_000;
const maximumBatchSize = 40;
const extraBatchPauseMs = 10_000;
const extraBatchLatestStartMs = 28_000;
type Entry = ["legacy" | "spa", string, string | null, number | null];
type Result = { kind: Entry[0]; id: string; ok: true; sha256: string } | { kind: Entry[0]; id: string; ok: false; reason: string };
type State = { manifest: string; offsets: number[]; cursor: number; verified: number; failed: number; expiresAt: string; leasedUntil?: number; vacationBaseline?: string; vacationBatches?: number; pinnedRecoveryInput?: true };

const sha256 = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
  .map(value => value.toString(16).padStart(2, "0")).join("");

async function check(bytes: ArrayBuffer, type: string, expected: Entry) {
  if (!bytes.byteLength || bytes.byteLength > maxBytes || !sourceImageMagic(new Uint8Array(bytes), type)) throw Error("invalid_image");
  const hash = await sha256(bytes);
  if (expected[2] && (hash !== expected[2] || bytes.byteLength !== expected[3])) throw Error("source_hash_mismatch");
  return hash;
}

async function origin(url: string, expected: Entry, missingContentType?: string) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
  const header = response.headers.get("content-type");
  const type = storedGalleryContentType(header ?? missingContentType);
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || !type || length > maxBytes || !response.body) {
    await response.body?.cancel();
    throw Error("source_response_unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error("source_body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, position);
    position += chunk.byteLength;
  }
  return { bytes: bytes.buffer, type, hash: await check(bytes.buffer, type, expected) };
}

async function archive(bucket: R2Bucket, entry: Entry, usePinnedRecoveryInput = false): Promise<string> {
  const [kind, id, expected] = entry;
  if (expected && !/^[a-f0-9]{64}$/.test(expected)) throw Error("invalid_manifest_digest");
  if (usePinnedRecoveryInput && kind !== "spa") throw Error("invalid_recovery_input_kind");
  if (kind === "spa") {
    const url = canonicalSupplierMediaSource(id);
    const token = supplierMediaToken(url);
    if (!url || !token || url !== id) throw Error("invalid_supplier_url");
    const current = await storedSupplierMedia(bucket, token);
    if (current) return check(await current.object.arrayBuffer(), current.manifest.contentType, entry);
    const recoveryExtension = url.split(".").at(-1)?.toLowerCase().replace(/^(jpg|jfif)$/, "jpeg");
    const recovery = usePinnedRecoveryInput && expected
      ? await bucket.get(namespace + "recovery-input/" + expected + "." + recoveryExtension) : null;
    let source;
    if (usePinnedRecoveryInput) {
      const type = storedGalleryContentType(recovery?.httpMetadata?.contentType);
      if (!expected || !recovery || !type || recovery.size !== entry[3] || recovery.size > maxBytes) throw Error("pinned_recovery_input_missing");
      const bytes = await recovery.arrayBuffer();
      source = { bytes, type, hash: await check(bytes, type, entry) };
    } else source = await origin(url, entry).catch(error => {
      // A supplier may replace the file behind a URL. The prior public mirror
      // can recover it only when its bytes still match the pinned manifest.
      if (!expected) throw error;
      return origin("https://vii.spaplus.co/api/vii/supplier-media/" + token, entry);
    });
    await archiveSupplierMedia(url, bucket, async () => new Response(source.bytes, {
      headers: { "content-type": source.type, "content-length": String(source.bytes.byteLength) },
    }));
    const stored = await storedSupplierMedia(bucket, token);
    if (!stored || await check(await stored.object.arrayBuffer(), stored.manifest.contentType, entry) !== source.hash) {
      throw Error("readback_hash_mismatch");
    }
    return source.hash;
  }
  if (kind !== "legacy" || !validGalleryFilename(id)) throw Error("invalid_gallery_filename");
  const key = PUBLIC_GALLERY_OBJECT_PREFIX + id;
  const current = await bucket.get(key);
  if (current && (current.size < 1 || current.size > maxBytes)) throw Error("stored_image_size_invalid");
  if (current && expected) return check(await current.arrayBuffer(), current.httpMetadata?.contentType ?? "", entry);
  const filename = encodeURIComponent(id);
  const legacyType = /\.jfif$/i.test(id) ? "image/jpeg" : undefined;
  const source = await origin("https://www.vii.co.il/gallery/" + filename, entry, legacyType)
    .catch(() => origin("https://vii.spaplus.co/api/vii/media/" + filename, entry));
  if (!current) await bucket.put(key, source.bytes, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: source.type }, customMetadata: { sha256: source.hash },
  });
  const stored = current ?? await bucket.get(key);
  if (!stored || await check(await stored.arrayBuffer(), stored.httpMetadata?.contentType ?? "", entry) !== source.hash) {
    throw Error("readback_hash_mismatch");
  }
  return source.hash;
}

async function mergeVacationCheckpoint(bucket: R2Bucket, manifest: string, baseline: string, results: Result[]) {
  if (!/^[a-f0-9]{64}$/.test(baseline)) throw Error("invalid_vacation_baseline");
  const recorded = await bucket.get(namespace + manifest + ".vacation-plan.json");
  if (!recorded || recorded.size > 1_000_000) throw Error("missing_vacation_archive_plan");
  const plan = await recorded.json<{ baseline: string; files: string[] }>();
  if (plan.baseline !== baseline || !Array.isArray(plan.files)) throw Error("vacation_archive_baseline_changed");
  const eligible = new Set(plan.files);
  const verified = results.filter(result => result.ok && result.kind === "legacy" && eligible.has(result.id));
  if (!verified.length) return;
  const path = PUBLIC_GALLERY_OBJECT_PREFIX + `operations/catalog-vacations-baseline-${baseline}.json`;
  const checkpoint = await bucket.get(path);
  if (checkpoint && checkpoint.size > 1_000_000) throw Error("invalid_vacation_archive_checkpoint");
  const existing: unknown = checkpoint ? await checkpoint.json() : [];
  if (!Array.isArray(existing) || !existing.every(validGalleryFilename)) throw Error("invalid_vacation_archive_checkpoint");
  const all = [...new Set([...existing, ...verified.map(item => item.id)])].sort();
  const stored = await bucket.put(path, JSON.stringify(all), {
    onlyIf: checkpoint ? { etagMatches: checkpoint.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  if (!stored) throw Error("vacation_archive_checkpoint_changed");
}

export async function runOwnedGalleryArchiveBatch(bucket: R2Bucket, now = Date.now()) {
  const pointer = await bucket.get(stateKey);
  if (!pointer || pointer.size > 50_000) return;
  const state = await pointer.json<State>();
  if (!/^[a-f0-9]{64}$/.test(state.manifest) || !Array.isArray(state.offsets) ||
      !Number.isInteger(state.cursor) || state.cursor < 0 || state.cursor >= state.offsets.length - 1 ||
      !(Date.parse(state.expiresAt) > now) || (state.leasedUntil ?? 0) > now) return;
  const lease = await bucket.put(stateKey, JSON.stringify({ ...state, leasedUntil: now + 180_000 }), {
    onlyIf: { etagMatches: pointer.etag },
  });
  if (!lease) return;
  const offset = state.offsets[state.cursor];
  const length = state.offsets[state.cursor + 1] - offset;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > 30_000) {
    throw Error("invalid_archive_manifest_range");
  }
  const data = await bucket.get(namespace + state.manifest + ".ndjson", { range: { offset, length } });
  if (!data) throw Error("missing_archive_manifest");
  const entries = (await data.text()).trimEnd().split("\n").map(line => JSON.parse(line) as Entry);
  if (!entries.length || entries.length > maximumBatchSize) throw Error("invalid_archive_batch_size");
  const results: Result[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (next < entries.length) {
      const entry = entries[next++];
      try { results.push({ kind: entry[0], id: entry[1], ok: true, sha256: await archive(bucket, entry, state.pinnedRecoveryInput === true) }); }
      catch (error) {
        const reason = error instanceof Error && /^[a-z_]{3,50}$/.test(error.message) ? error.message : "archive_operation_failed";
        results.push({ kind: entry[0], id: entry[1], ok: false, reason });
      }
    }
  }));
  if (state.vacationBaseline && state.cursor < (state.vacationBatches ?? 0)) {
    await mergeVacationCheckpoint(bucket, state.manifest, state.vacationBaseline, results);
  }
  await bucket.put(namespace + state.manifest + "/" + state.cursor + ".json", JSON.stringify(results));
  const verified = results.filter(result => result.ok).length;
  const saved = await bucket.put(stateKey, JSON.stringify({ ...state, cursor: state.cursor + 1, leasedUntil: 0,
    verified: state.verified + verified, failed: state.failed + results.length - verified }), {
    onlyIf: { etagMatches: lease.etag },
  });
  return Boolean(saved) && verified === results.length;
}

export async function runOwnedGalleryArchiveTick(bucket: R2Bucket, scheduledTime: number, timing = {
  now: Date.now,
  pause: (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)),
}) {
  const beganAt = timing.now();
  const clean = await runOwnedGalleryArchiveBatch(bucket, beganAt);
  // Reserve the extra batch for one in three ticks. Both batches still share
  // the same two-at-a-time limit and a slow or failed first batch disables it.
  if (!clean || Math.floor(scheduledTime / 60_000) % 3 !== 0 ||
      timing.now() - beganAt + extraBatchPauseMs > extraBatchLatestStartMs) return;
  await timing.pause(extraBatchPauseMs);
  const nextAt = timing.now();
  if (nextAt - beganAt <= extraBatchLatestStartMs) await runOwnedGalleryArchiveBatch(bucket, nextAt);
}

export default {
  fetch: () => new Response(null, { status: 404 }),
  async scheduled(event: { scheduledTime: number }, env: { UPLOADS: R2Bucket }) {
    await runOwnedGalleryArchiveTick(env.UPLOADS, event.scheduledTime);
  },
};
