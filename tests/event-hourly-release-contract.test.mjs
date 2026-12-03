import assert from "node:assert/strict";
import {eventInquiryWhatsAppUrl} from '../app/lib/event-whatsapp-inquiry.ts';
import fs from "node:fs";
import test from "node:test";
import catalog from "../app/data/sergey-hourly-catalog.json" with { type: "json" };
import { getHourlyDetails } from "../app/data/hourly-details.ts";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("event details keep property and room feature disclosures scoped and omit redundant title action", () => {
  const source = read("app/events/place/client-page.tsx");
  assert.match(source, /const eventAmenityGroups = useMemo/);
  assert.match(source, /<section id="event-features" className="event-amenity-scopes">/);
  assert.match(source, /className="event-shared-amenities"/);
  assert.match(source, /<h2>\{verifiedFacilities \? translate\("מתקנים ושירותים"\) : eventAmenityGroups\.length \? spaceCopy\.shared : spaceCopy\.spaces\}<\/h2>/);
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
  const url = eventInquiryWhatsAppUrl({placeId:'event-test', placeName:'Venue', whatsapp:'0550000000', date:'2026-12-04', guests:'20', slot:'', eventType:'', name:'Guest', phone:'0550000001', sourcePage:'https://vii.example/events', privacyAccepted:true});
  assert.match(new URL(url).searchParams.get('text'), /תאריך: \u206604\.12\.2026\u2069/);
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
  assert.match(source, /<div id="hourly-amenities"><h2>\{translate\(verifiedFacilities \? "מתקנים ושירותים" : "מאפייני המקום"\)\}<\/h2>/);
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
