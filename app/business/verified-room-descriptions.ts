import type { D1Database } from "../../types/cloudflare-runtime";
import { cachedDiscovery } from "../lib/discovery-offer-cache.ts";
import { buildSergeyAmenityIndex } from "../lib/sergey-amenities.ts";
import type { SupplierRoomDescriptions } from "./verified-property-facilities.ts";

export function projectRoomDescriptions(detail: { rooms?: unknown }, taxonomy: unknown): SupplierRoomDescriptions {
  const { amenities } = buildSergeyAmenityIndex(taxonomy);
  const rows: SupplierRoomDescriptions = {};
  for (const room of Array.isArray(detail.rooms) ? detail.rooms : []) {
    if (!Number.isSafeInteger(room?.roomID) || room.roomID <= 0 || !Array.isArray(room.amenities)) continue;
    const descriptions: SupplierRoomDescriptions[number] = [];
    for (const value of room.amenities) {
      if (!value || value.shown === false || typeof value.description !== "string") continue;
      const description = value.description.trim().replace(/\s+/g, " ");
      const identity = value.id ?? value.amenityID ?? value.amenityId;
      const definition = amenities.get(typeof identity === "string" && /^\d+$/.test(identity) ? Number(identity) : identity);
      if (!definition || !description || description.length > 160 || description === definition.title) continue;
      descriptions.push({ title: definition.title, description, category: definition.category });
    }
    rows[room.roomID] = descriptions;
  }
  return rows;
}

export async function readVerifiedVacationRoomDescriptions(db: D1Database, supplierId: number, token: string) {
  const { value } = await cachedDiscovery<SupplierRoomDescriptions>({
    db, key: ["verified-vacation-room-descriptions", 1, supplierId],
    policy: { freshMs: 6 * 3_600_000, staleMs: 7 * 86_400_000 },
    async load() {
      const signal = AbortSignal.timeout(2500);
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
  });
  return value;
}
