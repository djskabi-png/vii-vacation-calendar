const API_ROOT = "https://bizonline.co.il/api/ai/vii";

export type LiveSearchWorld = "vacations" | "events";
export type EventSlot = "morning" | "evening";
export type LiveSearchRoom = { adults: number; children?: number; infants?: number };
export type LiveSearchResult = {
  siteID: number;
  available: boolean | null;
  onlineBooking: boolean;
  total: number | null;
  from: string | null;
  till: string | null;
  start: string | null;
  reason: string | null;
  minimumNights?: number;
  roomCount: number;
  priceGuests: number | null;
  priceMode: "stay_total" | "nightly_average" | "event_total";
  slot?: EventSlot;
  roomID?: number;
  freeUnits?: number;
  availabilitySource?: "supplier_days" | "supplier_cheapest";
};

/** Event search's top-level availability also depends on prices. The calendar
 * cells retain independent inventory even when reason=no_prices. Never infer
 * inventory from a missing price or from a null calendar cell. */
function eventSlotOffers(site: Record<string, unknown>, options: { from: string; till: string; guests: number; slot?: EventSlot }): LiveSearchResult[] {
  const siteID = Number(site.siteID);
  const reason = typeof site.reason === "string" ? site.reason : null;
  const base = { siteID, onlineBooking: false, total: null, from: null, till: null, start: null,
    reason, roomCount: 1, priceGuests: options.guests, priceMode: "event_total" as const };
  const cells: LiveSearchResult[] = [];
  if (reason === "not_events") return [{ ...base, available: false }];
  const seenDays = new Set<string>();
  let knownCells = 0, selectedCells = 0;
  for (const raw of Array.isArray(site.days) ? site.days : []) {
    const day = object(raw);
    if (!validDate(day.date) || day.date < options.from || day.date > options.till) continue;
    if (seenDays.has(day.date)) return [{ ...base, available: null, reason: "invalid_supplier_response" }];
    seenDays.add(day.date);
    for (const slot of ["morning", "evening"] as const) {
      if (options.slot && options.slot !== slot) continue;
      const cell = object(day[slot]);
      selectedCells++;
      if (reason === "no_availability" || !Number.isSafeInteger(cell.freeUnits) || Number(cell.freeUnits) < 0) continue;
      knownCells++;
      if (Number(cell.freeUnits) === 0) continue;
      const roomID = Number.isSafeInteger(cell.roomID) && Number(cell.roomID) > 0 ? Number(cell.roomID) : undefined;
      // With no priced free room, the provider may return an occupied room's
      // price/ID as a floor. Only cell.available=true verifies that quote.
      const price = cell.available === true && roomID && typeof cell.price === "number" && Number.isFinite(cell.price) && cell.price > 0 ? cell.price : null;
      cells.push({ ...base, available: true, from: day.date,
        till: slot === "evening" ? new Date(Date.parse(`${day.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : day.date,
        start: slot === "morning" ? "08:00" : "17:00", slot,
        total: price, onlineBooking: price !== null && site.onlineBooking === true,
        freeUnits: Number(cell.freeUnits), availabilitySource: "supplier_days", ...(price !== null && roomID ? { roomID } : {}),
      });
    }
  }
  if (cells.length) return cells;
  // An explicit occupied calendar wins over an inconsistent cheapest quote.
  if (selectedCells && knownCells === selectedCells) return [{ ...base, available: false, reason: "occupied" }];
  if (selectedCells) return [{ ...base, available: null }];
  if (Array.isArray(site.days) && site.days.length) return [{ ...base, available: null, reason: "invalid_supplier_response" }];
  const cheapest = object(site.cheapest);
  const slot = cheapest.slot === "morning" || cheapest.slot === "evening" ? cheapest.slot : undefined;
  const price = site.minPrice;
  const unpriced = (price === null || price === undefined) && (cheapest.price === null || cheapest.price === undefined);
  const validOffer = validDate(cheapest.date) && cheapest.date >= options.from && cheapest.date <= options.till && slot
    && (!options.slot || options.slot === slot) && Number.isSafeInteger(cheapest.roomID) && Number(cheapest.roomID) > 0
    && (unpriced || typeof price === "number" && Number.isFinite(price) && price > 0 && cheapest.price === price);
  if (site.available === true && validOffer && reason !== "no_availability") {
    return [{ ...base, available: true, total: unpriced ? null : price as number,
      onlineBooking: !unpriced && site.onlineBooking === true,
      from: cheapest.date as string, till: slot === "evening" ? new Date(Date.parse(`${cheapest.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : cheapest.date as string,
      start: slot === "morning" ? "08:00" : "17:00", slot, roomID: Number(cheapest.roomID), availabilitySource: "supplier_cheapest" }];
  }
  return [{ ...base, available: reason === "no_prices" || reason === "no_availability" ? null : site.available === false ? false : null,
    reason: reason || (site.available === true ? "invalid_supplier_response" : null) }];
}

type RoomBasis = Map<number, Map<number, number>>;
let vacationRoomBasisCache: { expires: number; promise: Promise<RoomBasis> } | null = null;

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function minimumStay(...sources: Record<string, unknown>[]) {
  for (const source of sources) {
    const details = object(source.details);
    const value = Number(source.minimumNights ?? source.minNights ?? details.minimumNights ?? details.minNights);
    if (Number.isSafeInteger(value) && value > 1 && value <= 30) return value;
  }
  return undefined;
}

function vacationRestriction(site: Record<string, unknown>) {
  const details = object(site.details);
  const reasons = Array.isArray(details.reasons) ? details.reasons.filter((reason): reason is string => typeof reason === "string") : [];
  const nestedReason = reasons.find((reason) => reason === "min_nights");
  return nestedReason ?? (typeof site.reason === "string" ? site.reason : null);
}

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function daysBetween(from: string, till: string) {
  return Math.round((Date.parse(`${till}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function validRooms(value: unknown): value is LiveSearchRoom[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 10 && value.every((room) => {
    const item = object(room);
    return Number.isSafeInteger(item.adults) && Number(item.adults) >= 1 && Number(item.adults) <= 30
      && (item.children === undefined || Number.isSafeInteger(item.children) && Number(item.children) >= 0 && Number(item.children) <= 20)
      && (item.infants === undefined || Number.isSafeInteger(item.infants) && Number(item.infants) >= 0 && Number(item.infants) <= 10);
  });
}

async function fetchVacationRoomBasis(token: string, fetchImpl: typeof fetch): Promise<RoomBasis> {
  const response = await fetchImpl(`${API_ROOT}/vacations`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return new Map();
  const payload = object(await response.json());
  const result: RoomBasis = new Map();
  for (const value of Array.isArray(payload.places) ? payload.places : []) {
    const place = object(value);
    const siteID = place.siteID;
    if (!Number.isSafeInteger(siteID)) continue;
    const rooms = new Map<number, number>();
    for (const roomValue of Array.isArray(place.rooms) ? place.rooms : []) {
      const room = object(roomValue);
      if (Number.isSafeInteger(room.roomID) && Number.isSafeInteger(room.basisGuests) && Number(room.basisGuests) > 0) {
        rooms.set(Number(room.roomID), Number(room.basisGuests));
      }
    }
    result.set(Number(siteID), rooms);
  }
  return result;
}

function vacationRoomBasis(token: string, fetchImpl: typeof fetch, cacheAllowed: boolean) {
  if (!cacheAllowed) return fetchVacationRoomBasis(token, fetchImpl).catch(() => new Map());
  const now = Date.now();
  if (!vacationRoomBasisCache || vacationRoomBasisCache.expires <= now) {
    vacationRoomBasisCache = { expires: now + 10 * 60_000, promise: fetchVacationRoomBasis(token, fetchImpl).catch(() => new Map()) };
  }
  return vacationRoomBasisCache.promise;
}

export async function liveSupplierSearch(options: {
  world: LiveSearchWorld;
  from: string;
  till: string;
  guests: number;
  rooms?: LiveSearchRoom[];
  hours?: number;
  slot?: EventSlot;
  token: string;
  publishedIds: ReadonlySet<number>;
  candidates?: Array<{ from: string; till: string }>;
  preferLowestCandidatePrice?: boolean;
  includeVacationsRoomBasis?: boolean;
  fetchImpl?: typeof fetch;
  providerTimeoutMs?: number;
  includeEventSlots?: boolean;
  timing?: ReturnType<typeof import("./request-stage-timing.ts").requestStageTiming>;
}) {
  const { world, from, till, guests, publishedIds } = options;
  const days = daysBetween(from, till);
  const requestedRooms: LiveSearchRoom[] = options.rooms || [{ adults: guests }];
  const candidates = world === "vacations" && Array.isArray(options.candidates) ? options.candidates : [];
  const candidateNights = candidates.length ? daysBetween(candidates[0].from, candidates[0].till) : 0;
  const candidateKeys = new Set(candidates.map((candidate) => `${candidate.from}|${candidate.till}`));
  const candidatesValid = candidates.length === 0 || candidates.length <= 32
    && candidates.every((candidate) => validDate(candidate.from) && validDate(candidate.till)
      && daysBetween(candidate.from, candidate.till) === candidateNights)
    && candidateNights >= 1 && candidateNights <= 30;
  if (!validDate(from) || !validDate(till) || !Number.isSafeInteger(guests) || guests < 1 || guests > 1000
    || (world === "vacations" && !validRooms(requestedRooms))
    || !candidatesValid
    || (world === "vacations" ? candidates.length ? days < candidateNights || days > 62 : days < 1 || days > 30 : days < 0 || days > 62)
    || (options.slot !== undefined && options.slot !== "morning" && options.slot !== "evening")) {
    throw new Error("invalid_search");
  }
  if (!options.token) throw new Error("supplier_unavailable");
  const bodies: Record<string, unknown>[] = [];
  if (world === "vacations") bodies.push({ ...(candidates.length ? { window: { from, till }, nights: candidateNights } : { from, nights: days }), rooms: requestedRooms.map(({ adults, children, infants }) => ({ adults, ...(children ? { kids: children } : {}), ...(infants ? { infants } : {}) })) });
  else if (days === 0) bodies.push({ date: from, guests, ...(options.slot ? { slot: options.slot } : {}) });
  else {
    let cursor = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${till}T00:00:00Z`);
    while (cursor <= end) {
      const chunkEnd = Math.min(end, cursor + 30 * 86_400_000);
      bodies.push({ window: { from: new Date(cursor).toISOString().slice(0, 10), till: new Date(chunkEnd).toISOString().slice(0, 10) }, guests, ...(options.slot ? { slot: options.slot } : {}) });
      cursor = chunkEnd + 86_400_000;
    }
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const measure = options.timing?.measure ?? ((_name, work) => work());
  const basisPromise = world === "vacations" && options.includeVacationsRoomBasis !== false
    ? measure("availability_room_basis", () => vacationRoomBasis(options.token, fetchImpl, !options.fetchImpl))
    : Promise.resolve(new Map() as RoomBasis);
  const payloads = await measure("availability_supplier_quote", () => Promise.all(bodies.map(async (body) => {
    const response = await fetchImpl(`${API_ROOT}/${world}/search`, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.token}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(options.providerTimeoutMs ?? 20_000),
    });
    if (!response.ok) throw new Error("supplier_unavailable");
    const payload = object(await response.json());
    if (!Array.isArray(payload.sites)) throw new Error("invalid_supplier_response");
    return payload;
  })));
  const roomBasis = await basisPromise;
  const parsed = payloads.map((payload) => (payload.sites as unknown[]).flatMap<LiveSearchResult>((value) => {
    const site = object(value);
    const siteID = site.siteID;
    if (!Number.isSafeInteger(siteID) || !publishedIds.has(siteID as number)) return [];
    const cheapest = object(site.cheapest);
    if (world === "events") return eventSlotOffers(site, { from, till, guests, slot: options.slot });
    const reportedAvailable = site.available === true ? true : site.available === false ? false : null;
    const alternatives = Array.isArray(site.alternatives) ? site.alternatives.map(object) : [];
    const offeredStays = [cheapest, ...alternatives];
    const selectedStay = candidates.length
      ? options.preferLowestCandidatePrice && candidateKeys.has(`${cheapest.from}|${cheapest.till}`)
        ? cheapest
        : candidates.map((candidate) => offeredStays.find((stay) => stay.from === candidate.from && stay.till === candidate.till)).find(Boolean) || {}
      : cheapest;
    const minimumNights = minimumStay(selectedStay, cheapest, site);
    const restrictionReason = vacationRestriction(site);
    const resultFrom = selectedStay.from ?? (candidates.length ? null : from);
    const resultTill = selectedStay.till ?? (candidates.length ? null : till);
    const selectedTotal = selectedStay.total ?? (selectedStay === cheapest ? site.minTotal : null);
    const total = reportedAvailable && typeof selectedTotal === "number" && Number.isFinite(selectedTotal) && selectedTotal > 0 ? selectedTotal : null;
    const validStay = candidates.length ? candidateKeys.has(`${resultFrom}|${resultTill}`) : resultFrom === from && resultTill === till;
    // Availability and price are independent supplier facts. An exact dated
    // request may be available even when the supplier has no online price.
    // Flexible searches still require a matching candidate identity.
    const available = reportedAvailable === true
      ? validStay ? true : null
      : reportedAvailable;
    const selectedRooms = Array.isArray(selectedStay.rooms) ? selectedStay.rooms.map(object) : [];
    const selectedRoomID = selectedRooms.length === 1 && Number.isSafeInteger(Number(selectedRooms[0].roomID)) && Number(selectedRooms[0].roomID) > 0
      ? Number(selectedRooms[0].roomID) : undefined;
    const guestBases = selectedRooms.map(room => roomBasis.get(Number(siteID))?.get(Number(room.roomID)));
    const priceGuests = guestBases.length && guestBases.every((value): value is number => value !== undefined)
      ? guestBases.reduce((sum, basis) => sum + basis, 0)
      : null;
    const stayNights = validDate(resultFrom) && validDate(resultTill) ? daysBetween(resultFrom, resultTill) : candidates.length ? candidateNights : days;
    const priceMode: LiveSearchResult["priceMode"] = stayNights > 1 ? "nightly_average" : "stay_total";
    return [{
      siteID: siteID as number,
      available,
      onlineBooking: site.onlineBooking === true,
      total: available ? total : null,
      from: validDate(resultFrom) ? resultFrom : null,
      till: validDate(resultTill) ? resultTill : null,
      start: typeof cheapest.start === "string" && /^\d{2}:\d{2}$/.test(cheapest.start) ? cheapest.start : null,
      reason: restrictionReason ?? (reportedAvailable && !available ? "invalid_supplier_response" : null),
      roomCount: selectedRooms.length || requestedRooms.length,
      priceGuests,
      priceMode,
      ...(minimumNights ? { minimumNights } : {}),
      ...(selectedRoomID ? { roomID: selectedRoomID } : {}),
    } satisfies LiveSearchResult];
  }));
  const ids = new Set(parsed.flatMap((items) => items.map((item) => item.siteID)));
  const results: LiveSearchResult[] = [...ids].map((siteID) => {
    const answers = parsed.flatMap((items) => items.filter((item) => item.siteID === siteID));
    const available = answers.filter((item): item is LiveSearchResult => item?.available === true);
    if (available.length) return [...available].sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity))[0];
    if (answers.length === parsed.length && answers.every((item) => item?.available === false)) return answers[0]!;
    const reason = answers.find((item) => item?.reason)?.reason || "unknown";
    return { siteID, available: null, onlineBooking: false, total: null, from: null, till: null, start: null, reason,
      roomCount: requestedRooms.length, priceGuests: null,
      priceMode: world === "events" ? "event_total" as const : (candidates.length ? candidateNights : days) > 1 ? "nightly_average" as const : "stay_total" as const };
  });
  return { checkedAt: typeof payloads[0].created === "string" ? payloads[0].created : null, world, results,
    ...(world === "events" && options.includeEventSlots ? { eventSlots: parsed.flat().filter(offer => offer.available === true) } : {}),
  };
}
