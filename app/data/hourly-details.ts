import type { DiscoveryItem } from "./world-data";
import hourlyCatalog from "./sergey-hourly-catalog.json" with { type: "json" };
import legacyAmenities from "./legacy-hourly-amenities.json" with { type: "json" };
import legacyRoomOrder from "./legacy-hourly-room-order.json" with { type: "json" };
import { hourlyEntryMode, type HourlyEntryMode } from "../lib/hourly-entry.ts";

export type HourlyDetails = {
  about: string[];
  galleryImages: string[];
  stayOptions: { title: string; description: string; images?: string[]; roomId?: number; amenities: string[]; amenityGroups: HourlyAmenityGroup[] }[];
  rates: { duration: string; price: string }[];
  amenities: string[];
  amenityGroups: HourlyAmenityGroup[];
  entryDisclosure?: { label: string; question: string; answer: string };
  arrivalNotes: string[];
  faq: { question: string; answer: string }[];
};

type HourlyAmenityGroup = { title: string; items: string[] };

function entryDisclosure(mode: HourlyEntryMode | undefined) {
  if (mode === "no-meeting") return {
    label: "כניסה דיסקרטית ללא מפגש",
    question: "האם הכניסה למקום היא ללא מפגש?",
    answer: "כן. לפי המידע שנמסר על ידי המקום, הכניסה דיסקרטית וללא מפגש.",
  };
  if (mode === "with-meeting") return {
    label: "כניסה דיסקרטית עם מפגש",
    question: "האם הכניסה למקום כוללת מפגש?",
    answer: "כן. לפי המידע שנמסר על ידי המקום, הכניסה דיסקרטית וכוללת מפגש עם נציג המקום.",
  };
  return undefined;
}

type HourlyPlace = (typeof hourlyCatalog.places)[number];

function sourcePlace(itemId: string, suppliedPlace?: HourlyPlace) {
  return suppliedPlace || hourlyCatalog.places.find((place) => place.id === itemId);
}

export function verifiedHourlyPrice(itemId: string, duration: string): number | undefined {
  const prices = sourcePlace(itemId)?.rooms.flatMap((room) => room.rates
    .filter((rate) => rate.duration === duration)
    .flatMap((rate) => [rate.weekday, rate.weekend])
    .filter((price): price is number => typeof price === "number" && price > 0)) || [];
  return prices.length ? Math.min(...prices) : undefined;
}

export function getHourlyDetails(item: DiscoveryItem, suppliedPlace?: HourlyPlace): HourlyDetails {
  const place = sourcePlace(item.id, suppliedPlace);
  const generalGallery = place?.galleryGroups?.filter(group => /^(?:כללי(?:ת)?|גלרי(?:ה|ית) כללי(?:ת)?)$/u.test(group.title.trim()))
    .flatMap(group => group.images) || [];
  const placeImages = place?.images?.length ? place.images : item.images?.length ? item.images : item.image ? [item.image] : [];
  const disclosure = entryDisclosure(hourlyEntryMode([
    place?.description,
    item.description,
    ...item.features,
    ...(place?.rooms.flatMap((room) => room.features) || []),
  ]));
  const rooms = place?.rooms || [];
  // The public supplier projection has no display positions. Reuse the verified
  // legacy sequence by room ID and retain catalog order for any unmatched rooms.
  const publishedOrder = (legacyRoomOrder as Record<string, number[]>)[item.id] || [];
  const positions = new Map(publishedOrder.map((id, index) => [id, index]));
  const displayRooms = positions.size
    ? [...rooms].sort((left, right) =>
      (positions.get(left.id) ?? positions.size) - (positions.get(right.id) ?? positions.size))
    : rooms;
  const rates = displayRooms.flatMap((room) => room.rates.flatMap((rate) => [
    ...(rate.weekday ? [{ duration: `${room.name || "חדר"} · ${rate.duration} · יום חול`, price: `₪ ${rate.weekday}` }] : []),
    ...(rate.weekend ? [{ duration: `${room.name || "חדר"} · ${rate.duration} · סוף שבוע`, price: `₪ ${rate.weekend}` }] : []),
  ]));
  const sharedAmenities: string[] = place?.features || [];
  const sharedGroups = place?.featureGroups || [];
  // This snapshot is only used when the supplier projection has no shared
  // amenities. Each legacy row was matched to the same place by its photos.
  const legacyGroups = !sharedGroups.length && !sharedAmenities.length
    ? (legacyAmenities as Record<string, HourlyAmenityGroup[]>)[item.id] : undefined;
  const commonRoomAmenities = (rooms[0]?.features || []).filter(amenity =>
    !sharedAmenities.includes(amenity) && rooms.every(room => room.features.includes(amenity)),
  );
  return {
    about: [item.description],
    galleryImages: [...new Set(generalGallery.length ? generalGallery : placeImages)],
    stayOptions: displayRooms.map((room) => ({
      title: room.name || "יחידת אירוח",
      ...(Number.isSafeInteger(room.id) && room.id > 0 ? { roomId: room.id } : {}),
      ...(Array.isArray((room as { images?: unknown }).images) && (room as { images?: unknown[] }).images!.length ? { images: (room as unknown as { images: string[] }).images } : {}),
      description: [
        room.count ? `${room.count} יחידות` : "",
        room.maxGuests ? `עד ${room.maxGuests} אורחים ביחידה` : "",
      ].filter(Boolean).join(" · ") || "לפרטי החדר ולתיאום שהייה, פנו למקום.",
      amenities: room.features || [],
      amenityGroups: room.featureGroups || [],
    })),
    rates,
    amenities: sharedAmenities,
    amenityGroups: legacyGroups || [
      ...sharedGroups,
      ...(commonRoomAmenities.length ? [{ title: "בכל החדרים", items: commonRoomAmenities }] : []),
    ],
    entryDisclosure: disclosure,
    arrivalNotes: [
      "לתיאום השהייה, מאשרים עם המקום את התאריך, השעה, משך האירוח והמחיר.",
      ...(disclosure ? [disclosure.label] : []),
    ],
    faq: [
      ...(disclosure ? [{ question: disclosure.question, answer: disclosure.answer }] : []),
      { question: "איך יודעים אם החדר פנוי?", answer: "מתקשרים למקום ומאשרים את התאריך, השעה, משך השהייה והחדר הרצוי." },
      { question: "האם המחיר שמוצג הוא סופי?", answer: "המחירים המוצגים הם מחירי בסיס. המקום מאשר בשיחה את המחיר הסופי לשעה ולחדר המבוקשים." },
    ],
  };
}
