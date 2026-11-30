import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";

const business = readFileSync(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const hub = readFileSync(new URL("../app/components/vacation-booking-hub.tsx", import.meta.url), "utf8");

test("actual place resolver carries published capability and contact onto bundled product copy", async () => {
  const bundled = { slug: "vacation-2449", description: "Bundled detail", onlineAvailability: true, onlinePrices: true, contact: { phone: "old" } };
  let published = [{ onlineAvailability: false, onlinePrices: false, contact: { phone: "current" } }];
  const load = createSourceLoader({
    "../data/supplier-legacy-links": { supplierLegacySlug: () => undefined, unavailableLegacySearchHref: () => undefined },
    "./server-request-reads.ts": { readOnceInServerRequest: (_key, load) => load() },
    "../data/supplier-display-text": { supplierDisplayDescription: property => property.description },
    "./public-catalog-read.ts": {
      bundledPublicCatalogSelectedSummaries: async () => [bundled],
      publicCatalogSelectedSummaries: async (_world, ids) => { assert.deepEqual(ids, [2449]); return published; },
    },
  });
  const { resolveVacationProperty } = load("app/lib/vacation-business-route.ts");
  assert.deepEqual(await resolveVacationProperty("vacation-2449"), { ...bundled, ...published[0] });
  published = [];
  assert.deepEqual(await resolveVacationProperty("vacation-2449"), bundled);
});

test("an explicitly offline supplier keeps contact-only mode while unknown capability remains checkable", () => {
  assert.match(business, /property\.onlineAvailability !== false \|\| hasVerifiedSupplierQuote/);
  assert.match(business, /supplierQuote\.status === "ready" && supplierQuote\.quote\?\.availability === "available" && \(supplierQuote\.quote\.nightlyPrice \?\? 0\) > 0/);
  assert.match(business, /onOnlineAction=\{canCheckVacationDates \? openStayCalendar : undefined\}/);
  assert.match(business, /!canCheckVacationDates \? <div className="room-card__contact-actions">/);
  assert.match(business, /phone=\{property\.contact\?\.phone\}/);
});

test("contact-only mode replaces date editing with clear phone and WhatsApp actions", () => {
  assert.match(hub, /if \(availabilityMode === "inquiry"\) return <section/);
  assert.match(hub, /המקום אינו מנהל יומן הזמנות מקוון/);
  assert.match(hub, /label=\{inquiryCopy\.call\}/);
  assert.match(hub, /buttonLabel=\{inquiryCopy\.whatsapp\}/);
  const inquiryStart = hub.indexOf('if (availabilityMode === "inquiry") return <section');
  const regularLauncher = hub.indexOf('className={`vacation-booking-hub__launcher', inquiryStart);
  assert.ok(inquiryStart >= 0 && regularLauncher > inquiryStart, "contact-only return must precede the date launcher");
});

test("contact-only unit cards never inherit a positive availability state", () => {
  assert.match(business, /const roomAvailable = vacationAvailabilityMode !== "inquiry" &&/);
  assert.match(business, /const roomUnavailable = vacationAvailabilityMode !== "inquiry" &&/);
  const statusStart = business.indexOf("const roomStatus = vacationAvailabilityMode");
  const positiveStatus = business.indexOf('"יש זמינות בתאריכים שבחרתם"', statusStart);
  assert.ok(statusStart >= 0 && positiveStatus > statusStart, "inquiry state must be resolved before any positive availability copy");
  assert.match(business, /vacationAvailabilityMode === "inquiry"[\s\S]*?\? unitCopy\.inquiry[\s\S]*?: availableIdenticalUnits/);
});

test("every vacation WhatsApp action reuses the green card action", () => {
  assert.match(hub, /buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-hub__inquiry-whatsapp"/);
  assert.match(hub, /buttonClassName="stay-card__contact stay-card__contact--whatsapp vacation-booking-dialog__whatsapp"/);
  assert.match(business, /buttonLabel=\{translate\("שלחו הודעה בוואטסאפ"\)\} buttonClassName="stay-card__contact stay-card__contact--whatsapp"/);
  assert.doesNotMatch(business, /buttonLabel=\{unitCopy\.enquire\} buttonClassName="button primary"/);
});
