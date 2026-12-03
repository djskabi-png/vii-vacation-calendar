import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { eventGalleryCover, projectEventGallery, projectEventPlaceDetail } from "../app/lib/event-place-detail.ts";

const client = fs.readFileSync(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8");
const projector = fs.readFileSync(new URL("../app/lib/event-place-detail.ts", import.meta.url), "utf8");
const gallery = fs.readFileSync(new URL("../app/components/gallery-experience.tsx", import.meta.url), "utf8");
const gallerySelection = fs.readFileSync(new URL("../app/components/gallery-selection.ts", import.meta.url), "utf8");
const booking = fs.readFileSync(new URL("../app/components/vacation-booking-hub.tsx", import.meta.url), "utf8");
const publicCatalogRead = fs.readFileSync(new URL("../app/lib/public-catalog-read.ts", import.meta.url), "utf8");
const businessClient = fs.readFileSync(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const catalogRoute = fs.readFileSync(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8");
const details = JSON.parse(fs.readFileSync(new URL("../app/data/sergey-place-details.json", import.meta.url), "utf8")).details;

test("an explicitly empty venue list does not duplicate space amenities from an older summary", () => {
  const base = { features: ["בריכה"], featureGroups: [{ title: "מתקנים", items: ["בריכה"] }], images: [] };
  const detail = { images: [], rooms: [{ name: "חלל אירוע", quantity: 1, features: ["בריכה"] }] };
  const current = projectEventPlaceDetail(base, { ...detail, features: [], featureGroups: [] });
  assert.deepEqual(current.features, []);
  assert.deepEqual(current.roomOptions[0].features, ["בריכה"]);
  assert.deepEqual(projectEventPlaceDetail(base, detail).features, []);
  assert.deepEqual(projectEventPlaceDetail(base).features, []);
  assert.deepEqual(projectEventPlaceDetail(base, { ...detail, features: ["בריכה במתחם"] }).features, ["בריכה במתחם"]);
});

test("event projection preserves supplier gallery groups, grouped facilities and room measurements", () => {
  assert.match(projector, /const gallery = acceptedEventGallery\(detail\) \?\? base/);
  assert.match(projector, /roomOptions: roomOptions\.length \? roomOptions : base\.roomOptions/);
  assert.match(projector, /builtArea: room\.builtArea/);
  assert.match(projector, /totalArea: room\.totalArea/);
  assert.match(client, /const eventAmenityGroups = useMemo/);
  assert.match(client, /completeFeatureGroups\(room\.featureGroups, room\.features\)/);
  assert.match(client, /שטח בנוי/);
  assert.match(client, /שטח כללי/);
});

test("current event galleries do not append retired bundled photos", () => {
  const base = {
    image: "/retired-cover.jpg",
    images: ["/retired-cover.jpg", "/retired-room.jpg"],
    galleryGroups: [{ title: "כללי", images: ["/retired-cover.jpg"] }],
  };
  const current = { images: ["/current-photo.jpg"], galleryGroups: [{ title: "כללי", images: ["/current-cover.jpg"] }] };
  assert.deepEqual(projectEventGallery(base, current).images, ["/current-cover.jpg", "/current-photo.jpg"]);
  assert.deepEqual(projectEventGallery(base, { images: current.images }).images, current.images);
  assert.equal(projectEventGallery(base, { images: [], galleryGroups: [{ title: "מקום האירוע", images: current.images }] }).image, current.images[0]);
  assert.deepEqual(projectEventGallery(base, { images: [] }).images, base.images);
});

test("event 1503 shares the first general gallery photo and preserves the named albums", () => {
  const detail = { ...details["event-1503"], name: "אחוזת אילול ריזורט" };
  const base = { image: detail.images[0], images: detail.images.slice(0, 5) };
  const cover = "/api/vii/media/99668a4990dfe2f.jpg";
  assert.notEqual(base.image, cover);
  assert.equal(eventGalleryCover(base, detail), cover);
  const projected = projectEventPlaceDetail(base, detail);
  assert.equal(projectEventPlaceDetail(projectEventGallery(base, detail)).images[0], cover);
  assert.equal(projected.image, cover);
  assert.equal(projected.images[0], cover);
  assert.equal(projected.galleryGroups[0].images[0], cover);
  assert.deepEqual(projected.galleryGroups.slice(1), detail.galleryGroups.filter(group => group.title !== "כללי"));
  assert.equal(eventGalleryCover(base, { images: ["/fallback.jpg"] }), "/fallback.jpg");
});

test("supplier-defined gallery topics remain distinct even when one image belongs to several topics", () => {
  assert.match(gallerySelection, /const identity = `\$\{item\.category\}\\u0000\$\{keyFor\(item\)\}\\u0000\$\{item\.src\}`/);
  assert.match(gallery, /property\.images\.filter\(\(src\) => !groupedSources\.has\(src\)\)/);
  assert.match(gallery, /topic: "תמונות נוספות"/);
  for (const id of ["event-2", "event-65", "event-70", "event-124", "event-210"]) {
    const detail = details[id];
    assert.ok(detail.galleryGroups.length, `${id} must keep supplier gallery groups`);
    const memberships = detail.galleryGroups.reduce((sum, group) => sum + group.images.length, 0);
    assert.ok(memberships >= detail.images.length, `${id} must not lose grouped gallery membership`);
  }
});

test("accepted runtime detail is normalized to immutable local media before bundled groups are merged", () => {
  assert.match(publicCatalogRead, /import \{ localGalleryMediaUrl \} from "\.\/legacy-gallery-media\.ts"/);
  assert.match(publicCatalogRead, /function normalizedMediaArray/);
  assert.match(publicCatalogRead, /normalizedMediaArray\(accepted\.images\)/);
  assert.match(publicCatalogRead, /normalizedMediaArray\(bundled\.images\)/);
  assert.match(publicCatalogRead, /normalizedMediaArray\(room\.images\)/);
  assert.match(publicCatalogRead, /normalizedMediaArray\(fallback\.images\)/);
});

test("catalog lookup and place pages share the same canonical runtime detail merge", () => {
  assert.match(catalogRoute, /mergeBundledDetail\(entry\.detail, await bundledDetail\(world, supplierId\)\)/);
  assert.match(catalogRoute, /projectSergeyPublicCatalogValue\(canonicalEntry\)/);
});

test("vacation groups use shared topics and event features retain their existing taxonomy fallback", () => {
  assert.match(businessClient, /const displayFeatureGroups = propertyAmenityGroupsForDisplay\(/);
  assert.match(businessClient, /const propertyAmenityGroups = displayFeatureGroups\.map/);
  assert.doesNotMatch(businessClient, /title: "מתקנים נוספים"/);
  assert.match(client, /function completeFeatureGroups/);
  assert.match(client, /title: "מתקנים נוספים", items: ungrouped/);
  assert.match(client, /completeFeatureGroups\(place\.featureGroups, place\.features\)/);
  assert.match(client, /const eventAmenityGroups = useMemo/);
  assert.match(client, /<UnifiedAmenityList groups=\{eventAmenityGroups\} \/>/);
  assert.doesNotMatch(projector, /detail\.rooms\.flatMap\(\(room\) => room\.features\)/);
});

test("selected place summaries use the same official public database as the catalog API", () => {
  const selectedFunction = publicCatalogRead.slice(
    publicCatalogRead.indexOf("export async function publicCatalogSelectedSummaries"),
    publicCatalogRead.indexOf("function contentTypeForWorld"),
  );
  assert.match(selectedFunction, /const \{ database: db \} = await publicCatalogDatabase\(\)/);
  assert.doesNotMatch(selectedFunction, /runtimeCatalogDatabase\(\)/);
  assert.match(selectedFunction, /readSupplierCatalogSelectedSummaries\(db, world, ids\)/);
});

test("vacation booking keeps available without price separate from unavailable and provider error", () => {
  assert.match(booking, /availability\.availability === "available"\) return nightlyPrice > 0 \? "available-price" : "available-no-price"/);
  assert.match(booking, /availabilityStatus === "error" && availability\?\.availability !== "available"\) return "check-error"/);
  assert.match(booking, /state === "available-no-price"\) return \{ title: "פנוי, המחיר דורש אישור"/);
  assert.match(booking, /state === "check-error"\) return \{ title: "לא הצלחנו לבדוק כרגע"/);
});
