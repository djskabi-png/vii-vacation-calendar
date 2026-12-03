import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("every bundled hourly room keeps its own full amenity set and the place shows only shared facts", async () => {
  const { getHourlyDetails } = createSourceLoader()("app/data/hourly-details.ts");
  const { places } = JSON.parse(await read("app/data/sergey-hourly-catalog.json"));
  assert.ok(places.length >= 50);
  for (const place of places) {
    const projected = getHourlyDetails({ id: place.id, description: place.description, features: ["listing-preview-only"] }, place);
    assert.deepEqual(projected.amenities, place.features);
    assert.equal(projected.stayOptions.length, place.rooms.length);
    for (const room of place.rooms) {
      const option = projected.stayOptions.find(option => option.roomId === room.id);
      assert.deepEqual(option?.amenities, room.features);
      assert.deepEqual(option?.amenityGroups, room.featureGroups);
    }
    const common = projected.amenityGroups.find(group => group.title === "בכל החדרים");
    if (common) assert.ok(common.items.every(item => place.rooms.every(room => room.features.includes(item))));
  }
});

test("hourly detail keeps every supplier place album and exact legacy shared groups", async () => {
  const { getHourlyDetails } = createSourceLoader()("app/data/hourly-details.ts");
  const { places } = JSON.parse(await read("app/data/sergey-hourly-catalog.json"));
  const legacy = JSON.parse(await read("app/data/legacy-hourly-amenities.json"));
  assert.equal(Object.keys(legacy).length, 54);
  const client = await read("app/discover/place/client-page.tsx");
  assert.match(client, /if \(item\.world === "hourly"\) return;[\s\S]*?\/api\/vii\/card-galleries/);
  assert.match(client, /fetch\(`\/api\/catalog\?world=rooms&id=/);
  assert.match(client, /galleryGroups: activeHourlyGallery\?\.galleryGroups \?\? hourlyDetails\?\.galleryGroups/);
  for (const id of ["hourly-2712", "hourly-2305", "hourly-475", "hourly-1514"]) {
    const place = places.find(row => row.id === id);
    const item = {id, description: place.description, features: [], images: place.images};
    const details = getHourlyDetails(item, place);
    assert.equal(details.galleryGroups[0].id, place.galleryGroups.find(group => /^(כללי|גלריה כללית)$/.test(group.title)).id, id);
    assert.deepEqual(new Map(details.galleryGroups.map(group => [group.id, group])), new Map(place.galleryGroups.map(group => [group.id, group])), id);
    assert.deepEqual(details.galleryImages, [...new Set(details.galleryGroups.flatMap(group => group.images))], id);
    if (id === "hourly-2712") assert.equal(details.galleryImages.length, 21);
    if (id === "hourly-1514") assert.equal(details.galleryGroups.length, 4);
    if (!legacy[id]) continue;
    assert.deepEqual(details.amenityGroups, legacy[id]);
    const roomsById = new Map(place.rooms.map(room => [room.id, room]));
    assert.deepEqual(details.stayOptions.map(room => room.images || []), details.stayOptions.map(room => roomsById.get(room.roomId).images || []));
    const currentGroups = [{title: "מקור הספק", items: ["מתקן מאומת"]}];
    const current = getHourlyDetails(item, {...place, featureGroups: currentGroups});
    assert.deepEqual(current.amenityGroups[0], currentGroups[0]);
    assert.ok(!current.amenityGroups.includes(legacy[id][0]));
  }
});

test("a room-owned album duplicate stays outside the complex even if its photos overlap", () => {
  const { hourlyPlaceGallery } = createSourceLoader()("app/lib/hourly-place-gallery.ts");
  const standalone = { id: "1", title: "חצר המתחם", images: ["shared", "courtyard"] };
  const room = { id: "2", title: "סוויטה", images: ["shared", "room-only"] };
  const general = { id: "3", title: "גלריה כללית", images: ["cover"] };
  assert.deepEqual(hourlyPlaceGallery({
    images: ["room-only", "shared", "cover", "courtyard"],
    galleryGroups: [standalone, room, general],
    rooms: [{ galleryGroups: [room] }],
  }), { images: ["cover", "shared", "courtyard"], galleryGroups: [general, standalone] });
  assert.deepEqual(hourlyPlaceGallery({ images: ["old", "old"] }), { images: ["old"], galleryGroups: [] });
});

test("hourly cards use one stretched place link and keep contacts separate", async () => {
  const card = await read("app/components/discovery-card.tsx");
  const styles = await readEffectiveWorldCss();
  assert.doesNotMatch(card, /className="discovery-card__details"/);
  assert.match(card, /className="discovery-card__stretched-link"/);
  assert.match(card, /target\.closest\("a,button,input,select,textarea,\[role='button'\]"\)/);
  assert.match(card, /window\.open\(detailsHref, "_blank", "noopener,noreferrer"\)/);
  assert.match(card, /<CardContactActions[^>]+world="hourly"/s);
  assert.match(card, /showAllImages=\{item\.world === "hourly"\}/);
  assert.doesNotMatch(styles, /\.discovery-card__stretched-link::after[^}]+inset:0/s);
  const protectedControls = styles.match(/\.discovery-card :is\(([^)]*)\)[^{]*\{[^}]*z-index:2/s)?.[1] || "";
  assert.match(protectedControls, /\.preview-card-gallery/);
  assert.match(protectedControls, /\.favorite-button/);
  assert.match(protectedControls, /\.card-contact-actions/);
  assert.doesNotMatch(protectedControls, /\.discovery-card__chips|\.discovery-card__hourly-footer/);
});

test("hourly detail breadcrumbs include distinct area and city landings in UI and schema", async () => {
  const client = await read("app/discover/place/client-page.tsx");
  const page = await read("app/discover/place/[id]/page.tsx");
  const landings = await read("app/data/world-search-landings.ts");
  assert.match(landings, /export function hourlyBreadcrumbsForLocation/);
  assert.match(landings, /orderedPlaceLocations\(area, location\)/);
  assert.match(client, /\.\.\.localizedBreadcrumbs\(hourlyBreadcrumbsForLocation\(item\.area, item\.location\), breadcrumbPrefix\.hourly\)/);
  assert.match(page, /breadcrumbSchema\(itemBreadcrumbs\)/);
  assert.match(page, /\.\.\.hourlyBreadcrumbsForLocation\(item\.area, item\.location\)/);
});

test("hourly detail groups rooms, verified rates and amenities into polished sections", async () => {
  const client = await read("app/discover/place/client-page.tsx");
  const styles = await readEffectiveWorldCss();
  for (const marker of ["hourly-overview", "hourly-room-grid", "hourly-room-card", "hourly-contact-card"]) {
    assert.match(client, new RegExp(marker));
    assert.match(styles, new RegExp(`\\.${marker}`));
  }
  assert.match(client, /<UnifiedAmenityList items=\{details\.amenities\} groups=\{details\.amenityGroups\} \/>/);
  assert.match(client, /<UnifiedAmenityList items=\{option\.amenities\} groups=\{option\.amenityGroups\} groupHeading="h4" \/>/);
  assert.match(styles, /\.unified-amenities__list/);
  assert.match(client, /for \(const rate of details\.rates\)/);
  assert.match(client, /rateRows\.set/);
  assert.doesNotMatch(client, /מה אומרים בשיחה\?/);
});
