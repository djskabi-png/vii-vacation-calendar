export type VacationSearchRoom = { adults: number; children?: number; infants?: number };
export const MAX_VACATION_BEDROOMS = 12;

function safeCount(value: string | null, fallback: number, minimum: number, maximum: number) {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

export function minimumVacationBedrooms(params: Pick<URLSearchParams, "get">) {
  const selectedRooms = safeCount(params.get("rooms"), 1, 1, MAX_VACATION_BEDROOMS);
  const explicitMinimum = safeCount(params.get("bedrooms"), 0, 0, MAX_VACATION_BEDROOMS);
  return Math.max(explicitMinimum, selectedRooms > 1 ? selectedRooms : 0);
}

export function vacationBedroomFilterUpdates(params: Pick<URLSearchParams, "get">, minimum: number) {
  const selectedRooms = safeCount(params.get("rooms"), 1, 1, MAX_VACATION_BEDROOMS);
  return {
    bedrooms: minimum > 0 ? String(minimum) : null,
    ...(selectedRooms > 1 && selectedRooms > minimum ? { rooms: null } : {}),
  };
}

export function applyVacationBedroomSelection(params: URLSearchParams, current: URLSearchParams, selected: number) {
  if (selected === Math.max(1, minimumVacationBedrooms(current))) {
    // Updating the dates or destination retains both the bedroom requirement
    // and the separate supplier inventory composition already in the URL.
    for (const key of ["rooms", "bedrooms"]) {
      const value = current.get(key);
      if (value) params.set(key, value);
    }
  } else if (selected > 1) {
    params.set("rooms", String(selected));
  }
}

export function vacationRoomsFromSearchParams(params: { get(name: string): string | null }): VacationSearchRoom[] {
  const adults = safeCount(params.get("adults"), safeCount(params.get("guests"), 2, 1, 30), 1, 30);
  const children = safeCount(params.get("children"), 0, 0, 20);
  const infants = safeCount(params.get("infants"), 0, 0, 10);
  const requestedRooms = safeCount(params.get("rooms"), 1, 1, MAX_VACATION_BEDROOMS);
  const roomCount = Math.min(requestedRooms, adults);
  const rooms = Array.from({ length: roomCount }, () => ({ adults: 0, children: 0, infants: 0 }));
  for (let index = 0; index < adults; index += 1) rooms[index % roomCount].adults += 1;
  for (let index = 0; index < children; index += 1) rooms[index % roomCount].children += 1;
  for (let index = 0; index < infants; index += 1) rooms[index % roomCount].infants += 1;
  return rooms.map((room) => ({ adults: room.adults, ...(room.children ? { children: room.children } : {}), ...(room.infants ? { infants: room.infants } : {}) }));
}

export function vacationRoomGuests(rooms: VacationSearchRoom[]) {
  return rooms.reduce((total, room) => total + room.adults + (room.children || 0), 0);
}

/** A whole villa is one supplier inventory unit, even when several bedrooms were requested. */
export function collapseVacationPartyRooms(rooms: VacationSearchRoom[]): VacationSearchRoom[] {
  if (!rooms.length) return [];
  const totals = rooms.reduce<{ adults: number; children: number; infants: number }>((sum, room) => ({
    adults: sum.adults + room.adults,
    children: sum.children + (room.children || 0),
    infants: sum.infants + (room.infants || 0),
  }), { adults: 0, children: 0, infants: 0 });
  return [{ adults: totals.adults, ...(totals.children ? { children: totals.children } : {}), ...(totals.infants ? { infants: totals.infants } : {}) }];
}

export function isWholePropertySupplierUnit(property: { scenario?: string; units?: number }) {
  return property.scenario === "single" && (property.units || 1) === 1;
}

export function validVacationRooms(value: unknown, guests: number): value is VacationSearchRoom[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 10 && value.every(room => room && typeof room === "object"
    && Number.isSafeInteger(room.adults) && room.adults >= 1 && room.adults <= 30
    && (room.children === undefined || Number.isSafeInteger(room.children) && room.children >= 0 && room.children <= 20)
    && (room.infants === undefined || Number.isSafeInteger(room.infants) && room.infants >= 0 && room.infants <= 10))
    && vacationRoomGuests(value) === guests;
}

export function supplierPartyRooms(rooms: VacationSearchRoom[]) {
  return rooms.map(({ adults, children, infants }) => ({ adults, ...(children ? { kids: children } : {}), ...(infants ? { infants } : {}) }));
}

export function vacationPartyForGuestCount(guests: number, children = 0, infants = 0, rooms = 1) {
  if (![guests, children, infants, rooms].every(Number.isSafeInteger) || children < 0 || infants < 0 || rooms < 1 || guests <= children || rooms > guests - children) return [];
  return vacationRoomsFromSearchParams(new URLSearchParams({ adults: String(guests - children), children: String(children), infants: String(infants), rooms: String(rooms) }));
}
