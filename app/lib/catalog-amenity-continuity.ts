import type { SupplierCatalogEntry, SupplierCatalogWorld } from "./supplier-catalog-store.ts";

export type AmenityRetention = { supplierId: number; roomId?: number; before: number; received: number };

type Scope = Record<string, unknown>;
const keys = ["features", "featureGroups", "facilityIds"] as const;
const record = (value: unknown): Scope => value && typeof value === "object" && !Array.isArray(value) ? value as Scope : {};
const rows = (value: unknown) => Array.isArray(value) ? value.map(record) : [];
const labels = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
const key = (label: string) => label.trim().replace(/\s+/g, " ").toLocaleLowerCase("he-IL");
const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function amenityLabels(scope: Scope) {
  return new Set([...labels(scope.features), ...rows(scope.featureGroups).flatMap(group => labels(group.items))].map(key));
}

function inventory(scope: Scope) {
  // Stable spa IDs are preferable to presentation labels when both exist.
  const facilityIds = Array.isArray(scope.facilityIds) ? scope.facilityIds.filter(validId) : [];
  return facilityIds.length ? new Set(facilityIds.map(id => String(id))) : amenityLabels(scope);
}

export function scopeRetention(before: Scope, incoming: Scope) {
  const oldIds = inventory(before);
  const newIds = inventory(incoming);
  // A large, non-empty reduction is as suspicious as a missing array.
  // Permit small edits and category reordering under the provider contract.
  if (oldIds.size < 2 || newIds.size * 2 >= oldIds.size) return null;
  return { before: oldIds.size, received: newIds.size };
}

export function preserveCatalogAmenityScopes(world: SupplierCatalogWorld, previous: SupplierCatalogEntry[], incoming: SupplierCatalogEntry[]) {
  const oldById = new Map(previous.map(entry => [entry.supplierId, entry]));
  const retained: AmenityRetention[] = [];

  function restore(before: Scope, next: Scope, supplierId: number, roomId?: number) {
    const loss = scopeRetention(before, next);
    if (!loss) return next;
    retained.push({ supplierId, ...(roomId === undefined ? {} : { roomId }), ...loss });
    const result = { ...next };
    for (const key of keys) {
      if (Array.isArray(before[key])) result[key] = before[key];
      else delete result[key];
    }
    return result;
  }

  const entries = incoming.map(entry => {
    const old = oldById.get(entry.supplierId);
    if (!old) return entry;
    const field = world === "vacations" || world === "events" ? "detail" : "summary";
    if (!entry[field] || entry[field] === old[field]) return entry;
    const before = record(old[field]);
    const next = record(entry[field]);
    const property = restore(before, next, entry.supplierId);
    let updated = property;
    if (Array.isArray(property.rooms)) {
      const oldRooms = new Map(rows(before.rooms).filter(room => validId(room.id)).map(room => [room.id, room]));
      const roomRows = property.rooms.map(source => {
        const room = record(source);
        const prior = oldRooms.get(room.id);
        return prior && validId(room.id) ? restore(prior, room, entry.supplierId, room.id) : source;
      });
      if (roomRows.some((room, index) => room !== (property.rooms as unknown[])[index])) updated = { ...property, rooms: roomRows };
    }
    if (updated === next) return entry;
    // The raw supplier signature must not describe our reconciled detail.
    const { detailProof: _proof, ...base } = entry;
    return { ...base, [field]: updated };
  });

  return { entries, retained };
}
