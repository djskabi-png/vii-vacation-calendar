import type { D1Database } from "../../types/cloudflare-runtime";
import { cachedDiscovery, DiscoverySnapshotMissingError, readCachedDiscovery } from "../lib/discovery-offer-cache.ts";
import { buildSergeyAmenityIndex } from "../lib/sergey-amenities.ts";
import { isVerifiedBedroomGroup } from "../lib/verified-sleeping-rooms.ts";
import { getRequestExecutionContext } from "vinext/shims/request-context";
import type { SupplierRoomDescriptions } from "./verified-property-facilities.ts";

function descriptionText(value: unknown) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").trim().replace(/\s+/g, " ") : "";
}

function dimensionParts(value: string) {
  return /^(\d+)\s*[x×]\s*(\d+)$/iu.exec(value)?.slice(1);
}

export function projectRoomDescriptions(detail: { rooms?: unknown }, taxonomy: unknown): SupplierRoomDescriptions {
  const { amenities } = buildSergeyAmenityIndex(taxonomy);
  const rows: SupplierRoomDescriptions = {};
  for (const room of Array.isArray(detail.rooms) ? detail.rooms : []) {
    if (!Number.isSafeInteger(room?.roomID) || room.roomID <= 0) continue;
    const byTitle = new Map<string, { title: string; category: string; descriptions: Map<string, string> }>();
    function add(title: string, description: string, category: string) {
      if (!title || !description || description.length > 160 || description === title) return;
      const dimensions = dimensionParts(description);
      const match = dimensions ? [...dimensions].sort().join("×") : description.toLocaleLowerCase("he");
      const key = title.toLocaleLowerCase("he");
      const entry = byTitle.get(key) ?? { title, category, descriptions: new Map<string, string>() };
      // Both supplier records can contain the same dimensions in reverse order.
      // The bedroom record supplies the presentation when both describe that bed.
      entry.descriptions.set(match, dimensions ? dimensions.join(" × ") : description);
      byTitle.set(key, entry);
    }
    for (const value of Array.isArray(room.amenities) ? room.amenities : []) {
      if (!value || value.shown === false || typeof value.description !== "string") continue;
      const identity = value.id ?? value.amenityID ?? value.amenityId;
      const definition = amenities.get(typeof identity === "string" && /^\d+$/.test(identity) ? Number(identity) : identity);
      if (definition) add(definition.title, descriptionText(value.description), definition.category);
    }
    for (const space of Array.isArray(room.spaces) ? room.spaces : []) {
      if (typeof space?.title !== "string" || !isVerifiedBedroomGroup(space.title) || !Array.isArray(space.features)) continue;
      for (const feature of space.features) {
        add(descriptionText(feature?.description), descriptionText(feature?.details), "חדרי שינה");
      }
    }
    rows[room.roomID] = [...byTitle.values()].map(({ title, category, descriptions }) => ({
      title, category, description: [...descriptions.values()].join(" / "),
    }));
  }
  return rows;
}

export async function readVerifiedVacationRoomDescriptions(db: D1Database, supplierId: number, token: string) {
  const options = {
    db, key: ["verified-vacation-room-descriptions", 2, supplierId],
    policy: { freshMs: 6 * 3_600_000, staleMs: 7 * 86_400_000 },
  };
  let cached;
  try { cached = await readCachedDiscovery<SupplierRoomDescriptions>(options); }
  catch (error) { if (!(error instanceof DiscoverySnapshotMissingError)) throw error; }
  if (cached?.cache.status === "fresh") return cached.value;
  const context = getRequestExecutionContext();
  if (!context) return cached?.value;
  // An official source refresh can take longer than the place page should wait.
  context.waitUntil(cachedDiscovery<SupplierRoomDescriptions>({
    ...options,
    async load() {
      const signal = AbortSignal.timeout(12_000);
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const read = async (path: number | "types") => {
        const response = await fetch(`https://bizonline.co.il/api/ai/vii/vacations/${path}`, { headers, signal, redirect: "error", cache: "no-store" });
        if (!response.ok) throw new Error("verified_room_descriptions_unavailable");
        return response.json();
      };
      const [detail, taxonomy] = await Promise.all([read(supplierId), read("types")]) as [
        { id?: number; active?: boolean; rooms?: unknown }, { amenities?: unknown },
      ];
      if (detail.id !== supplierId || detail.active !== true || !Array.isArray(detail.rooms) || !Array.isArray(taxonomy.amenities)) {
        throw new Error("verified_room_descriptions_invalid");
      }
      return projectRoomDescriptions(detail, taxonomy);
    },
  }).catch(() => {}));
  return cached?.value;
}
