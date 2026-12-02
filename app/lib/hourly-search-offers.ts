import { normalizedAmenityLabel } from "./supplier-amenity-filters.ts";

export const hourlyFeatureFilters = [
  { id: "parking", label: "חניה", sourceLabels: ["חניה", "חניה פרטית", "חניה חינם", "חניה צמודה"] },
  { id: "independent", label: "כניסה עצמאית", sourceLabels: ["כניסה עצמאית", "כניסה עצמית", "כניסה ללא מפגש", "הגעה ללא מפגש"] },
  { id: "jacuzzi", label: "ג׳קוזי", sourceLabels: ["ג׳קוזי", "ג׳קוזי זוגי", "ג׳קוזי זוגי מפנק", "ג׳קוזי גדול", "ג׳קוזי פרטי", "ג׳קוזי ספא"] },
  { id: "pool", label: "בריכה", sourceLabels: ["בריכה", "בריכת שחייה", "בריכה פרטית", "בריכה מחוממת", "בריכה מקורה", "בריכה חיצונית", "בריכה מחוממת ומקורה"] },
] as const;

type HourlyFeatureId = typeof hourlyFeatureFilters[number]["id"];
type FacilityScope = { features?: readonly string[]; featureGroups?: readonly { items: readonly string[] }[] };
type RoomRate = { duration: string; weekday?: number | null; weekend?: number | null };
type HourlyRoom = FacilityScope & { rates?: readonly RoomRate[] };
export type HourlySearchOffer = { featureIds: HourlyFeatureId[]; oneHourPrice?: number; twoHourPrice?: number };

function facilities(scope: FacilityScope) {
  return [...scope.features || [], ...(scope.featureGroups || []).flatMap((group) => group.items)];
}

function lowestRate(rates: readonly RoomRate[], duration: string) {
  const prices = rates.filter((rate) => rate.duration === duration).flatMap((rate) => [rate.weekday, rate.weekend])
    .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : undefined;
}

export function hourlySearchOffers(place: FacilityScope & { rooms: readonly HourlyRoom[] }): HourlySearchOffer[] {
  const shared = facilities(place);
  return place.rooms.map((room) => {
    const labels = new Set([...shared, ...facilities(room)].map(normalizedAmenityLabel));
    const featureIds = hourlyFeatureFilters.filter((filter) =>
      filter.sourceLabels.some((label) => labels.has(normalizedAmenityLabel(label)))).map((filter) => filter.id);
    return { featureIds, oneHourPrice: lowestRate(room.rates || [], "שעה"), twoHourPrice: lowestRate(room.rates || [], "שעתיים") };
  });
}

export function matchingHourlyOffers(offers: readonly HourlySearchOffer[], featureIds: readonly string[], maximumPrice: number) {
  return offers.filter((offer) => (!maximumPrice || (offer.twoHourPrice ?? Infinity) <= maximumPrice)
    && featureIds.every((id) => offer.featureIds.some((feature) => feature === id)));
}

export function lowestHourlyOfferPrice(offers: readonly HourlySearchOffer[], rate: "oneHourPrice" | "twoHourPrice") {
  const prices = offers.flatMap((offer) => offer[rate] ?? []);
  return prices.length ? Math.min(...prices) : undefined;
}
