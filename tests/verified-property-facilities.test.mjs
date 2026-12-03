import assert from "node:assert/strict";
import test from "node:test";
import { approvedFacilitiesPlace, projectVerifiedFacilities } from "../app/business/verified-property-facilities.ts";
import { projectBizOnlineFacilities, projectRoomDescriptions } from "../app/business/verified-room-descriptions.ts";

const site = approvedFacilitiesPlace("vacation-11");
const group = (title, ...items) => ({ title, items });
function project(rooms, summary = {}, descriptions) {
  return projectVerifiedFacilities(site, { supplierId: 11, detail: { rooms }, summary }, descriptions);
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

function projectOfficial(slug, raw, taxonomy) {
  const approved = approvedFacilitiesPlace(slug);
  const source = projectBizOnlineFacilities(approved, raw, taxonomy);
  return projectVerifiedFacilities(approved, source.entry, source.descriptions, source.sharedDescriptions);
}

test("shared attributes and spaces retain separate identities, including a non-bedroom space note", () => {
  const taxonomy = { amenities: [{ id: 142, title: "חניה פרטית" }, { id: 184, title: "מסך טלוויזיה" }] };
  const facts = projectOfficial("event-1085", { id: 1085, active: true,
    shared_amenities: [{ id: 142, description: "בחניון האורחים" }, { id: 184, shown: false }],
    rooms: [{ roomID: 2062, roomName: "רוז גולד", roomCount: 1, maxGuests: 150, amenities: [],
      spaces: [{ title: "החלל המרכזי", features: [{ description: "מרפסת", details: "עם פינת מנגל" }] }] }],
  }, taxonomy);
  assert.equal(facts.guests, 150);
  assert.equal(facts.locations["חניה פרטית"].sharedDescription, "בחניון האורחים");
  assert.deepEqual(facts.locations["חניה פרטית"].rooms, []);
  assert.equal(facts.locations["מסך טלוויזיה"], undefined);
  assert.deepEqual(facts.locations["מרפסת"].details, [{ text: "עם פינת מנגל", rooms: ["רוז גולד"] }]);
});

test("rooms with an empty taxonomy derive their facilities from spaces and preserve missing area", () => {
  const facts = projectOfficial("hourly-1011", { id: 1011, active: true, shared_amenities: [],
    rooms: [1936, 1938, 3234, 3235].map((roomID, i) => ({ roomID, roomName: `רום קלאס ${i + 1}`, roomCount: 1,
      maxGuests: 2, roomSize: i < 2 ? 25 : null,
      spaces: [{ title: "חדר שינה", features: [{ description: "חדר רחצה פרטי" }, { description: "מיטה זוגית" }] }],
    })),
  }, { amenities: [] });
  assert.equal(facts.privateBathroomUnits, 4);
  assert.equal(facts.sharedRoomArea, 25);
  assert.equal(facts.areaUnitCount, 2);
  assert(facts.locations["מיטה זוגית"].allUnits);
  assert.equal(facts.locations["אינטרנט אלחוטי (WIFI)"], undefined);
});

test("the supplier projection refuses cross-place responses and unresolved visible IDs", () => {
  const approved = approvedFacilitiesPlace("vacation-2236");
  assert.throws(() => projectBizOnlineFacilities(approved, { id: 11, active: true, rooms: [], shared_amenities: [] }, { amenities: [] }), /invalid_bizonline/);
  assert.throws(() => projectBizOnlineFacilities(approved, { id: 2236, active: true, rooms: [], shared_amenities: [123] }, { amenities: [] }), /unresolved_bizonline/);
});

test("only the confirmed supplier mapping can treat consistent unit totals as the site area", () => {
  const base = { id: 11, active: true, shared_amenities: [], rooms: [1, 2].map(roomID => ({
    roomID, roomName: `צימר ${roomID}`, roomCount: 1, roomSize: 45, totalSize: 1500, amenities: [], spaces: [],
  })) };
  const taxonomy = { amenities: [] };
  const facts = projectOfficial("vacation-11", base, taxonomy);
  assert.equal(facts.builtArea, 90);
  assert.equal(facts.totalArea, 1500);
  assert.equal(projectOfficial("vacation-2236", { ...base, id: 2236 }, taxonomy).totalArea, undefined);
  assert.equal(projectOfficial("vacation-11", {
    ...base, rooms: [base.rooms[0], { ...base.rooms[1], totalSize: 900 }],
  }, taxonomy).totalArea, undefined);
  assert.equal(projectOfficial("vacation-11", { ...base, totalSize: 900 }, taxonomy).totalArea, 900);
});
