import assert from "node:assert/strict";
import test from "node:test";
import hourlySource from "../app/data/sergey-hourly-catalog.json" with { type: "json" };
import spaSource from "../app/data/spaplus-public-catalog.json" with { type: "json" };
import { providerMatchesCategory } from "../app/data/provider-categories.ts";
import { spaLandings, spaSourceServiceTerms, spaItemMatches } from "../app/data/spa-landings.ts";
import { eventMatchesFeatureSelection } from "../app/lib/event-search-features.ts";
import { eventSearchFacilities } from "../app/lib/event-search-taxonomy.ts";
import { hourlySearchOffers, matchingHourlyOffers } from "../app/lib/hourly-search-offers.ts";
import { discoveryPlacePath } from "../app/lib/public-url.ts";
import { acceptsPets, matchesVacationSearchFilter } from "../app/lib/vacation-search-filter-index.ts";
import { createSourceLoader } from "./helpers/source-module-loader.mjs";

const load = createSourceLoader();
const { spaPlacesFromSites } = load("app/lib/spa-discovery-card.ts");
const { pricedSpaSearchItem } = load("app/lib/spa-search-prices.ts");
const { spaSearchStateFromValues, spaItemMatchesSearch } = load("app/data/spa-search-landings.ts");

test("hourly facilities and price come from the same room, with separate shared facilities", () => {
  const offers = hourlySearchOffers({
    features: ["חניה פרטית", "נוף לבריכה"],
    rooms: [
      { features: ["בריכה"], rates: [{ duration: "שעתיים", weekday: 550 }] },
      { featureGroups: [{ items: ["ג’קוזי זוגי"] }], rates: [{ duration: "שעתיים", weekday: 220 }] },
      { features: ["ללא חניה"], rates: [{ duration: "שעה", weekday: 10 }] },
    ],
  });
  assert.equal(matchingHourlyOffers(offers, ["pool", "jacuzzi"], 0).length, 0);
  assert.equal(matchingHourlyOffers(offers, ["pool"], 250).length, 0);
  assert.equal(matchingHourlyOffers(offers, ["parking", "jacuzzi"], 250).length, 1);
  assert.equal(matchingHourlyOffers(offers, ["parking"], 250).length, 1);
  const fromCatalog = hourlySource.places.flatMap(hourlySearchOffers);
  assert.ok(matchingHourlyOffers(fromCatalog, ["jacuzzi"], 600).length > 0);
});

test("legacy vacation labels do not upgrade narrative, views or negative pet policies into filters", () => {
  const listing = { description: "בריכה, נגיש ומקבלים בעלי חיים", features: ["נוף לבריכה", "לא מקבלים בעלי חיים"] };
  assert.equal(matchesVacationSearchFilter(listing, "pool"), false);
  assert.equal(matchesVacationSearchFilter(listing, "accessible"), false);
  assert.equal(acceptsPets(listing), false);
  assert.equal(acceptsPets({ ...listing, features: ["חיות מחמד מתקבלות"] }), true);
  assert.equal(acceptsPets({ ...listing, features: ["חיות מחמד מתקבלות"], searchFilterIds: [] }), false);
});

test("event amenities and noise policies require scoped structured labels or supplier IDs", () => {
  const listing = { features: ["בריכה", "ללא הגבלת רעש"], description: "בריכה מחוממת וג'קוזי", eventFacilityLabels: ["נוף לבריכה", "אין אופציה ללא הגבלת רעש", "בריכה לא מחוממת"] };
  assert.equal(eventMatchesFeatureSelection(listing, "ללא הגבלת רעש"), false);
  assert.equal(eventSearchFacilities(listing).includes("ג׳קוזי ספא"), false);
  assert.equal(eventSearchFacilities(listing).includes("בריכה מחוממת ומקורה"), false);
  assert.equal(eventMatchesFeatureSelection({ ...listing, eventFacilityLabels: ["ללא הגבלות רעש"] }, "ללא הגבלת רעש"), true);
  assert.equal(eventMatchesFeatureSelection({ ...listing, searchFilterIds: ["amenity-109"] }, "amenity-109"), true);
});

test("spa location prose and unverified additions cannot imply an included service", () => {
  const [plain] = spaPlacesFromSites([{
    id: 1, title: "ספא בעמק", city: "חיפה",
    shortDescription: "יש בריכה, ארוחת בוקר ולינה",
    packages: [{ title: "עיסוי זוגי", price: 180, people: 2, durationMinutes: 50 }],
    features: ["נוף לבריכה", "ללא ג'קוזי"], optionalFeatures: [{ label: "בריכה", packageId: "9999" }],
  }]);
  for (const id of ["pool", "meal", "lodging", "jacuzzi"]) {
    assert.equal(spaItemMatches(plain, spaLandings.find((facet) => facet.id === id)), false, id);
  }
  assert.deepEqual(spaSourceServiceTerms({ about: "חבילת לינה", packages: [] }), []);
});

test("spa lodging, meal, party and price must match the same supplier package and retain the date", () => {
  const [mixed] = spaPlacesFromSites([{
    id: 2, title: "ספא בחיפה", city: "חיפה",
    packages: [
      { title: "לינה בסוויטה עם ארוחת בוקר", price: 680, people: 2 },
      { title: "ארוחת בוקר ועיסוי", price: 140, people: 1 },
      { title: "לינה בסוויטה", price: 200, people: 1 },
    ],
  }]);
  const features = ["meal", "lodging"];
  assert.equal(spaItemMatchesSearch(mixed, spaSearchStateFromValues("חיפה", "single", features)), false);
  assert.equal(spaItemMatchesSearch(mixed, spaSearchStateFromValues("חיפה", "couple", features)), true);
  assert.equal(pricedSpaSearchItem(mixed, "couple", 0, 500, false, true, ["lodging"]), null);
  const priced = pricedSpaSearchItem(mixed, "couple", 0, 800, false, true, ["lodging"]);
  assert.match(priced.priceLabel, /680/);
  const link = new URL(discoveryPlacePath({ ...priced, spaRequestedDate: "2027-02-16" }), "https://example.com");
  assert.equal(link.searchParams.get("date"), "2027-02-16");
  assert.equal(link.searchParams.get("features"), "meal,lodging");
  assert.equal(link.hash, "#spa-packages");
  const known = spaPlacesFromSites([spaSource.sites.find((site) => site.id === 80)])[0];
  assert.ok(spaItemMatchesSearch(known, spaSearchStateFromValues(undefined, "couple", ["hourly-room"])));
});

test("provider categories rely on assigned services rather than profile descriptions", () => {
  const item = { id: "new-provider", name: "צילום חתונות", area: "אוכל", description: "קייטרינג וקוקטיילים", features: ["שף"] };
  assert.equal(providerMatchesCategory(item, "food"), false);
  assert.equal(providerMatchesCategory(item, "all"), true);
  assert.equal(providerMatchesCategory({ ...item, area: "שפים ואוכל" }, "food"), true);
  assert.equal(providerMatchesCategory({ ...item, id: "argaman-events" }, "photo"), true);
  assert.equal(providerMatchesCategory({ ...item, id: "argaman-events" }, "food"), false);
});
