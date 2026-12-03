import { isVerifiedBedroomGroup } from "../lib/verified-sleeping-rooms.ts";
import type { SupplierCatalogEntry } from "../lib/supplier-catalog-store.ts";

const approvedPlaces = {
  "vacation-11": { world: "vacations", supplierId: 11 },
  "vacation-2236": { world: "vacations", supplierId: 2236 },
  "event-1085": { world: "events", supplierId: 1085 },
  "hourly-1011": { world: "rooms", supplierId: 1011 },
} as const;

type Site = typeof approvedPlaces[keyof typeof approvedPlaces];
type Group = { title: string; items: string[] };
type Room = {
  id?: number;
  name: string;
  quantity: number;
  guests?: number;
  bedrooms?: number;
  bathrooms?: number;
  showers?: number;
  builtArea?: number;
  totalArea?: number;
  groups: Group[];
};

// These four fields and the venue-wide amenities were verified in BizOnline
// on 2026-12-03. They are scoped to the original supplier and room IDs.
const hourlyVerifiedAreas: Partial<Record<number, number>> = { 1936: 25, 1938: 25 };
const hourlyVerifiedShared: Group[] = [
  { title: "מתחם פנימי", items: ["אינטרנט אלחוטי (WIFI)"] },
  { title: "קהל יעד", items: ["זוגות", "גיי פרנדלי"] },
  { title: "פרטיות", items: ["כניסה דיסקרטית", "תשלום ללא מפגש"] },
];

export function approvedFacilitiesPlace(id: string): Site | undefined {
  return Object.hasOwn(approvedPlaces, id) ? approvedPlaces[id as keyof typeof approvedPlaces] : undefined;
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function positive(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function count(value: unknown) {
  const number = positive(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function key(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("he")
    .replace(/(?<=\p{Script=Hebrew})['’׳](?=\p{Script=Hebrew})/gu, "");
}

function labels(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function featureGroups(source: Record<string, unknown>, sleeping: (title: string) => boolean = isVerifiedBedroomGroup): Group[] {
  const groups = (Array.isArray(source.featureGroups) ? source.featureGroups : []).map(value => {
    const group = fields(value);
    return { title: text(group.title), items: labels(group.items) };
  }).filter(group => group.items.length);
  const assigned = new Set(groups.flatMap(group => group.items.map(key)));
  const ungrouped = labels(source.features).filter(item => !assigned.has(key(item)));
  return [...groups.filter(group => !sleeping(group.title)), { title: "מתקנים", items: ungrouped }]
    .filter(group => group.items.length).map(group => ({ ...group, title: group.title || "מתקנים" }));
}

function verifiedLabel(site: Site, group: string, label: string, roomId?: number) {
  if (site.supplierId === 11 && roomId === undefined && group === "כללי" && label === "מחירון המוצג לחורף תקף עד 28.3") {
    return `מכבדים שוברי מילואים (${label})`;
  }
  if (site.supplierId === 2236 && roomId === 3777) {
    if (group === "מתחם חיצוני" && label === "רק בחודשי החורף") return "בריכת שחייה מחוממת ומקורה (רק בחודשי החורף)";
    if (group === "משחקי שולחן" && label === "לילדים") return "שולחן סנוקר (לילדים)";
  }
  return label;
}

function makeRoom(value: unknown, site: Site): Room {
  const room = fields(value);
  const id = count(room.id);
  const groups = featureGroups(room, title => isVerifiedBedroomGroup(title) || title === "חדרי שינה" || title === "סלון לינה");
  return {
    id, name: text(room.name), quantity: count(room.quantity ?? room.count) ?? 1,
    guests: count(room.guests ?? room.maxGuests), bedrooms: count(room.bedrooms),
    bathrooms: count(room.bathrooms ?? room.bathroomCount), showers: count(room.showers ?? room.showerCount),
    builtArea: positive(room.builtArea ?? room.roomSize ?? room.area) ?? (site.world === "rooms" && id ? hourlyVerifiedAreas[id] : undefined),
    totalArea: positive(room.totalArea),
    groups: groups.map(group => ({
      title: group.title,
      items: group.items.filter(label => site.world !== "rooms" || !/^(?:\d+\s+)?מיט(?:ה|ות)(?:\s|$)/u.test(label))
        .map(label => verifiedLabel(site, group.title, label, id)),
    })),
  };
}

function facilityName(value: string) {
  switch (key(value)) {
    case "גקוזי זוגי מפנק":
    case "גקוזי זוגי": return "ג׳קוזי זוגי";
    case "מטבחון מאובזר": return "מטבחון";
    default: return value;
  }
}

function mergeGroups(placeGroups: Group[], rooms: Room[], singleVilla: boolean) {
  const items = new Map<string, { label: string; category: string; shared: boolean; rooms: Set<Room>; equipped: Set<Room> }>();
  function add(groups: Group[], room?: Room) {
    for (const group of groups) {
      for (const value of group.items) {
        const label = facilityName(value);
        const identity = key(label);
        const item = items.get(identity) ?? { label, category: group.title, shared: false, rooms: new Set<Room>(), equipped: new Set<Room>() };
        if (room) {
          item.rooms.add(room);
          if (key(value) === "מטבחון מאובזר") item.equipped.add(room);
        } else item.shared = true;
        if (item.category === "מתקנים" && group.title !== "מתקנים") item.category = group.title;
        items.set(identity, item);
      }
    }
  }
  add(placeGroups);
  for (const room of rooms) add(room.groups, room);
  const grouped = new Map<string, string[]>();
  const locations = new Map<string, { shared: boolean; allUnits: boolean; villa: boolean; rooms: string[]; equipped: string[] }>();
  for (const { label, category, shared, rooms: units, equipped } of items.values()) {
    const group = grouped.get(category) ?? [];
    group.push(label);
    grouped.set(category, group);
    locations.set(label, {
      shared, villa: singleVilla,
      allUnits: !singleVilla && rooms.length > 1 && units.size === rooms.length,
      rooms: [...units].map(room => room.name).filter(Boolean),
      equipped: [...equipped].map(room => room.name).filter(Boolean),
    });
  }
  return { groups: [...grouped].map(([title, items]) => ({ title, items })), locations: Object.fromEntries(locations) };
}

export function projectVerifiedFacilities(site: Site, entry: SupplierCatalogEntry, verifiedShared?: Group[]) {
  if (entry.supplierId !== site.supplierId) return null;
  const summary = fields(entry.summary);
  const detail = fields(entry.detail);
  const rawRooms = detail.rooms ?? summary.rooms;
  const rooms = Array.isArray(rawRooms) ? rawRooms.map(room => makeRoom(room, site)) : [];
  const inventoryCount = rooms.reduce((sum, room) => sum + room.quantity, 0);
  const units = count(summary.units) ?? (inventoryCount || undefined);
  const complete = inventoryCount > 0 && units === inventoryCount;
  const singleVilla = site.world === "vacations" && units === 1 && summary.scenario === "single";
  const total = (field: "guests" | "builtArea" | "bedrooms" | "bathrooms" | "showers") =>
    complete && rooms.every(room => room[field] !== undefined)
      ? rooms.reduce((sum, room) => sum + (room[field] ?? 0) * room.quantity, 0)
      : undefined;
  const placeGroups = verifiedShared?.length
    ? featureGroups({ featureGroups: verifiedShared })
    : featureGroups(entry.detail ? detail : summary);
  if (site.world === "rooms") placeGroups.push(...hourlyVerifiedShared);
  const shared = placeGroups.map(group => ({ ...group, items: group.items.map(label => verifiedLabel(site, group.title, label)) }));
  const areaUnits = rooms.filter(room => room.builtArea !== undefined);
  const sharedRoomArea = areaUnits.length && areaUnits.every(room => room.builtArea === areaUnits[0].builtArea)
    ? areaUnits[0].builtArea : undefined;
  return {
    world: site.world,
    singleVilla,
    units,
    builtArea: positive(detail.builtArea ?? summary.builtArea) ?? total("builtArea"),
    totalArea: positive(detail.totalArea ?? summary.totalArea)
      ?? (complete && rooms.every(room => room.totalArea === rooms[0].totalArea) ? rooms[0].totalArea : undefined),
    guests: site.world === "rooms"
      ? (complete && rooms.every(room => room.guests === rooms[0].guests) ? rooms[0].guests : undefined)
      : total("guests"),
    bedrooms: count(detail.bedrooms ?? summary.bedrooms) ?? total("bedrooms"),
    bathrooms: count(detail.bathrooms ?? summary.bathrooms) ?? total("bathrooms"),
    showers: count(detail.showers ?? summary.showers) ?? total("showers"),
    privateBathroomUnits: rooms.filter(room => room.groups.some(group => group.items.some(item => key(item) === "חדר רחצה פרטי")))
      .reduce((sum, room) => sum + room.quantity, 0),
    sharedRoomArea,
    areaUnitCount: areaUnits.reduce((sum, room) => sum + room.quantity, 0),
    ...mergeGroups(shared, rooms, singleVilla),
  };
}

export type VerifiedFacilitiesData = NonNullable<ReturnType<typeof projectVerifiedFacilities>>;
