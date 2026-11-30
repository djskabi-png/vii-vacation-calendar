import type { EventPlace, ListingFeatureGroup, StayOption } from "../data/site-data";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail";
import legacyVenueAmenities from "../data/legacy-event-venue-amenities.json" with { type: "json" };

export function eventLegacyVenueAmenities(slug: string, detail: Pick<SupplierPlaceDetail, "sourceUrl" | "features" | "featureGroups" | "sharedAmenityFallbackBlocked">) {
  if (detail.sharedAmenityFallbackBlocked || detail.features?.length || nonEmptyGroups(detail.featureGroups).length) return undefined;
  const entry = (legacyVenueAmenities.entries as Record<string, { source: string; groups: ListingFeatureGroup[] }>)[slug];
  return entry?.source === detail.sourceUrl ? entry : undefined;
}

function nonEmptyGroups(groups: ListingFeatureGroup[] | undefined) {
  return (groups || []).filter((group) => group.title.trim() && group.items.length);
}

function isGeneralEventAlbum(title: string) {
  return /^(?:כללי(?:ת)?|גלרי(?:ה|ית) כללי(?:ת)?|general(?: gallery)?)$/iu.test(title.trim().replace(/\s+/g, " "));
}

export function eventGalleryCover(base: Pick<EventPlace, "image" | "images" | "galleryGroups">, detail?: Pick<SupplierPlaceDetail, "images" | "galleryGroups"> | null) {
  const groups = detail?.galleryGroups?.length ? detail.galleryGroups : base.galleryGroups;
  return groups?.find(group => isGeneralEventAlbum(group.title) && group.images.some(Boolean))?.images.find(Boolean)
    || detail?.images?.find(Boolean)
    || base.images.find(Boolean)
    || base.image;
}

export function eventFeatureGroups(detail: SupplierPlaceDetail): ListingFeatureGroup[] {
  // Only shared supplier amenities belong to the venue. Room/space groups are
  // rendered inside their owning room and must never be promoted to the place.
  const source = nonEmptyGroups(detail.featureGroups);
  const merged = new Map<string, string[]>();
  for (const group of source) {
    const current = merged.get(group.title) || [];
    merged.set(group.title, [...new Set([...current, ...group.items])]);
  }
  return [...merged].map(([title, items]) => ({ title, items }));
}

export function eventRoomOptions(detail: SupplierPlaceDetail): StayOption[] {
  return detail.rooms.map((room) => ({
    ...(room.id ? { supplierRoomID: room.id } : {}),
    name: room.name,
    quantity: room.quantity,
    guests: room.guests,
    maxAdults: room.maxAdults,
    maxKids: room.maxKids,
    showKidsAndAdults: room.showKidsAndAdults,
    basisGuests: room.basisGuests,
    roomType: room.roomType,
    bedrooms: room.bedrooms,
    builtArea: room.builtArea,
    totalArea: room.totalArea,
    area: room.area,
    image: room.images?.[0] || "",
    images: room.images || [],
    features: room.features,
    featureGroups: room.featureGroups,
  }));
}

export function projectEventGallery(base: EventPlace, detail?: Pick<SupplierPlaceDetail, "images" | "galleryGroups"> | null): EventPlace {
  const image = eventGalleryCover(base, detail);
  const sourceGroups = detail?.galleryGroups?.length ? detail.galleryGroups : base.galleryGroups;
  const galleryGroups = sourceGroups && [...sourceGroups].sort((left, right) =>
    Number(isGeneralEventAlbum(right.title)) - Number(isGeneralEventAlbum(left.title)));
  const images = [...new Set([image, ...(galleryGroups?.flatMap(group => group.images) || []), ...(detail?.images || []), ...base.images].filter(Boolean))];
  return { ...base, image, images, galleryGroups };
}

export function projectEventPlaceDetail(base: EventPlace, detail?: SupplierPlaceDetail): EventPlace {
  const gallery = projectEventGallery(base, detail);
  if (!detail) return gallery;
  const legacyVenue = eventLegacyVenueAmenities(base.slug, detail);
  const featureGroups = legacyVenue?.groups || eventFeatureGroups(detail);
  const supplierFeatures = [...new Set([...(detail.features || []), ...featureGroups.flatMap((group) => group.items)])];
  // Explicit empty shared categories are authoritative. The compact legacy
  // summary can mix venue and space facts and is only a missing-data fallback.
  const hasSupplierPropertyAmenities = Boolean(legacyVenue || detail.sharedAmenityFallbackBlocked || Array.isArray(detail.featureGroups) || Array.isArray(detail.features));
  const roomOptions = eventRoomOptions(detail);
  return {
    ...gallery,
    name: detail.name || base.name,
    location: detail.location || base.location,
    area: detail.area || base.area,
    lat: detail.lat ?? base.lat,
    lng: detail.lng ?? base.lng,
    guests: detail.guests || base.guests,
    units: detail.units || base.units,
    contact: {
      ...base.contact,
      ...(detail.phone ? { phone: detail.phone } : {}),
      ...(detail.whatsapp ? { whatsapp: detail.whatsapp } : {}),
    },
    description: detail.summary || base.description,
    roomOptions: roomOptions.length ? roomOptions : base.roomOptions,
    featureGroups: hasSupplierPropertyAmenities ? featureGroups : base.featureGroups,
    features: hasSupplierPropertyAmenities ? supplierFeatures : base.features,
    highlights: detail.highlights?.length ? detail.highlights.map((label) => ({ label, icon: "default" as const })) : base.highlights,
  };
}
