import type { EventPlace, ListingFeatureGroup, StayOption } from "../data/site-data";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail";

function nonEmptyGroups(groups: ListingFeatureGroup[] | undefined) {
  return (groups || []).filter((group) => group.title.trim() && group.items.length);
}

function isGeneralEventAlbum(title: string) {
  return /^(?:כללי(?:ת)?|גלרי(?:ה|ית) כללי(?:ת)?|general(?: gallery)?)$/iu.test(title.trim().replace(/\s+/g, " "));
}

export function eventGalleryCover(base: Pick<EventPlace, "image" | "images" | "galleryGroups">, detail?: Pick<SupplierPlaceDetail, "images" | "galleryGroups"> | null) {
  const gallery = acceptedEventGallery(detail) ?? base;
  const groups = gallery.galleryGroups;
  return groups?.find(group => isGeneralEventAlbum(group.title) && group.images.some(Boolean))?.images.find(Boolean)
    || gallery.images?.find(Boolean)
    || groups?.find(group => group.images.some(Boolean))?.images.find(Boolean)
    || base.image;
}

function acceptedEventGallery(detail?: Pick<SupplierPlaceDetail, "images" | "galleryGroups"> | null) {
  return detail && (detail.images?.some(Boolean) || detail.galleryGroups?.some(group => group.images.some(Boolean))) ? detail : null;
}

export function eventFeatureGroups(detail: Pick<SupplierPlaceDetail, "featureGroups">): ListingFeatureGroup[] {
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

export function eventVenueAmenities(detail?: Pick<SupplierPlaceDetail, "features" | "featureGroups"> | null) {
  const featureGroups = detail ? eventFeatureGroups(detail) : [];
  const features = [...new Set([...(detail?.features || []), ...featureGroups.flatMap(group => group.items)])];
  return { featureGroups, features };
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
  // A current gallery replaces the bundled generation. Appending old photos
  // after the current album can resurrect files the supplier has replaced.
  const gallery = acceptedEventGallery(detail) ?? base;
  const sourceGroups = gallery.galleryGroups;
  const galleryGroups = sourceGroups && [...sourceGroups].sort((left, right) =>
    Number(isGeneralEventAlbum(right.title)) - Number(isGeneralEventAlbum(left.title)));
  const images = [...new Set([image, ...(galleryGroups?.flatMap(group => group.images) || []), ...(gallery.images || [])].filter(Boolean))];
  return { ...base, image, images, galleryGroups };
}

export function projectEventPlaceDetail(base: EventPlace, detail?: SupplierPlaceDetail): EventPlace {
  const gallery = projectEventGallery(base, detail);
  // The compact result summary can include highlights and unit facts. Only
  // the supplier's property-scoped detail may populate the venue amenities.
  const amenities = eventVenueAmenities(detail);
  if (!detail) return { ...gallery, ...amenities };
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
    ...amenities,
    highlights: detail.highlights?.length ? detail.highlights.map((label) => ({ label, icon: "default" as const })) : base.highlights,
  };
}
