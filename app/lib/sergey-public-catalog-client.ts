import { parseFragment } from "parse5";
import { supplierContactNumber } from "./supplier-contact.ts";
import { supplierDisplayDescription } from "../data/supplier-display-text.ts";
import type { SupplierCatalogEntry } from "./supplier-catalog-store.ts";
import { SupplierCatalogRedirectError } from "./supplier-catalog-diagnostics.ts";
import { sergeyPlaceGalleryGroups, sergeyPlaceImages, sergeyRoomImages, sergeyRoomFeatureGroups } from "./sergey-gallery.ts";
import { startingPriceFields } from "./supplier-starting-price.ts";
import { publicCatalogEntryAllowed } from "./public-catalog-policy.ts";
import { buildSergeyAmenityIndex, sergeyAmenityGroups, sergeyAmenityLabels, sergeyAmenitySearchLabels, sergeyRoomType, type SergeyAmenityIndex } from "./sergey-amenities.ts";
import { vacationSearchFilterIdsFromText } from "./vacation-search-filter-index.ts";
import { filterIdsFromSupplierAmenityIds } from "./supplier-amenity-filters.ts";
import { proveSupplierDetail, proveSupplierMediaDetail, recoverSupplierRoomAmenities, supplierEntryFingerprint, supplierDetailProofIssue } from "./supplier-detail-contract.ts";
import {selectDetailRefreshIds,stampDetailRefresh} from './supplier-detail-refresh.ts';
import { assertGallerySourceProjection, parseOrderedJson } from './supplier-gallery-contract.ts';

type World = "vacations" | "events";
const root = "https://bizonline.co.il/api/ai/vii";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function plainText(value: unknown) {
  if (typeof value !== "string") return "";
  const walk = (node: { nodeName: string; value?: string; childNodes?: unknown[] }): string =>
    node.nodeName === "#text" ? node.value || "" : (node.childNodes || []).map((child) => walk(child as typeof node))
      .join(["p", "br", "li"].includes(node.nodeName) ? "\n" : " ");
  return walk(parseFragment(value) as unknown as Parameters<typeof walk>[0])
    .replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

function unique(values: unknown[]) {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && Boolean(value.trim())))];
}

function positive(value: unknown) {
  return Number.isSafeInteger(value) && (value as number) > 0 ? value as number : 0;
}

function accommodationType(name: string, rooms: Record<string, unknown>[], highlights: string[], features: string[], amenityIndex: SergeyAmenityIndex) {
  const explicit = rooms.map((room) => sergeyRoomType(room.roomType, amenityIndex)).find(Boolean);
  if (explicit) return explicit;
  const searchable = `${name} ${rooms.map((room) => text(room.roomName)).join(" ")} ${highlights.join(" ")} ${features.slice(0, 8).join(" ")}`;
  if (/וילה/.test(searchable)) return "וילה";
  if (/בקת/.test(searchable)) return "בקתות עץ";
  if (/סוויט/.test(searchable)) return "סוויטות";
  if (/דיר/.test(searchable)) return "דירות נופש";
  if (/צימר/.test(searchable)) return "צימרים";
  return "מתחם אירוח";
}

function accommodationTypes(name: string, rooms: Record<string, unknown>[], highlights: string[], features: string[], amenityIndex: SergeyAmenityIndex) {
  const explicit = unique(rooms.map((room) => sergeyRoomType(room.roomType, amenityIndex)));
  return explicit.length ? explicit : [accommodationType(name, rooms, highlights, features, amenityIndex)];
}

function coordinates(gps: unknown) {
  const source = record(gps);
  const lat = source.lat;
  const lng = source.long;
  const valid = (a: unknown, b: unknown) => typeof a === "number" && typeof b === "number"
    && a >= 29 && a <= 34 && b >= 34 && b <= 36;
  if (valid(lat, lng)) return { lat, lng };
  if (valid(lng, lat)) return { lat: lng, lng: lat };
  return {};
}

function normalizePlace(world: World, supplierId: number, rawValue: unknown,
  cityById: Map<number, Record<string, unknown>>, areaById: Map<number, string>, amenityIndex: SergeyAmenityIndex,
  includeDetail = true): SupplierCatalogEntry {
  const raw = record(rawValue);
  const name = text(raw.name);
  const images = sergeyPlaceImages(raw.galleries);
  const representativeImages = sergeyPlaceImages(raw.representative_galleries);
  const cardImages = unique([...representativeImages, ...images]);
  const city = cityById.get(Number(record(raw.location).city));
  if (raw.active !== true || raw.id !== supplierId || !name || !text(city?.title)) {
    throw new Error("invalid_sergey_place");
  }
  if (!images.length) throw new Error("sergey_place_missing_media");
  const area = areaById.get(Number(city?.area)) || "";
  const rooms = Array.isArray(raw.rooms) ? raw.rooms.map(record) : [];
  const sharedAmenities = sergeyAmenitySearchLabels(raw.shared_amenities, amenityIndex);
  const roomAmenityFilters = rooms.flatMap((room) => sergeyAmenitySearchLabels(room.amenities, amenityIndex));
  const roomFeatures = unique(rooms.flatMap((room) => {
    const spaces = Array.isArray(room.spaces) ? room.spaces : [];
    return spaces.flatMap((space) => {
      const items = record(space).features;
      return Array.isArray(items) ? items.map((feature) => text(record(feature).description)) : [];
    });
  }));
  const searchableFeatures = unique([...sharedAmenities, ...roomAmenityFilters, ...roomFeatures]);
  // Public property facts are scoped to the property. Room-only amenities
  // remain attached to their room (and searchable via searchFilterIds), but
  // must never be presented as if every unit at the property has them.
  const visibleFeatures = unique(sergeyAmenityLabels(raw.shared_amenities, amenityIndex));
  const highlights = Array.isArray(raw.highlights) ? raw.highlights.filter((item): item is string => typeof item === "string") : [];
  const units = rooms.reduce((total, room) => total + (positive(room.roomCount) || 1), 0);
  const bedrooms = rooms.reduce((total, room) => total + positive(room.bedrooms) * (positive(room.roomCount) || 1), 0);
  const guests = rooms.length ? Math.max(...rooms.map((room) => positive(room.maxGuests))) : 0;
  const reviews = record(raw.reviews);
  const score = typeof reviews.score === "number" && reviews.score > 0 ? reviews.score : undefined;
  const reviewCount = positive(reviews.count) || undefined;
  const contact = record(raw.contact);
  const phone = supplierContactNumber(contact.phone);
  const whatsapp = supplierContactNumber(contact.whatsapp);
  const previewText = plainText(raw.preview_text);
  const slug = `${world === "vacations" ? "vacation" : "event"}-${supplierId}`;
  const policy = record(raw.policy);
  const detail = includeDetail ? {
    images,
    galleryGroups: sergeyPlaceGalleryGroups(raw.galleries),
    features: sergeyAmenityLabels(raw.shared_amenities, amenityIndex),
    featureGroups: sergeyAmenityGroups(raw.shared_amenities, amenityIndex),
    summary: supplierDisplayDescription({ description: plainText(raw.summary), name, location: text(city?.title), area }),
    ...(previewText ? { previewText } : {}),
    policy: { checkIn: text(policy.checkIn), checkOut: text(policy.checkOut),
      checkOutSat: text(policy.checkOutSat), remarks: plainText(policy.remarks) },
    rooms: rooms.map((room) => {
      const roomName = text(room.roomName);
      const spaces = Array.isArray(room.spaces) ? room.spaces : [];
      return {
        id: positive(room.roomID),
        name: roomName || "יחידת אירוח",
        quantity: positive(room.roomCount) || 1,
        guests: positive(room.maxGuests),
        maxAdults: positive(room.maxAdults),
        maxKids: positive(room.maxKids),
        showKidsAndAdults: room.showKidsAndAdults === 1 || room.showKidsAndAdults === true,
        basisGuests: positive(room.basisGuests),
        roomType: sergeyRoomType(room.roomType, amenityIndex),
        bedrooms: positive(room.bedrooms),
        builtArea: positive(room.roomSize) || undefined,
        totalArea: positive(room.totalSize) || undefined,
        area: positive(room.roomSize) || undefined,
        features: unique([...sergeyAmenityLabels(room.amenities, amenityIndex), ...spaces.flatMap((space) => {
          const values = record(space).features;
          return Array.isArray(values) ? values.map((value) => text(record(value).description)) : [];
        })]),
        featureGroups: [...sergeyAmenityGroups(room.amenities, amenityIndex), ...sergeyRoomFeatureGroups(room)],
        images: positive(room.roomID) ? sergeyRoomImages(room, raw.galleries) : [],
        galleryGroups: sergeyPlaceGalleryGroups(room.galleries),
      };
    }),
    reviews: (Array.isArray(reviews.list) ? reviews.list : []).map(record)
      .filter((review) => positive(review.id) && (typeof review.text === "string" || typeof review.score === "number"))
      .map((review) => ({
        id: positive(review.id), author: text(review.author) || "אורח", title: text(review.title),
        text: text(review.text), date: review.added || "", score: typeof review.score === "number" ? review.score : undefined,
        response: text(review.response),
        pictureFiles: Array.isArray(review.pictures) ? review.pictures.filter((value): value is string =>
          typeof value === "string" && /^[a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp)$/i.test(value)) : [],
      })),
    sourceUrl: raw.page_url,
  } : undefined;
  const vacationTypes = world === "vacations" ? accommodationTypes(name, rooms, highlights, searchableFeatures, amenityIndex) : [];
  const eventTypes = world === "events" ? unique(rooms.map((room) => sergeyRoomType(room.roomType, amenityIndex))) : [];
  const summary = {
    supplierId,
    world,
    ...startingPriceFields(raw),
    onlineAvailability: raw.has_availability === true,
    onlinePrices: raw.has_prices === true,
    sourceUrl: raw.page_url,
    slug,
    name,
    location: text(city?.title),
    area,
    type: world === "vacations"
      ? vacationTypes[0]
      : eventTypes[0] || "מקום לאירועים",
    types: world === "vacations" ? vacationTypes : eventTypes,
    units,
    ...(bedrooms ? { bedrooms } : {}),
    ...(world === "vacations" ? { maxUnitBedrooms: Math.max(0, ...rooms.map((room) => positive(room.bedrooms))) } : {}),
    guests,
    capacityScope: "unit",
    image: cardImages[0],
    images: cardImages,
    description: text(record(raw.meta).description),
    features: unique([...highlights, ...visibleFeatures]).slice(0, 24),
    searchFilterIds: [...new Set([
      ...filterIdsFromSupplierAmenityIds([
        ...(Array.isArray(raw.shared_amenities) ? raw.shared_amenities : []),
        ...rooms.flatMap((room) => Array.isArray(room.amenities) ? room.amenities : []),
        ...rooms.flatMap((room) => (Array.isArray(room.spaces) ? room.spaces : []).flatMap((space) =>
          Array.isArray(record(space).features) ? record(space).features as unknown[] : [])),
      ], amenityIndex),
      ...vacationSearchFilterIdsFromText(searchableFeatures),
    ])],
    ...(world === "vacations" && highlights.length ? { highlights: highlights.slice(0, 5).map((label) => ({ label, icon: "default" })) } : {}),
    audiences: [],
    badges: [],
    ...(previewText ? { previewText } : {}),
    ...coordinates(raw.gps),
    scenario: units > 1 ? "multi" : "single",
    ...(score ? { score } : {}),
    ...(reviewCount ? { reviews: reviewCount } : {}),
    ...(phone || whatsapp ? { contact: { ...(phone ? { phone } : {}), ...(whatsapp ? { whatsapp } : {}) } } : {}),
    ...(world === "events" ? { eventTypes: [] } : {}),
  };
  if (!publicCatalogEntryAllowed(summary)) throw new Error("supplier_fixture_not_public");
  return { supplierId, summary, detail };
}

export const SERGEY_DETAIL_REFRESH_LIMIT = 24;

export function createSergeyPublicCatalogClient(options: { apiKey: string; fetchImpl?: typeof fetch; now?: () => Date;
  detailRefreshLimit?: number; forceDetailRefresh?:boolean; retainUnprovedDetails?:boolean; inspectionSupplierId?:number; onlyInspectedDetail?:boolean }) {
  const apiKey = options.apiKey.trim();
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || (() => new Date());
  const detailRefreshLimit = Number.isSafeInteger(options.detailRefreshLimit)
    ? Math.max(0, Math.min(48, options.detailRefreshLimit as number)) : SERGEY_DETAIL_REFRESH_LIMIT;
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
    async fetchCandidate(world: World, previousEntries: SupplierCatalogEntry[] = []) {
      const [locations, list, types] = await Promise.all([get("/locations"), get(`/${world}`), get(`/${world}/types`)]);
      if (!Array.isArray(locations.cities) || !Array.isArray(locations.areas) || !Array.isArray(list.places)) {
        throw new Error("invalid_sergey_catalog");
      }
      const cities = new Map(locations.cities.map((value) => [Number(record(value).id), record(value)]));
      const areas = new Map(locations.areas.map((value) => [Number(record(value).id), text(record(value).title)]));
      const amenityIndex = buildSergeyAmenityIndex(types);
      const allActive = list.places.map(record).filter((place) => place.active === true);
      const allIds = allActive.map((place) => positive(place.siteID));
      if (!allActive.length || allIds.some((id) => !id) || new Set(allIds).size !== allIds.length) {
        throw new Error("invalid_sergey_catalog");
      }
      // The list supplies authoritative card fields and room IDs, but a
      // targeted pull must never normalize or fetch details for its siblings.
      const active = options.onlyInspectedDetail
        ? allActive.filter(place => positive(place.siteID) === options.inspectionSupplierId) : allActive;
      const ids = active === allActive ? allIds : active.map(place => positive(place.siteID));
      const entries = new Array<SupplierCatalogEntry | null>(active.length);
      function inspectSharedAmenities(value: unknown) {
        if (!Array.isArray(value)) return { received: null, hidden: 0, unresolved: 0, features: [] as string[] };
        return {
          received: value.length,
          hidden: value.filter(amenity => record(amenity).shown === false).length,
          unresolved: value.filter(amenity => record(amenity).shown !== false && !sergeyAmenityLabels([amenity], amenityIndex).length).length,
          features: sergeyAmenityLabels(value, amenityIndex),
        };
      }
      let eventAmenityShape: {
        keys: string[];
        otherFields: Record<string, string>;
        units: { id: number; labels: number; spaces: number }[];
      } | undefined;
      let sharedAmenityEvidence: { detail: ReturnType<typeof inspectSharedAmenities>; list: ReturnType<typeof inspectSharedAmenities> } | undefined;
      let unitAmenityEvidence: { id: number; amenityLabels: number; spaceLabels: number }[] | undefined;
      const excludedMediaIds: number[] = [];
      const deferredDetailIds: number[] = [];
      const detailProofIssues: Array<{supplierId:number;code:string}> = [];
      const previous = new Map(previousEntries.map((entry) => [entry.supplierId, entry]));
      const existingIndexes = ids.map((id, index) => previous.has(id) ? index : -1).filter((index) => index >= 0);
      if(options.inspectionSupplierId!==undefined&&(!Number.isSafeInteger(options.inspectionSupplierId)||options.retainUnprovedDetails!==false||!previous.has(options.inspectionSupplierId)||!ids.includes(options.inspectionSupplierId)))throw new Error('invalid_supplier_inspection');
      if(options.onlyInspectedDetail&&options.inspectionSupplierId===undefined)throw new Error('invalid_supplier_inspection');
      const changedRoomIds = existingIndexes.filter(index => {
        const incoming = active[index].rooms, accepted = record(previous.get(ids[index])?.detail).rooms;
        if (!Array.isArray(incoming) || !Array.isArray(accepted)) return false;
        const nextIds = incoming.map(room => positive(record(room).roomID)), oldIds = accepted.map(room => positive(record(room).id));
        return nextIds.every(Boolean) && new Set(nextIds).size === nextIds.length && (nextIds.length !== oldIds.length || nextIds.some(id => !oldIds.includes(id)));
      }).map(index => ids[index]);
      const priorityIds = selectDetailRefreshIds(previousEntries, changedRoomIds, detailRefreshLimit, now(), { force: true });
      const refreshIds=new Set(options.inspectionSupplierId!==undefined?[options.inspectionSupplierId]:[...priorityIds,...selectDetailRefreshIds(previousEntries,existingIndexes.map(index=>ids[index]).filter(id=>!priorityIds.includes(id)),detailRefreshLimit-priorityIds.length,now(),{force:options.forceDetailRefresh===true})]);
      const refreshIndexes = new Set(existingIndexes.filter(index=>refreshIds.has(ids[index])));
      const detailIndexes = active.map((_place, index) => index)
        .filter((index) => options.onlyInspectedDetail ? ids[index]===options.inspectionSupplierId : !previous.has(ids[index]) || !previous.get(ids[index])?.detail || refreshIndexes.has(index));
      for (let index = 0; index < active.length; index += 1) {
        const old = previous.get(ids[index]);
        if(options.onlyInspectedDetail&&!detailIndexes.includes(index)){entries[index]=old||null;continue;}
        if (!old || detailIndexes.includes(index)) continue;
        try {
          const listPlace = active[index];
          const location = record(listPlace.location);
          const normalized = normalizePlace(world, ids[index], {
            ...listPlace,
            id: ids[index], name: listPlace.siteName, location: { city: location.cityID },
            summary: record(old.detail).summary || "", meta: { description: record(old.summary).description || "" },
            has_prices: record(old.summary).onlinePrices === true,
          }, cities, areas, amenityIndex, false);
          const previewImages = unique([
            ...(Array.isArray(record(normalized.summary).images) ? record(normalized.summary).images as string[] : []),
            ...sergeyPlaceImages([{ pictures: record(old.detail).images }]),
          ]);
          entries[index] = { supplierId: ids[index], summary: {
            ...record(old.summary),
            ...record(normalized.summary),
            image: previewImages[0], images: previewImages,
            description: record(old.summary).description || record(normalized.summary).description,
            ...("highlights" in record(old.summary) ? { highlights: record(old.summary).highlights } : {}),
          }, detail: old.detail };
          if(Object.hasOwn(listPlace,'preview_text')&&!plainText(listPlace.preview_text))delete (entries[index]!.summary as Record<string,unknown>).previewText;
        } catch {
          // A list-card omission must not erase a previously accepted detail page.
          entries[index] = old;
        }
      }
      let cursor = 0;
      async function worker() {
        while (cursor < detailIndexes.length) {
          const index = detailIndexes[cursor++];
          const id = ids[index];
          try {
            const detail = await get(`/${world}/${id}`);
            if (options.onlyInspectedDetail && id === options.inspectionSupplierId && detail.id === id && detail.active === true) {
              sharedAmenityEvidence = { detail: inspectSharedAmenities(detail.shared_amenities), list: inspectSharedAmenities(active[index].shared_amenities) };
              unitAmenityEvidence = (Array.isArray(detail.rooms) ? detail.rooms : []).map(record).flatMap(room => {
                const roomId = positive(room.roomID);
                if (!roomId) return [];
                return [{
                  id: roomId,
                  amenityLabels: sergeyAmenityLabels(room.amenities, amenityIndex).length,
                  spaceLabels: sergeyRoomFeatureGroups(room).reduce((total, group) => total + group.items.length, 0),
                }];
              });
              if (world === "events") {
                const keys = Object.keys(detail).filter(key => /^[a-z][a-z0-9_]{0,63}$/i.test(key));
                const otherFields = Object.fromEntries(keys.filter(key => /amenit|facilit|feature|accessor|property|config/i.test(key) && key !== "shared_amenities")
                  .map(key => [key, Array.isArray(detail[key]) ? `array (${detail[key].length})` : detail[key] === null ? "null" : typeof detail[key]]));
                const units = (Array.isArray(detail.rooms) ? detail.rooms : []).map(record).map(room => ({
                  id: positive(room.roomID),
                  labels: sergeyAmenityLabels(room.amenities, amenityIndex).length,
                  spaces: Array.isArray(room.spaces) ? room.spaces.length : 0,
                }));
                eventAmenityShape = { keys, otherFields, units };
              }
            }
            // Seasonal starting prices belong to the list contract. Preserve
            // them in the accepted summary even when the detail response does
            // not repeat them, so future catalog syncs cannot erase the
            // undated browse price.
            entries[index] = normalizePlace(world, id, {
              ...detail,
              // The list response is the supplier's card contract. Its
              // gallery order identifies the representative media, while the
              // detail response remains authoritative for the complete,
              // topic-grouped gallery on the place page.
              representative_galleries: active[index].galleries,
              // The list is the authoritative card contract and may be
              // deployed ahead of a cached detail payload. It also carries
              // an explicit null when the supplier removes the sentence.
              preview_text: Object.hasOwn(active[index], "preview_text")
                ? active[index].preview_text : detail.preview_text,
              has_availability: active[index].has_availability,
              ...startingPriceFields(active[index]),
            }, cities, areas, amenityIndex);
            if (typeof detail.api_version === "number" && detail.api_version >= 1.1) await assertGallerySourceProjection(world, id, detail, entries[index], active[index]);
            const detailProof = await proveSupplierDetail(detail, active[index], entries[index], now());
            if (detailProof) {
              const stamped=stampDetailRefresh(entries[index]!,now(),{verified:true});
              stamped.detailProof={...detailProof,normalizedFingerprint:await supplierEntryFingerprint(stamped)};
              entries[index]=stamped;
            } else if(previous.has(id)) {
              deferredDetailIds.push(id);
              detailProofIssues.push({supplierId:id,code:supplierDetailProofIssue(detail,active[index],now())||'normalized_entry_schema'});
              const prior=previous.get(id)!;
              const incomingEntry=entries[index]!;
              const recovered = await recoverSupplierRoomAmenities(detail, active[index], incomingEntry, prior, now(), {
                recoverMissingAmenityArrays: world === "events",
                projectAmenities: amenities => ({
                  features: sergeyAmenityLabels(amenities, amenityIndex),
                  featureGroups: sergeyAmenityGroups(amenities, amenityIndex),
                }),
              });
              if (recovered?.detailProof) {
                const stamped = stampDetailRefresh(recovered, now(), { verified: false });
                stamped.detailProof = { ...recovered.detailProof, normalizedFingerprint: await supplierEntryFingerprint(stamped) };
                entries[index] = stamped;
                continue;
              }
              const priorDetail=record(prior.detail);
              const incomingDetail=record(incomingEntry.detail);
              const priorRooms=Array.isArray(priorDetail.rooms)?priorDetail.rooms.map(record):[];
              const nextRooms=Array.isArray(incomingDetail.rooms)?incomingDetail.rooms.map(record):[];
              const priorIds=priorRooms.map(room=>positive(room.id)), nextIds=nextRooms.map(room=>positive(room.id));
              const mediaComposite=structuredClone(prior) as SupplierCatalogEntry;
              const normalizedDetail=incomingDetail, normalizedSummary=record(incomingEntry.summary);
              mediaComposite.summary={...record(prior.summary)};
              for(const key of ['image','images','previewText'] as const)if(Object.hasOwn(normalizedSummary,key))(mediaComposite.summary as Record<string,unknown>)[key]=normalizedSummary[key];else if(key==='previewText'&&Object.hasOwn(active[index],'preview_text'))delete (mediaComposite.summary as Record<string,unknown>)[key];
              mediaComposite.detail={...record(prior.detail)};
              for(const key of ['images','galleryGroups'] as const)if(Object.hasOwn(normalizedDetail,key))(mediaComposite.detail as Record<string,unknown>)[key]=normalizedDetail[key];
              if(priorIds.length===nextIds.length&&priorIds.every(roomId=>roomId&&nextIds.includes(roomId))){
                const byId=new Map(nextRooms.map((room)=>[positive(room.id),room]));
                const rooms=priorRooms.map((room)=>{const next=byId.get(positive(room.id)!);return {...room,...(next?.images!==undefined?{images:next.images}:{}),...(next?.galleryGroups!==undefined?{galleryGroups:next.galleryGroups}:{})};});
                (mediaComposite.detail as Record<string,unknown>).rooms=rooms;
                const mediaProof=await proveSupplierMediaDetail(detail,active[index],mediaComposite,prior,now());
                if(mediaProof){const stamped=stampDetailRefresh(mediaComposite,now(),{verified:false});const stampedDetail=record(stamped.detail);stamped.detail={...stampedDetail,_viiCatalog:{...record(stampedDetail._viiCatalog),mediaCheckedAt:now().toISOString()}};stamped.detailProof={...mediaProof,normalizedFingerprint:await supplierEntryFingerprint(stamped)};entries[index]=stamped;continue;}
              }
              if(options.retainUnprovedDetails===false)continue;
              // A partial refresh cannot erase facts or hold the whole world
              // hostage. Retain this accepted place and retry it after backoff.
              const retained=stampDetailRefresh(previous.get(id)!,now(),{verified:false});
              if(Object.hasOwn(active[index],'preview_text')) {
                const summary={...record(retained.summary)},preview=plainText(active[index].preview_text);
                if(preview)summary.previewText=preview;else delete summary.previewText;
                retained.summary=summary;
              }
              entries[index]=retained;
            }
          } catch (error) {
            if (error instanceof Error && ["sergey_place_missing_media", "supplier_fixture_not_public"].includes(error.message)) {
              entries[index] = previous.has(id)?stampDetailRefresh(previous.get(id)!,now(),{verified:false}):null;
              excludedMediaIds.push(id);
            } else if (previous.has(id)) {
              entries[index] = stampDetailRefresh(previous.get(id)!,now(),{verified:false});deferredDetailIds.push(id);
              console.warn("VII supplier detail refresh retained previous entry", { world, siteID: id,
                code: error instanceof Error && /^[a-z_]{3,100}$/.test(error.message) ? error.message : "supplier_detail_refresh_failed" });
            } else if (error instanceof Error && ["sergey_transport_error", "sergey_provider_error"].includes(error.message)) {
              // A single new place must not make hundreds of already accepted
              // places disappear. It remains unpublished until a later bounded
              // detail refresh succeeds.
              entries[index] = null;
              console.warn("VII new supplier place deferred after detail failure", { world, siteID: id,
                code: error instanceof Error && /^[a-z_]{3,100}$/.test(error.message) ? error.message : "supplier_detail_refresh_failed" });
            } else throw error;
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, detailIndexes.length) }, worker));
      if (entries.some((entry) => entry === undefined)) throw new Error("invalid_sergey_catalog");
      if (excludedMediaIds.length) console.warn("VII supplier places withheld without media", { world, siteIDs: excludedMediaIds.sort((a, b) => a - b) });
      const inactiveIds = list.places.map(record).filter((place) => place.active === false).map((place) => positive(place.siteID)).filter((id): id is number => Boolean(id));
      const unknownActivityIds = list.places.map(record).filter((place) => place.active !== true && place.active !== false).map((place) => positive(place.siteID)).filter((id): id is number => Boolean(id));
      const previousIds = new Set(previousEntries.map((entry) => entry.supplierId));
      const previousInactiveIds = inactiveIds.filter((id) => previousIds.has(id));
      const previousUnknownActivityIds = unknownActivityIds.filter((id) => previousIds.has(id));
      return { fetchedAt: now().toISOString(), entries: entries.filter((entry): entry is SupplierCatalogEntry => entry !== null),
        deferredDetailIds:deferredDetailIds.slice(0,100),deferredDetailIdsTruncated:deferredDetailIds.length>100,
        detailProofIssues:detailProofIssues.slice(0,100),
        ...(sharedAmenityEvidence ? { sharedAmenityEvidence } : {}),
        ...(unitAmenityEvidence ? { unitAmenityEvidence } : {}),
        ...(eventAmenityShape ? { eventAmenityShape } : {}),
        sourceInventory: { listedCount: list.places.length, activeCount: allActive.length,
          inactiveIds: inactiveIds.slice(0, 100), inactiveIdsTruncated: inactiveIds.length > 100,
          unknownActivityIds: unknownActivityIds.slice(0, 100), unknownActivityIdsTruncated: unknownActivityIds.length > 100,
          previousInactiveIds: previousInactiveIds.slice(0, 100), previousInactiveIdsTruncated: previousInactiveIds.length > 100,
          previousUnknownActivityIds: previousUnknownActivityIds.slice(0, 100), previousUnknownActivityIdsTruncated: previousUnknownActivityIds.length > 100 } };
    },
  };
}
