import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("vacation date launcher sits immediately above the verified unit inventory", async () => {
  const business = await read("app/business/client-page.tsx");
  const about = business.indexOf('<section id="about"');
  const hub = business.indexOf('<VacationBookingHub', about);
  const rooms = business.indexOf('<section id="rooms"', hub);
  assert.ok(about >= 0 && hub > about && rooms > hub);
  assert.equal(business.indexOf('<VacationBookingHub', 0), hub);
  assert.doesNotMatch(business, /כל כרטיס מייצג יחידת אירוח נפרדת/);
});

test("vacation details expose direct phone and WhatsApp actions", async () => {
  const business = await read("app/business/client-page.tsx");
  assert.match(business, /phoneHref \? <DirectPhoneLink phone=\{contactVisibility\.phone \? property\.contact\?\.phone : undefined\} placeName=\{localizedPropertyName\} className="property-phone-action"/);
  assert.match(business, /placement: "property_detail"/);
  assert.doesNotMatch(business, /phoneRevealed|setPhoneRevealed|הצגת מספר/);
  assert.match(business, /ownerWhatsapp \? <WhatsAppLeadButton world=\{activeWorld\}/);
});

test("Hilat Hanof has four detailed unit galleries and full-detail controls", async () => {
  const [data, business, dialog] = await Promise.all([
    read("app/data/site-data.ts"),
    read("app/business/client-page.tsx"),
    read("app/components/unit-details-dialog.tsx"),
  ]);
  const hilat = data.slice(data.indexOf('slug: "hilat-hanof"'), data.indexOf('slug: "ar-suites"'));
  assert.equal((hilat.match(/name: "בקתה [1-4]"/g) || []).length, 4);
  assert.equal((hilat.match(/images: \["\/media\/hilat-hanof\//g) || []).length, 4);
  assert.equal((hilat.match(/featureGroups:/g) || []).length, 5);
  assert.match(business, /className="room-card__more"/);
  assert.match(business, />\{translate\("כל פרטי היחידה"\)\}<\/button>/);
  assert.match(business, /const unitTopic = unitGalleryTopicKey\(property\.roomOptions!, roomIndex\)/);
  assert.match(business, /<UnitPreviewGallery[^>]*onOpen=\{\(index\) => openGallery\("units", index, unitTopic\)\}/);
  assert.match(business, /const unitTopic = unitGalleryTopicKey\(property\.roomOptions, selectedRoomIndex\); closeUnitDetails\(\); window\.setTimeout\(\(\) => openGallery\("units", 0, unitTopic\), 0\)/);
  assert.match(dialog, /לכל תמונות היחידה/);
  assert.match(dialog, /aria-modal="true"/);
});

test("mobile gallery is a topic tour that opens a focused full-image viewer", async () => {
  const [gallery, css] = await Promise.all([
    read("app/components/gallery-experience.tsx"),
    readEffectiveWorldCss(),
  ]);
  assert.match(gallery, /story-gallery__mobile-tour/);
  assert.match(gallery, /mobileGroups\.map/);
  assert.match(gallery, /property\.galleryGroups\?\.length/);
  assert.match(gallery, /topicTabs\.map/);
  assert.match(gallery, /const resolvedTopic = resolveGalleryTopic\(allItems, requestedTopic, initialTab\)/);
  assert.match(gallery, /const \[selectedTopic, setTopic\] = useState<string \| null>\(requestedTopic \|\| null\)/);
  assert.match(gallery, /const topic = selectedTopic === requestedTopic \? resolvedTopic \|\| selectedTopic : selectedTopic/);
  assert.doesNotMatch(gallery, /defaultTopic/);
  assert.match(gallery, /const \[mobileViewer, setMobileViewer\] = useState\(false\)/);
  assert.doesNotMatch(gallery, /useState\(initialIndex > 0 \|\| initialTab !== "all"\)/);
  assert.match(gallery, /setMobileViewer\(true\)/);
  assert.match(gallery, /function selectTab\([\s\S]*?setMobileViewer\(false\)/);
  assert.match(gallery, /חזרה לגלריה/);
  assert.match(css, /\.story-gallery__mobile-tour section > div \{ display: grid; grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media \(max-width: 760px\) \{[\s\S]*?\.story-gallery__story,\s*\.story-gallery__grid \{ display: none !important; \}[\s\S]*?\.story-gallery__mobile-tour \{ display: grid;/);
  assert.match(css, /\.story-gallery__mobile-stage \{\s*display: none;\s*min-height: 0;/);
  assert.match(css, /\.story-gallery__mobile-stage\.is-viewer \{[\s\S]*?display: block;[\s\S]*?overflow: hidden;/);
  assert.match(css, /\.story-gallery__mobile-tour button:first-child:nth-last-child\(odd\) \{\s*grid-column: auto;\s*aspect-ratio: 1 \/ \.78;/);
  assert.match(css, /\.story-gallery__tabs button\[aria-pressed="true"\] \{\s*color: white;\s*border-color: #25a9b8;\s*background: #087f8e;/);
  assert.match(css, /\.story-gallery__tabs button\[aria-pressed="true"\] small \{\s*background: #075d69;/);
});

test("gallery React keys distinguish legitimate repeated supplier photos", async () => {
  const [gallery, business] = await Promise.all([
    read("app/components/gallery-experience.tsx"),
    read("app/business/client-page.tsx"),
  ]);
  assert.match(gallery, /function galleryItemKey\(item: GalleryItem, index: number\)/);
  assert.match(gallery, /`\$\{item\.category\}:\$\{item\.topicKey \|\| item\.topic\}:\$\{index\}:\$\{item\.src\}`/);
  assert.doesNotMatch(gallery, /key=\{item\.src\}/);
  assert.doesNotMatch(gallery, /key=\{`mobile-\$\{item\.src\}`\}/);
  assert.doesNotMatch(gallery, /key=\{video\.src\}/);
  assert.doesNotMatch(business, /key=\{photo\.src\}/);
  assert.equal((gallery.match(/galleryItemKey\(item, index\)/g) || []).length, 2);
});

test("every public place gallery caller uses the shared mobile overview", async () => {
  const [business, eventPlace, discoveryPlace] = await Promise.all([
    read("app/business/client-page.tsx"),
    read("app/events/place/client-page.tsx"),
    read("app/discover/place/client-page.tsx"),
  ]);
  for (const caller of [business, eventPlace, discoveryPlace]) {
    assert.match(caller, /import \{ GalleryExperience \}/);
    assert.match(caller, /<GalleryExperience/);
    assert.match(caller, /initialIndex=\{galleryStart\}/);
    assert.match(caller, /initialTab=\{galleryTab\}/);
  }
});

test("guest gallery plus opens the accessible review and photo studio", async () => {
  const [gallery, studio] = await Promise.all([
    read("app/components/gallery-experience.tsx"),
    read("app/components/guest-review-studio.tsx"),
  ]);
  assert.match(gallery, /className="story-gallery__guest-add"[^>]*onClick=\{onAddGuestContent\}/);
  assert.match(studio, /<dialog[^>]*className="review-studio"[^>]*aria-label=/);
  assert.match(studio, /dialog\.showModal\(\)/);
  assert.match(studio, /className="review-upload review-upload--photos"/);
});

test("review display and add-review flow cover every public place family", async () => {
  const [business, eventPlace, discoveryPlace, trailPlace, discoveryCard] = await Promise.all([
    read("app/business/client-page.tsx"),
    read("app/events/place/client-page.tsx"),
    read("app/discover/place/client-page.tsx"),
    read("app/trails/[slug]/page.tsx"),
    read("app/components/discovery-card.tsx"),
  ]);
  assert.match(business, /<GuestReviewStudio[^>]*open=\{reviewOpen\}/);
  assert.match(eventPlace, /<GuestReviewStudio/);
  assert.match(discoveryPlace, /<GuestReviewStudio/);
  assert.match(trailPlace, /<GuestReviewStudio[^>]*subjectType="trail"/);
  assert.match(discoveryCard, /href=\{`\/discover\/place\/\$\{item\.id\}`\}/);
});
