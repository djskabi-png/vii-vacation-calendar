import { parseFragment } from "parse5";
import type { SupplierCatalogEntry } from "./supplier-catalog-store.ts";
import { SupplierCatalogRedirectError } from "./supplier-catalog-diagnostics.ts";
import { buildSergeyAmenityIndex, sergeyAmenityGroups, sergeyAmenityLabels, sergeyRoomType, sergeySiteHighlights } from "./sergey-amenities.ts";
import { localGalleryMediaUrl } from "./legacy-gallery-media.ts";
import { sergeyPlaceGalleryGroups, sergeyRoomImages } from "./sergey-gallery.ts";
import { assertGallerySourceProjection, orderedObjectEntries, parseOrderedJson } from "./supplier-gallery-contract.ts";
import { normalizeSergeyHourlyRates } from "./sergey-hourly-rates.ts";
import { supplierVideos } from "./supplier-videos.ts";

const root = "https://bizonline.co.il/api/ai/vii";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function positive(value: unknown) {
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function plainText(value: unknown) {
  if (typeof value !== "string") return "";
  const walk = (node: { nodeName: string; value?: string; childNodes?: unknown[] }): string =>
    node.nodeName === "#text" ? node.value || "" : (node.childNodes || []).map((child) => walk(child as typeof node)).join(" ");
  return walk(parseFragment(value) as unknown as Parameters<typeof walk>[0]).replace(/\s+/g, " ").trim();
}

function pictures(galleries: unknown) {
  const values = Array.isArray(galleries) ? galleries : orderedObjectEntries(galleries).map(([, value]) => value);
  return [...new Set(values.flatMap((gallery) => {
    const items = record(gallery).pictures;
    return Array.isArray(items) ? items : [];
  }))].map(localGalleryMediaUrl).filter((path): path is string => Boolean(path));
}

function roomPictures(room: Record<string, unknown>, siteGalleries: unknown) {
  return sergeyRoomImages(room, siteGalleries);
}

export function createSergeyRoomsCatalogClient(options: { apiKey: string; fetchImpl?: typeof fetch }) {
  const apiKey = options.apiKey.trim();
  const fetchImpl = options.fetchImpl || fetch;
  async function get(path: string): Promise<Record<string, unknown>> {
    if (!apiKey) throw new Error("missing_sergey_key");
    let response: Response;
    try {
      response = await fetchImpl(`${root}${path}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        signal: AbortSignal.timeout(20_000), redirect: "manual", cache: "no-store",
      });
    } catch { throw new Error("sergey_transport_error"); }
    if (response.status >= 300 && response.status < 400) throw new SupplierCatalogRedirectError("sergey_redirect_not_allowed", response.status, response.headers.get("Location"), `${root}${path}`);
    if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "sergey_not_authorized" : "sergey_provider_error");
    try { return record(parseOrderedJson(await response.text())); } catch { throw new Error("invalid_sergey_response"); }
  }

  return {
    async fetchCandidate(inspectSupplierId?: number) {
      const [listing, locations, types] = await Promise.all([get("/rooms"), get("/rooms/locations"), get("/rooms/types")]);
      if (!Array.isArray(listing.places) || !Array.isArray(locations.cities) || !Array.isArray(locations.areas)) {
        throw new Error("invalid_rooms_catalog");
      }
      const active = listing.places.map(record).filter((place) =>
        place.active === true && (inspectSupplierId === undefined || positive(place.siteID) === inspectSupplierId));
      if (inspectSupplierId !== undefined && !active.length) throw new Error("invalid_supplier_inspection");
      let inspectedAmenityShape: { shared: unknown; unitCount: number } | undefined;
      const ids = active.map((place) => positive(place.siteID));
      if (!active.length || ids.some((id) => id === null) || new Set(ids).size !== ids.length) {
        throw new Error("invalid_rooms_catalog");
      }
      const cities = new Map(locations.cities.map((city) => [record(city).id, record(city)]));
      const areas = new Map(locations.areas.map((area) => [record(area).id, String(record(area).title || "")]));
      const amenityIndex = buildSergeyAmenityIndex(types);
      const entries = new Array<SupplierCatalogEntry>(active.length);
      let cursor = 0;
      async function worker() {
        while (cursor < active.length) {
          const index = cursor++;
          const supplierId = ids[index]!;
          const detail = await get(`/rooms/${supplierId}`);
          const name = typeof detail.name === "string" ? detail.name.trim() : "";
          if (detail.id !== supplierId || detail.active !== true || !name) throw new Error("invalid_room_identity");
          if (inspectSupplierId !== undefined) inspectedAmenityShape = {
            shared: Array.isArray(detail.shared_amenities) ? detail.shared_amenities.length
              : Object.keys(record(detail.shared_amenities)).length,
            unitCount: Array.isArray(detail.rooms) ? detail.rooms.length : 0,
          };
          const city = cities.get(record(detail.location).city);
          const sharedFeatures = sergeyAmenityLabels(detail.shared_amenities, amenityIndex);
          const rooms = Array.isArray(detail.rooms) ? detail.rooms.map((value) => {
            const room = record(value);
            const id = positive(room.roomID);
            const roomName = String(room.roomName || "").trim();
            if (!id || !roomName) throw new Error("invalid_room_inventory");
            const spaces = Array.isArray(room.spaces) ? room.spaces : [];
            return {
              id,
              name: roomName,
              count: positive(room.roomCount),
              maxGuests: positive(room.maxGuests),
              maxAdults: positive(room.maxAdults),
              maxKids: positive(room.maxKids),
              showKidsAndAdults: room.showKidsAndAdults === 1 || room.showKidsAndAdults === true,
              basisGuests: positive(room.basisGuests),
              roomType: sergeyRoomType(room.roomType, amenityIndex),
              features: [...new Set([...sergeyAmenityLabels(room.amenities, amenityIndex), ...spaces.flatMap((space) => {
                const features = record(space).features;
                return Array.isArray(features) ? features.map((feature) => plainText(record(feature).description)) : [];
              }).filter(Boolean)])],
              featureGroups: sergeyAmenityGroups(room.amenities, amenityIndex),
              rates: normalizeSergeyHourlyRates(room.basePrices, room),
              images: roomPictures(room, detail.galleries),
              galleryGroups: sergeyPlaceGalleryGroups(room.galleries),
            };
          }) : [];
          const images = pictures(detail.galleries);
          const videos = supplierVideos(detail.videos ?? detail.video, images[0]);
          const highlights = sergeySiteHighlights(detail.highlights);
          entries[index] = { supplierId, summary: {
            id: `hourly-${supplierId}`,
            supplierId,
            name,
            sourceUrl: detail.page_url,
            location: String(city?.title || ""),
            area: areas.get(city?.area) || "",
            description: plainText(record(detail.meta).description) || plainText(detail.summary),
            ...(highlights.length ? { highlights } : {}),
            features: sharedFeatures,
            featureGroups: sergeyAmenityGroups(detail.shared_amenities, amenityIndex),
            images,
            ...(videos.length ? { videos } : {}),
            galleryGroups: sergeyPlaceGalleryGroups(detail.galleries),
            phone: typeof record(detail.contact).phone === "string" ? record(detail.contact).phone : "",
            whatsapp: typeof record(detail.contact).whatsapp === "string" ? record(detail.contact).whatsapp : "",
            lat: record(detail.gps).lat,
            lng: record(detail.gps).long,
            score: typeof record(detail.reviews).score === "number" && (record(detail.reviews).score as number) > 0 ? record(detail.reviews).score : null,
            reviewCount: positive(record(detail.reviews).count) || 0,
            rooms,
          } };
          if (typeof detail.api_version === "number" && detail.api_version >= 1.1) await assertGallerySourceProjection("rooms", supplierId, detail, entries[index]);
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, active.length) }, worker));
      if (entries.some((entry) => !entry)) throw new Error("invalid_rooms_catalog");
      return { fetchedAt: new Date().toISOString(), entries, inspectedAmenityShape };
    },
  };
}
