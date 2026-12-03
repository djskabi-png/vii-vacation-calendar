import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readPlaceAmenityGaps } from "../app/lib/place-amenity-gaps.ts";

test("place alerts use all active catalogs and keep unit details and card highlights separate", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT, detail_json TEXT);
      INSERT INTO supplier_catalog_state VALUES ('vacations','current'), ('events','current'), ('rooms','current'), ('spa','current');`);
    const db = { prepare: sql => ({ bind: (...args) => ({
      all: async () => ({ success: true, results: sqlite.prepare(sql).all(...args) }),
    }) }) };
    const insert = sqlite.prepare("INSERT INTO supplier_catalog_entries VALUES (?, ?, ?, ?, ?)");
    const add = (world, id, summary, detail = null, generation = "current") =>
      insert.run(world, generation, id, JSON.stringify(summary), detail && JSON.stringify(detail));

    add("vacations", 2755, { name: "משק נוי", features: ["בריכה"], highlights: ["בריכה"] },
      { features: [], featureGroups: [], rooms: [{ features: ["בריכה"] }] });
    add("vacations", 2004, { name: "רפאל בכרם" }, { features: [], featureGroups: [{ items: ["חניה"] }] });
    add("vacations", 9000, { name: "הוסר", active: false }, {});
    add("vacations", 9001, { name: "דור קודם" }, {}, "retired");
    add("events", 30, { name: "אולם" }, { features: ["  "], featureGroups: ["invalid", { items: [] }] });
    add("events", 31, { name: "מתחם אירועים" }, { features: ["חניה"] });
    add("rooms", 40, { name: "לפי שעה", rooms: [{ features: ["מיזוג"] }] });
    add("rooms", 41, { name: "חדרי אירוח", featureGroups: [{ items: ["חניה"] }] });
    add("spa", 50, { title: "ספא", packages: [{ facilityIds: [9] }] });
    add("spa", 51, { title: "ספא עם מתקנים", facilityIds: [9] });

    const base = { world: null, supplierId: null, name: "", offset: 0 };
    const all = await readPlaceAmenityGaps(db, base);
    assert.deepEqual(all.rows.map(row => [row.world, row.supplierId]), [
      ["events", 30], ["rooms", 40], ["spa", 50], ["vacations", 2755],
    ]);
    assert.deepEqual(all.unavailableWorlds, []);
    assert.equal((await readPlaceAmenityGaps(db, { ...base, supplierId: 2755 })).rows[0].name, "משק נוי");
    assert.equal((await readPlaceAmenityGaps(db, { ...base, world: "vacations", name: "משק" })).rows[0].supplierId, 2755);
    assert.deepEqual((await readPlaceAmenityGaps(db, { ...base, name: "%" })).rows, []);

    for (let id = 6000; id < 6020; id++) add("vacations", id, { name: `מקום ${id}` }, {});
    const first = await readPlaceAmenityGaps(db, { ...base, world: "vacations" });
    const next = await readPlaceAmenityGaps(db, { ...base, world: "vacations", offset: first.nextOffset });
    assert.equal(first.rows.length, 20);
    assert.deepEqual(next.rows.map(row => row.supplierId), [6019]);
    assert.equal(next.nextOffset, null);

    sqlite.prepare("UPDATE supplier_catalog_entries SET detail_json = ? WHERE supplier_id = 2755")
      .run(JSON.stringify({ features: ["בריכה"] }));
    assert.deepEqual((await readPlaceAmenityGaps(db, { ...base, supplierId: 2755 })).rows, []);
    sqlite.prepare("DELETE FROM supplier_catalog_state WHERE world = 'spa'").run();
    assert.deepEqual((await readPlaceAmenityGaps(db, base)).unavailableWorlds, ["spa"]);
  } finally {
    sqlite.close();
  }
});
