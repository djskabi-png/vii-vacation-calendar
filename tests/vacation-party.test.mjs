import assert from "node:assert/strict";
import { test } from "node:test";
import { applyVacationBedroomSelection, collapseVacationPartyRooms, isWholePropertySupplierUnit, minimumVacationBedrooms, vacationBedroomFilterUpdates, vacationRoomGuests, vacationRoomsFromSearchParams } from "../app/lib/vacation-party.ts";

test("vacation guest chooser enforces its bedroom minimum independently of supplier composition", () => {
  const url = new URLSearchParams("rooms=5&adults=2");
  assert.equal(minimumVacationBedrooms(url), 5);
  assert.equal(vacationRoomsFromSearchParams(url).length, 2);
  assert.equal(minimumVacationBedrooms(new URLSearchParams("rooms=5&bedrooms=3")), 5);
  assert.equal(minimumVacationBedrooms(new URLSearchParams("rooms=2&bedrooms=5")), 5);
  assert.equal(minimumVacationBedrooms(new URLSearchParams("rooms=12")), 12);
  assert.equal(minimumVacationBedrooms(new URLSearchParams("rooms=1")), 0);
  assert.equal(minimumVacationBedrooms(new URLSearchParams("rooms=Infinity&bedrooms=4.5")), 0);
});

test("date resubmission retains bedroom selection and weakening the filter removes conflicting rooms", () => {
  const current = new URLSearchParams("rooms=2&bedrooms=5");
  const unchanged = new URLSearchParams("from=2026-12-03&till=2026-12-05");
  applyVacationBedroomSelection(unchanged, current, 5);
  assert.equal(unchanged.get("rooms"), "2");
  assert.equal(unchanged.get("bedrooms"), "5");
  const changed = new URLSearchParams();
  applyVacationBedroomSelection(changed, current, 4);
  assert.equal(minimumVacationBedrooms(changed), 4);
  assert.deepEqual(vacationBedroomFilterUpdates(current, 0), { bedrooms: null, rooms: null });
  assert.deepEqual(vacationBedroomFilterUpdates(new URLSearchParams("rooms=5"), 4), { bedrooms: "4", rooms: null });
  assert.deepEqual(vacationBedroomFilterUpdates(current, 6), { bedrooms: "6" });
});

function params(values) {
  return new URLSearchParams(values);
}

test("vacation party defaults to one room and two adults", () => {
  assert.deepEqual(vacationRoomsFromSearchParams(params()), [{ adults: 2 }]);
});

test("vacation party preserves a multi-room search without losing children", () => {
  const rooms = vacationRoomsFromSearchParams(params({ adults: "5", children: "2", rooms: "3" }));
  assert.deepEqual(rooms, [{ adults: 2, children: 1 }, { adults: 2, children: 1 }, { adults: 1 }]);
  assert.equal(vacationRoomGuests(rooms), 7);
});

test("vacation party never creates empty rooms", () => {
  assert.deepEqual(vacationRoomsFromSearchParams(params({ adults: "2", children: "4", rooms: "5" })), [{ adults: 1, children: 2 }, { adults: 1, children: 2 }]);
});

test("whole-property request keeps the full party in one supplier unit", () => {
  assert.deepEqual(collapseVacationPartyRooms([
    { adults: 3, children: 1 }, { adults: 3, infants: 1 }, { adults: 2, children: 1 }, { adults: 2 },
  ]), [{ adults: 10, children: 2, infants: 1 }]);
});

test("whole-property supplier routing never collapses a multi-unit inventory", () => {
  assert.equal(isWholePropertySupplierUnit({ scenario: "single", units: 1 }), true);
  assert.equal(isWholePropertySupplierUnit({ scenario: "multi", units: 4 }), false);
  assert.equal(isWholePropertySupplierUnit({ scenario: "single", units: 4 }), false);
});
