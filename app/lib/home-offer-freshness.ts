export const HOME_OFFER_MAX_AGE_MS = 60 * 60_000;
const MAX_HOLIDAY_OFFER_AGE_MS = 210 * 60_000;

type HomeOfferTimes = { cache?: { checkedAt?: string }; expiresAt?: string };

export function homeOfferCheckedAt(value: HomeOfferTimes | null | undefined) {
  const raw = value?.cache?.checkedAt;
  const time = typeof raw === "string" ? Date.parse(raw) : NaN;
  return Number.isFinite(time) ? time : null;
}

export function homeOfferExpiresAt(value: HomeOfferTimes | null | undefined) {
  const checkedAt = homeOfferCheckedAt(value);
  if (checkedAt === null) return null;
  const expiry = value?.expiresAt === undefined ? checkedAt + HOME_OFFER_MAX_AGE_MS : Date.parse(value.expiresAt);
  return expiry > checkedAt && expiry <= checkedAt + MAX_HOLIDAY_OFFER_AGE_MS ? expiry : null;
}

export function isFreshHomeOffer(value: HomeOfferTimes | null | undefined, now = Date.now()) {
  const checkedAt = homeOfferCheckedAt(value);
  const expiresAt = homeOfferExpiresAt(value);
  return checkedAt !== null && checkedAt <= now && expiresAt !== null && now < expiresAt;
}

export function validHomeOfferResponse(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const row = value as HomeOfferTimes & { availabilityStatus?: string; deals?: unknown[] };
  if (!Array.isArray(row.deals)) return false;
  return row.availabilityStatus === "refreshing" ? row.deals.length === 0
    : row.availabilityStatus === "verified" && isFreshHomeOffer(row);
}
