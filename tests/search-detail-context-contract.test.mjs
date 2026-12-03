import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import { readMapImplementation } from "./helpers/map-implementation-source.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const search = readFileSync(new URL("../app/search/page.tsx", import.meta.url), "utf8");
const card = readFileSync(new URL("../app/components/property-card.tsx", import.meta.url), "utf8");
const map = readMapImplementation();
const businessPage = readFileSync(new URL("../app/business/page.tsx", import.meta.url), "utf8");
const business = readFileSync(new URL("../app/business/client-page.tsx", import.meta.url), "utf8");
const css = readEffectiveWorldCss();

test("search result links preserve the selected stay context", () => {
  assert.match(search, /const stay = selectedStayFor\(slug\)/);
  assert.match(search, /source: "search", from: stay\.from, till: stay\.till, guests: String\(supplierGuests\)/);
  for (const key of ["children", "infants", "rooms"]) {
    assert.match(search, new RegExp(`params\\.set\\("${key}"`));
  }
  assert.doesNotMatch(search, /params\.set\("dates"/);
  assert.match(search, /detailHref=\{detailHref\(property\.slug\)\}/);
  assert.match(search, /detailHrefForListing=\{detailHref\}/);
  assert.match(card, /const basePropertyHref = detailHref \|\|/);
  assert.match(card, /propertyDetailHref\(basePropertyHref/);
  assert.match(card, /params\.set\(key, value\)/);
  assert.doesNotMatch(card, /`\$\{basePropertyHref\}\$\{basePropertyHref\.includes\("\?"\)/);
  assert.match(map, /detailHrefForListing\?\.\(listing\.slug\)/);
});

test("business detail tolerates duplicate and malformed public query values", () => {
  assert.match(businessPage, /type QueryValue = string \| string\[\] \| undefined/);
  assert.match(businessPage, /Array\.isArray\(value\) \? value\.at\(-1\) : value/);
  assert.match(businessPage, /normalizedParams\(await searchParams\)/);
  assert.match(business, /Number\.isNaN\(arrival\.getTime\(\)\)/);
});

test("business detail shows the preserved search before availability", () => {
  assert.match(businessPage, /initialRooms=\{params\.rooms\}/);
  assert.match(businessPage, /initialSource=\{params\.source\}/);
  assert.match(business, /const hasSelectedDates = Boolean\(dateRange\.from && dateRange\.till\)/);
  assert.match(business, /<VacationBookingHub/);
  assert.match(business, /from=\{dateRange\.from\}/);
  assert.match(business, /till=\{dateRange\.till\}/);
  assert.match(business, /initialSearch=\{\{ from: dateRange\.from \|\| null, till: dateRange\.till \|\| null, flexible: null \}\}/);
  assert.match(business, /selectedPrice=\{resolvedSelectedPrice\}/);
  assert.doesNotMatch(business, /בדיקת זמינות לחיפוש הזה/);
  assert.match(business, /onlineHref=\{activeWorld === "vacation" \? \(canCheckVacationDates \? "#booking-summary" : undefined\)/);
});

test("the nightly price is a stable RTL-aware inline group", () => {
  assert.match(css, /\.stay-card__price \{ display: inline-flex;/);
  assert.match(css, /\.stay-card__price b \{[^}]*white-space: nowrap;/);
  assert.doesNotMatch(css, /\.stay-card__price b \{[^}]*text-decoration: underline/);
});

test("available dates with a quoted price lead directly to quick booking", () => {
  assert.match(card, /quickBookingReady = Boolean\(onlineBookingEligible/);
  assert.match(card, /availability === "available"/);
  assert.match(card, /roomID: resolvedAvailability\?\.supplierRoomID/);
  assert.match(card, /quickBook: "הזמנה מהירה"/);
  assert.match(card, /!quickBookingReady && !promotional && whatsapp/);
  assert.match(card, /illustrative: "1"/);
});
