import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const business = readFileSync(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const bookingHub = readFileSync(new URL("../app/components/vacation-booking-hub.tsx", import.meta.url), "utf8");
const styles = readEffectiveWorldCss();

test("owner's public business phone uses direct dialing when contact visibility allows it", () => {
  assert.doesNotMatch(business, /phoneRevealed|setPhoneRevealed|הצגת מספר/);
  assert.match(business, /const phoneHref = contactVisibility\.phone && property\.contact\?\.phone/);
  assert.match(business, /\{phoneHref \? <DirectPhoneLink phone=\{contactVisibility\.phone \? property\.contact\?\.phone : undefined\}/);
  assert.match(business, /className="property-phone-action"/);
  assert.match(business, /placement: "property_detail"/);
});

test("date launcher uses one clear mobile hierarchy", () => {
  assert.match(bookingHub, /<strong>\{translate\("בחרו תאריכים"\)\}<\/strong>/);
  assert.match(bookingHub, /"בדיקת זמינות"/);
  assert.match(bookingHub, /\{hasDates \? <span className="vacation-booking-hub__launcher-action"><Pencil[^>]*aria-hidden="true"[^>]*\/>\{translate\("עריכה"\)\}<\/span> : null\}/);
  assert.doesNotMatch(bookingHub, />בחירה<\/span>/);
  assert.doesNotMatch(bookingHub, /vacation-booking-hub__launcher-action-short/);
  assert.doesNotMatch(bookingHub, />פירוט<\/span>/);
});

test("mobile amenities stay short until the visitor expands them", () => {
  assert.match(business, /<h2>\{translate\("מתקנים ושירותים"\)\}<\/h2>/);
  assert.match(business, /const propertyAmenityGroups = displayFeatureGroups\.map/);
  assert.match(business, /<UnifiedAmenityList groups=\{propertyAmenityGroups\} \/>/);
  assert.match(styles, /\.unified-amenities__toggle/);
  assert.doesNotMatch(business, /mobileFeaturePreview|mobileFeaturesOpen|allFeaturesOpen/);
  assert.doesNotMatch(business, /<h2>מה מחכה לכם במקום<\/h2>/);
});

test("vacation units and verified bedrooms remain separate visible sections", () => {
  assert.doesNotMatch(business, /"המקום שמזמינים"/);
  assert.doesNotMatch(business, /property\.scenario === "single" \? "פרטי המקום"/);
  assert.doesNotMatch(business, /property\.scenario === "single" \? "מקום אירוח שלם"/);
  assert.match(business, /<section id="rooms" className="units-section" aria-labelledby="units-heading-title">/);
  assert.match(business, /property\.scenario === "multi" \? "הסוויטות והיחידות" : "מבנה המקום"/);
  assert.match(business, /roomQuantity === 1 \? "יחידת אירוח אחת"/);
  assert.match(business, /units-total--single/);
  assert.match(business, /room\.featureGroups/);
  assert.match(business, /verifiedSleepingRoomsFromProperty\(\{ rooms: \[room\]/);
  assert.match(business, /<VerifiedSleepingDetails placeName=\{localizedPropertyName\} rooms=\{verifiedSleepingRooms\} \/>/);
});
