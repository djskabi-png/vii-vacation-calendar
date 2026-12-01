import { visibleGalleryItems } from "../app/components/gallery-selection.ts";
import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { createRequire } from "node:module";

const gallery = await readFile(new URL("../app/components/property-gallery.tsx", import.meta.url), "utf8");
const galleryExperience = await readFile(new URL("../app/components/gallery-experience.tsx", import.meta.url), "utf8");
const gallerySelection = await readFile(new URL("../app/components/gallery-selection.ts", import.meta.url), "utf8");
const business = await readFile(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const events = await readFile(new URL("../app/events/place/client-page.tsx", import.meta.url), "utf8");
const css = await readEffectiveWorldCss();

test("place pages share mobile gallery arrows, position dots and touch navigation", () => {
  assert.match(business, /<PropertyGallery images=\{placeGalleryImages\}/);
  assert.match(events, /<div className="shell event-gallery-wrap">[\s\S]*?<PropertyGallery images=\{place\.images\}/);
  assert.match(galleryExperience, /onPointerDown=\{startGesture\}/);
  assert.match(galleryExperience, /onPointerUp=\{finishGesture\}/);
  assert.match(galleryExperience, /Math\.abs\(distanceX\) <= Math\.abs\(distanceY\) \* 1\.2/);
  assert.match(gallery, /property-gallery__mobile-arrow--previous/);
  assert.match(gallery, /property-gallery__mobile-arrow--next/);
  assert.match(gallery, /property-gallery__mobile-arrow--previous[^>]*disabled=\{!interactive \|\| selected === 0\}[^\n]*><ChevronRight aria-hidden="true" \/>/);
  assert.match(gallery, /property-gallery__mobile-arrow--next[^>]*disabled=\{!interactive \|\| selected >= galleryImages\.length - 1\}[^\n]*><ChevronLeft aria-hidden="true" \/>/);
  assert.match(gallery, /property-gallery__mobile-dots/);
  assert.match(gallery, /aria-live="polite"/);
  assert.match(css, /\.property-gallery button\.property-gallery__mobile-arrow/);
  assert.match(css, /\.property-gallery button\.property-gallery__mobile-arrow \{[^}]*width: 44px;[^}]*background: var\(--image-control-blue\)/);
  assert.match(css, /\.property-gallery__mobile-dots i\.is-active/);
});

test("full-screen unit galleries expose visible mobile controls and keep grid and viewer mutually exclusive", () => {
  assert.match(galleryExperience, /story-gallery__tap-icon/);
  assert.match(galleryExperience, /className="story-gallery__header-actions">\s*\{mobileViewer \? <button className="story-gallery__mobile-back"/);
  assert.match(galleryExperience, /className="sr-only" aria-live="polite">\{selected \+ 1\}\/\{visibleItems.length\}/);
  assert.doesNotMatch(galleryExperience, /story-gallery__mobile-position|story-gallery__caption|story-gallery__progress/);
  assert.match(galleryExperience, /story-gallery__workspace\$\{mobileViewer \? " is-viewer" : ""\}/);
  assert.match(css, /\.story-gallery__mobile-stage \{\s*display: none;/);
  assert.match(css, /\.story-gallery__mobile-stage\.is-viewer \{[\s\S]*?display: grid;/);
  assert.match(css, /\.story-gallery__mobile-stage \.story-gallery__tap \{[\s\S]*?width: 48px;[\s\S]*?height: 48px;/);
  assert.match(css, /\.story-gallery__workspace\.is-viewer \{\s*overflow: hidden;/);
});

test("supplier cover remains first while repeated unit media keeps one consistent unit count", () => {
  assert.match(business, /\.\.\.generalPlaceGallery\(supplierProperty\)/);
  assert.match(business, /const placeGalleryImages = property\.images;/);
  assert.match(galleryExperience, /return uniqueGalleryItems\(\[/);
  assert.match(galleryExperience, /\.\.\.groupedPlaceItems,[\s\S]*?\.\.\.ungroupedPlaceItems,[\s\S]*?\.\.\.unitItems,/);
  assert.match(gallerySelection, /const identity = `\$\{item\.category\}\\u0000\$\{keyFor\(item\)\}\\u0000\$\{item\.src\}`/);
  const scoped=[{category:"place",topic:"Suite",src:"editorial"},{category:"units",topic:"Suite",src:"room"}];
  assert.deepEqual(visibleGalleryItems(scoped,"all","Suite").map(item=>item.src),["editorial"]);
  assert.deepEqual(visibleGalleryItems(scoped,"units","Suite").map(item=>item.src),["room"]);
});

test("desktop gallery remains a five-image composition", () => {
  assert.match(gallery, /carousel \? galleryImages\.slice\(0, 1\) : galleryImages\.slice\(0, 5\)/);
  assert.match(gallery, /galleryImages\[imageIndex\(index\)\]/);
  assert.match(css, /@media \(max-width: 760px\)/);
});

test("opening a mobile gallery image uses its displayed index through the last vacation and event photos", () => {
  const compiled = ts.transpileModule(gallery, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const require = createRequire(import.meta.url);
  for (const count of [62, 22]) {
    for (const selected of [0, 4, 5, count - 1]) {
      const module = { exports: {} };
      const hooks = { useState: () => [selected, () => {}], useRef: (value) => ({ current: value }), useEffect: () => {} };
      const fixture = {
        react: hooks,
        "./responsive-card-image": { ResponsiveCardImage: () => null },
        "./gallery-action-content": { GalleryActionContent: () => null },
        "./use-preview-gallery": { PreviewGalleryStatus: () => null },
        "./slider-rail-controls": { boundedSliderIndex: (current, direction, length) => Math.max(0, Math.min(Math.max(0, length - 1), current + direction)) },
        "../lib/responsive-media": { cardImageWidths: [384, 640, 750, 828], heroImageWidths: [640, 1080, 1200, 1920] },
        "../lib/preview-image-loader": {},
        "../i18n/locale-provider": { useSiteLanguage: () => ({ language: "he" }) },
      };
      new Function("require", "module", "exports", compiled)((name) => fixture[name] || require(name), module, module.exports);
      const images = Array.from({ length: count }, (_, i) => `https://example.com/photo-${i}.jpg`);
      let opened;
      const tree = module.exports.PropertyGallery({ images, name: "מקום", onOpen: (index) => { opened = index; } });
      const buttons = tree.props.children[0];
      assert.equal(buttons.length, 5);
      const button = buttons[selected < 5 ? selected : 0];
      const image = button.props.children[0];
      assert.equal(image.props.src, images[selected]);
      assert.equal(image.props.alt, `מקום, תמונת המקום ${selected + 1}`);
      assert.equal(button.props["aria-label"], `פתיחת גלריית מקום, תמונה ${selected + 1}`);
      button.props.onClick({ detail: 1 });
      assert.equal(opened, selected);
    }
  }
});
test("gallery controls point toward the correct side in RTL and LTR", () => {
  assert.match(css, /\[dir="ltr"\] \.property-gallery__mobile-arrow svg \{ transform: scaleX\(-1\); \}/);
  assert.match(css, /\.story-gallery__tap::before\s*\{\s*direction:\s*ltr;\s*unicode-bidi:\s*isolate;/);
});
