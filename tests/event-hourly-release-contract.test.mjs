import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import catalog from "../app/data/sergey-hourly-catalog.json" with { type: "json" };
import { getHourlyDetails } from "../app/data/hourly-details.ts";
import { eventLegacyVenueAmenities, projectEventPlaceDetail } from "../app/lib/event-place-detail.ts";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("event details keep property and room feature disclosures scoped and omit redundant title action", () => {
  const source = read("app/events/place/client-page.tsx");
  assert.match(source, /const eventAmenityGroups = useMemo/);
  assert.match(source, /<section id="event-features" className="event-amenity-scopes">/);
  assert.match(source, /className="event-shared-amenities"/);
  assert.match(source, /<h2>\{eventAmenityGroups.length \? spaceCopy.shared : spaceCopy.spaces\}<\/h2>/);
  assert.match(source, /<details className="event-space-list__specification">\s*<summary>\{spaceCopy.specification\}<\/summary>/);
  assert.match(source, /localizedBusinessList\(group.items, language, translate\)/);
  assert.doesNotMatch(source, /sharedItems.has/);
  assert.equal((source.match(/<UnifiedAmenityList/g) || []).length, 2);
  assert.match(source, /className="supplier-room-amenities"[^>]+preserveGroupMembership showAll/);
  assert.match(source, /<UnitPreviewGallery images=\{room.images\}[^\r\n]+openGallery\("units", photoIndex, unitTopic\)/);
  assert.match(source, /initialTopic=\{galleryTopic\}/);
  assert.doesNotMatch(source, /translate\("בדיקת אירוע"\)/);
  assert.doesNotMatch(source, /CollapsibleFeatureList|mobileInitialCount/);
});

test("event preset pages render results directly and hide stale cards while loading", () => {
  const source = read("app/components/event-last-minute.tsx");
  assert.match(source, /layout === "grid" && !fixedPreset/);
  assert.match(source, /const hasRailItems = Boolean\(candidates\.length \|\| visibleAdditionalPlaces\.length\)/);
  assert.match(source, /!busy && hasRailItems/);
  assert.match(source, /displayEventDate\(offer\.from!\)/);
});

test("event WhatsApp handoff formats the chosen date for Israel", () => {
  const source = read("app/lib/event-whatsapp-inquiry.ts");
  assert.match(source, /formattedDate/);
  assert.match(source, /slice\(8, 10\).*slice\(5, 7\).*slice\(0, 4\)/);
  assert.match(source, /`\$\{copy\.date\} \$\{formattedDate\}`/);
});

test("hourly room projection puts the published Titanic rooms first in their display order", () => {
  const place = catalog.places.find((entry) => entry.id === "hourly-475");
  assert.ok(place);
  const item = { id: place.id, description: place.description, features: [], images: place.images };
  const expectedIds = [1155, 1699, 1700, 1143, 9001, 9000];
  const roomsById = new Map(place.rooms.map(room => [room.id, room]));
  const additionalRooms = [9001, 9000].map(id => ({ ...place.rooms[0], id, name: `Room ${id}` }));
  const candidate = { ...place, rooms: [...additionalRooms, ...place.rooms] };
  const details = getHourlyDetails(item, candidate);
  assert.deepEqual(details.stayOptions.map(room => room.roomId), expectedIds);
  for (const room of details.stayOptions) {
    const original = roomsById.get(room.roomId) ?? additionalRooms.find(extra => extra.id === room.roomId);
    assert.equal(room.title, original.name);
    assert.deepEqual(room.images || [], original.images || []);
  }
});

test("hourly feature disclosure uses one compact mobile section", () => {
  const source = read("app/discover/place/client-page.tsx");
  assert.match(source, /<h2>\{translate\("מאפייני המקום"\)\}<\/h2>/);
  assert.match(source, /<UnifiedAmenityList items=\{details\.amenities\} groups=\{details\.amenityGroups\} \/>/);
});

test("vacation geography starts closed and keeps approved links in a scrollable overlay", () => {
  const component = read("app/components/vacation-geography-nav.tsx");
  const css = read("app/worlds/vacations/styles/world-owned.css");
  assert.equal((component.match(/<details name=\{group\}>/g) || []).length, 2);
  assert.doesNotMatch(component, /<details open>/);
  assert.match(css, /\.vacation-geography-nav__links \{[^}]*position: absolute;[^}]*overflow: auto/);
  assert.match(css, /\.vacation-results-heading \{[^}]*position: relative/);
  assert.match(css, /\.vacation-geography-nav__links \{[^}]*inset-inline-start: 0;[^}]*display: grid;/);
});

test("venue recovery validates source identity, respects supplier suppression and preserves unit facts", () => {
  const sourceUrl = "https://www.vii.co.il/events/Ilul_resort";
  const base = { slug: "event-1503", image: "/venue.jpg", images: ["/venue.jpg"], features: ["Old summary"], contact: {} };
  const units = [{ id: 231, name: "Verified room", features: ["Unit feature"], images: ["/unit.jpg"] }];
  const detail = { sourceUrl, features: [], featureGroups: [], rooms: units };
  const fallback = eventLegacyVenueAmenities(base.slug, detail);
  assert.ok(fallback.groups.some(group => group.items.includes("בריכת שחייה מחוממת ומקורה")));
  const projected = projectEventPlaceDetail(base, detail);
  assert.equal(projected.featureGroups.length, 9);
  assert.ok(projected.features.includes("בריכת שחייה מחוממת ומקורה"));
  assert.ok(!projected.features.includes("Unit feature"));
  assert.deepEqual(projected.roomOptions[0].features, units[0].features);
  assert.deepEqual(projected.roomOptions[0].images, units[0].images);
  assert.deepEqual(projectEventPlaceDetail(base, { ...detail, features: ["Supplier fact"] }).features, ["Supplier fact"]);
  assert.deepEqual(projectEventPlaceDetail(base, { ...detail, sharedAmenityFallbackBlocked: true }).features, []);
  assert.equal(eventLegacyVenueAmenities("event-464", detail), undefined);
  assert.equal(eventLegacyVenueAmenities(base.slug, { ...detail, sourceUrl: "https://www.vii.co.il/events/changed" }), undefined);
});
