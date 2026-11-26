import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { validGalleryFilename } from "../../app/lib/gallery-media-identity.ts";
import { legacyGalleryFilename } from "../../app/lib/legacy-gallery-media.ts";
import { canonicalSupplierMediaSource } from "../../app/lib/supplier-media-identity.ts";

const [inventoryPath, destination, mode] = process.argv.slice(2);
if (!inventoryPath || !destination || !["pilot", "full"].includes(mode)) {
  throw Error("Usage: node prepare-owned-gallery-archive.mjs INVENTORY.json OUTPUT_DIRECTORY pilot|full");
}
const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
const entries = new Map();
function add(kind, value, expected) {
  if (kind === "legacy" ? !validGalleryFilename(value) : canonicalSupplierMediaSource(value) !== value) {
    throw Error("Unrecognized archive identity");
  }
  if (expected && (!/^[a-f0-9]{64}$/.test(expected.sha256) || !Number.isInteger(expected.bytes) || expected.bytes < 1)) {
    throw Error("Invalid historical archive receipt");
  }
  const identity = kind + ":" + value;
  if (!entries.has(identity)) entries.set(identity, [kind, value, expected?.sha256 ?? null, expected?.bytes ?? null]);
}
for (const row of inventory.local) add("legacy", row.key, row.expected);
for (const row of inventory.external) add("spa", row.source, row.expected);

const inactive = JSON.parse(readFileSync(new URL("../../app/data/inactive-business-archive.generated.json", import.meta.url), "utf8"));
for (const place of inactive.records) {
  for (const image of place.images ?? []) {
    const spa = canonicalSupplierMediaSource(image);
    const key = typeof image === "string" && /^(?:\/api\/vii\/media\/|https:\/\/(?:www\.)?vii\.co\.il\/gallery\/)/.test(image)
      ? legacyGalleryFilename(image)
      : null;
    if (spa) add("spa", spa, null);
    else if (key && validGalleryFilename(key)) add("legacy", key, null);
  }
}
const all = [...entries.values()];
const selected = mode === "pilot" ? [
  ...all.filter(row => row[0] === "legacy" && row[2]).slice(2200, 2206),
  ...all.filter(row => row[0] === "legacy" && !row[2]).slice(0, 2),
  ...all.filter(row => row[0] === "spa" && row[2]).slice(25, 29),
] : all;
if (!selected.length) throw Error("No archive entries");
const batchSize = 36;
const offsets = [0];
let size = 0;
const wire = selected.map((row, index) => {
  const line = JSON.stringify(row) + "\n";
  size += Buffer.byteLength(line);
  if ((index + 1) % batchSize === 0 || index + 1 === selected.length) offsets.push(size);
  return line;
}).join("");
const manifest = createHash("sha256").update(wire).digest("hex");
mkdirSync(destination, { recursive: true });
writeFileSync(join(destination, manifest + ".ndjson"), wire, { flag: "wx" });
writeFileSync(join(destination, "state.json"), JSON.stringify({
  manifest, offsets, cursor: 0, verified: 0, failed: 0, expiresAt: new Date(Date.now() + (mode === "pilot" ? 1 : 48) * 3_600_000).toISOString(),
}), { flag: "wx" });
console.log(JSON.stringify({ mode, manifest, entries: selected.length, historicalDigests: selected.filter(row => row[2]).length, batches: offsets.length - 1 }));
