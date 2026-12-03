import assert from "node:assert/strict";
import test from "node:test";
import { approvedFacilitiesPlace, projectVerifiedFacilities } from "../app/business/verified-property-facilities.ts";
import { projectRoomDescriptions } from "../app/business/verified-room-descriptions.ts";

const site = approvedFacilitiesPlace("vacation-11");
const group = (title, ...items) => ({ title, items });
function project(rooms, summary = {}, descriptions) {
  return projectVerifiedFacilities(site, { supplierId: 11, detail: { rooms }, summary }, undefined, descriptions);
}

test("bedroom shower evidence survives, with room-level aliases counted only once", () => {
  const actual = project([
    { name: "צימר 1", featureGroups: [group("חדרי הרחצה", "מקלחון"), group("חדר שינה 1", "מקלחון", "חדר רחצה פרטי")] },
    { name: "צימר 2", featureGroups: [group("מתחם חיצוני", "מקלחון חיצוני"), group("חדר שינה", "חדר שירותים")] },
    { name: "צימר 3", featureGroups: [group("חדר שינה", "מקלחון")] },
  ]);
  assert.equal(actual.showers, undefined);
  assert.equal(actual.showerMinimum, 2);
  assert.equal(actual.bathroomMinimum, 1);
  assert.deepEqual(actual.locations["מקלחון"].rooms, ["צימר 1", "צימר 3"]);
  assert.equal(actual.groups.filter(({ title, items }) => title === "חדרי הרחצה" && items.includes("מקלחון")).length, 1);
});

test("explicit counts beat derived minimums and unreported counts remain unknown", () => {
  const explicit = project([{ name: "וילה", showers: 3, bathrooms: 2, featureGroups: [group("חדר שינה", "מקלחון")] }]);
  assert.equal(explicit.showers, 3);
  assert.equal(explicit.bathrooms, 2);
  assert.equal(explicit.showerMinimum, undefined);
  assert.equal(explicit.bathroomMinimum, undefined);
  const omitted = project([{ name: "חדר", featureGroups: [group("מתחם חיצוני", "מקלחת חיצונית"), group("חדר שינה", "חדר שירותים")] }]);
  assert.equal(omitted.showerMinimum, undefined);
  assert.equal(omitted.bathroomMinimum, undefined);
});

test("the supplier attribute ID pairs a description with its name and its own unit only", () => {
  const taxonomy = {
    amenities: [{ id: 184, title: "מסך טלויזיה LCD", categoryID: 1 }, { id: 145, title: "מיטה זוגית", categoryID: 1 }],
    amenity_categories: [{ categoryID: 1, categoryName: "מפרט הצימר" }],
  };
  const tv = "50 אינץ' - טלוויזיה חכמה";
  const pairs = projectRoomDescriptions({ rooms: [{ roomID: 39, amenities: [
    { id: 184, description: tv }, { id: 145, description: "160 × 200" }, { id: 999, description: "לא ידוע" },
  ] }, { roomID: 40, amenities: [{ id: 184, description: "תיאור פרטי", shown: false }] }] }, taxonomy);
  const actual = project([
    { id: 39, name: "צימר 1", featureGroups: [group("מפרט הצימר", tv, "160 × 200"), group("חדר שינה", "מסך LCD", "מיטה זוגית")] },
    { id: 40, name: "צימר 2", featureGroups: [group("חדר שינה", "מסך LCD")] },
  ], {}, pairs);
  assert.equal(actual.locations[tv], undefined);
  assert.equal(actual.locations["160 × 200"], undefined);
  assert.deepEqual(actual.locations["מסך טלוויזיה LCD"].details, [{ text: tv, rooms: ["צימר 1"] }]);
  assert.deepEqual(actual.locations["מיטה זוגית"].details, [{ text: "160 × 200", rooms: ["צימר 1"] }]);
});

test("an orphaned dimension stays out of the amenity list until there is an authoritative pairing", () => {
  const actual = project([{ name: "צימר 1", featureGroups: [group("מפרט הצימר", "200X160"), group("חדר שינה", "מיטה זוגית")] }]);
  assert.equal(actual.locations["200X160"], undefined);
  assert.deepEqual(actual.locations["מיטה זוגית"].details, []);
});

test("Hilat Hanof bed sizes follow the official bedroom records and amenity 145", () => {
  const bed = { id: 145, title: "מיטה זוגית", categoryID: 1 };
  const taxonomy = { amenities: [bed], amenity_categories: [{ categoryID: 1, categoryName: "מפרט הצימר" }] };
  const ids = [39, 40, 41, 3180];
  const descriptions = projectRoomDescriptions({ rooms: ids.map((roomID, i) => ({
    roomID,
    amenities: [{ id: bed.id, shown: true, description: i === 1 || i === 2 ? "200X160" : "" }],
    spaces: [{ title: "חדר שינה", features: [{ description: bed.title, details: i < 3 ? "160X200" : null }] }],
  })) }, taxonomy);
  assert.deepEqual(ids.map(id => descriptions[id].map(row => row.description)), [["160 × 200"], ["160 × 200"], ["160 × 200"], []]);
  const actual = project(ids.map((id, index) => ({ id, name: `צימר ${index + 1}`,
    featureGroups: [group("מפרט הצימר", ...(index < 3 ? ["200X160"] : [])), group("חדר שינה", bed.title)],
  })), {}, descriptions);
  assert.deepEqual(actual.locations[bed.title].details, [{ text: "160 × 200", rooms: ["צימר 1", "צימר 2", "צימר 3"] }]);
  assert.equal(actual.locations["200X160"], undefined);
});
