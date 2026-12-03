import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readPlaceAmenityGaps } from "../app/lib/place-amenity-gaps.ts";
import { discoveryCacheIdentity } from "../app/lib/discovery-offer-cache.ts";
import { createHash } from "node:crypto";

test("place alerts separate verified shared facilities from missing information in all active catalogs", async () => {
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

    add("vacations", 2755, { name: "משק נוי", features: ["בריכה"], highlights: [{ label: "בריכה" }] },
      { summary: "לרשות האורחים חצר משותפת מלאה באטרקציות.", features: [], featureGroups: [], rooms: [{ features: ["בריכה"] }] });
    add("vacations", 2004, { name: "רפאל בכרם" }, { features: [], featureGroups: [{ items: ["חניה"] }] });
    add("vacations", 9000, { name: "הוסר", active: false }, {});
    add("vacations", 9001, { name: "דור קודם" }, {}, "retired");
    add("events", 30, { name: "אולם" }, { features: ["  "], featureGroups: ["invalid", { items: [] }] });
    add("events", 31, { name: "מתחם אירועים" }, { features: ["חניה"] });
    add("rooms", 90040, { name: "לפי שעה", rooms: [{ features: ["מיזוג"] }, { features: ["טלויזיה"] }] });
    add("rooms", 90041, { name: "חדרי אירוח", featureGroups: [{ title: "כללי", items: ["חניה"] }] });
    add("rooms", 90042, { name: "חדרים עם מאפיין משותף", rooms: [{ features: ["מיזוג"] }, { features: ["מיזוג"] }] });
    add("spa", 90050, { title: "ספא", packages: [{ facilityIds: [9] }], facilityIds: [9] });
    add("spa", 90051, { title: "ספא עם מתקנים", features: ["סאונה"] });
    add("spa", 6, { title: "ספא עם מתקנים מאומתים במקור משלים" });

    const base = { world: null, supplierId: null, name: "", offset: 0 };
    const all = await readPlaceAmenityGaps(db, base);
    assert.deepEqual(all.rows.map(row => [row.world, row.supplierId, row.evidence?.facility]), [
      ["vacations", 2755, "בריכה מחוממת ומקורה"],
    ]);
    assert.equal(all.confirmed, 1);
    assert.equal(all.unverified, 3);
    const unverified = await readPlaceAmenityGaps(db, { ...base, view: "unverified" });
    assert.deepEqual(unverified.rows.map(row => [row.world, row.supplierId, row.evidence]), [
      ["events", 30, undefined], ["rooms", 90040, undefined], ["spa", 90050, undefined],
    ]);
    assert.equal(all.checked, 10);
    assert.deepEqual(all.unavailableWorlds, []);
    assert.equal((await readPlaceAmenityGaps(db, { ...base, supplierId: 2755 })).rows[0].name, "משק נוי");
    assert.equal((await readPlaceAmenityGaps(db, { ...base, world: "vacations", name: "משק" })).rows[0].supplierId, 2755);
    assert.deepEqual((await readPlaceAmenityGaps(db, { ...base, name: "%" })).rows, []);

    add("vacations", 2759, { name: "מזהה קיים ששויך לשם אחר" }, { summary: "מטבח פרטי בתוך כל סוויטה." });
    add("vacations", 9002, { name: "בריכה בעיקרי המקום", highlights: [{ label: "בריכה" }] }, { features: ["בריכה"] });
    for (let id = 6000; id < 6020; id++) add("vacations", id, { name: `מקום ${id}` }, {});
    const first = await readPlaceAmenityGaps(db, { ...base, world: "vacations", view: "unverified" });
    const next = await readPlaceAmenityGaps(db, { ...base, world: "vacations", view: "unverified", offset: first.nextOffset });
    assert.equal(first.rows.length, 20);
    assert.equal(first.unverified, 21);
    assert.equal(first.confirmed, 1);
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

test("a place drops from the review list when its current-generation live facilities are already available", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT, detail_json TEXT);
      CREATE TABLE vii_discovery_offer_cache_v1 (cache_key TEXT, payload TEXT, checked_at INTEGER,
        stale_until INTEGER, retry_after INTEGER, lease_until INTEGER);
      INSERT INTO supplier_catalog_state VALUES ('vacations','current');
      INSERT INTO supplier_catalog_entries VALUES ('vacations','current',2755,'{"name":"משק נוי"}','{"summary":"חצר משותפת"}');`);
    const db = {
      prepare: sql => ({ bind: (...args) => ({ all: async () => ({ success: true, results: sqlite.prepare(sql).all(...args) }) }) }),
      batch: queries => Promise.all(queries.map(query => query.all())),
    };
    const token = "test-authorized-supplier";
    const credential = createHash("sha256").update(token).digest("hex");
    const key = await discoveryCacheIdentity(["business-amenities", 8, "runtime", credential, "current", "bizonline", "vacations", "he", 2755]);
    const payload = JSON.stringify({ source: "biz-shared-amenities", groups: [{ title: "מתחם חיצוני", items: ["חניה"] }] });
    const now = Date.now();
    sqlite.prepare("INSERT INTO vii_discovery_offer_cache_v1 VALUES (?,?,?,?,0,0)")
      .run(key, payload, now - 100, now + 60_000);
    const filters = { world: "vacations", supplierId: 2755, name: "", offset: 0 };
    assert.equal((await readPlaceAmenityGaps(db, filters, token)).confirmed, 0);
    assert.equal((await readPlaceAmenityGaps(db, filters, "different-credential")).confirmed, 1);
    sqlite.prepare("UPDATE vii_discovery_offer_cache_v1 SET stale_until = ?").run(now - 1);
    assert.equal((await readPlaceAmenityGaps(db, filters, token)).confirmed, 1);
  } finally {
    sqlite.close();
  }
});
