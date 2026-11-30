import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { bookingBusinessNameSql, readVacationBookingBusinessName } from "../app/lib/booking-business-name.ts";

test("booking reports resolve legacy names by exact vacation identity and keep historical names", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT);
      CREATE TABLE supplier_catalog_archive (world TEXT, supplier_id INTEGER, summary_json TEXT);
      CREATE TABLE vii_booking_audit (id TEXT, world TEXT, place_id TEXT, place_name TEXT);
      INSERT INTO supplier_catalog_state VALUES ('vacations','active');
      INSERT INTO supplier_catalog_entries VALUES ('vacations','active',618,'{"name":"סוויטת בדיקה"}'),
        ('vacations','older',618,'{"name":"שם קודם בקטלוג"}');
      INSERT INTO supplier_catalog_archive VALUES ('vacations',618,'{"name":"שם בארכיון"}'),
        ('vacations',619,'{"name":"עסק לא פעיל"}');
      INSERT INTO vii_booking_audit VALUES ('exact','vacation','vacation-618','vacation-618'),
        ('saved','vacation','vacation-618','השם בהזמנה'), ('archive','vacation','vacation-619',''),
        ('wrong-world','spa','vacation-618','vacation-618'), ('partial','vacation','vacation-618old','vacation-618old'),
        ('missing','vacation','vacation-620','vacation-620');`);
    const resolved = sqlite.prepare(`SELECT b.id, ${bookingBusinessNameSql} AS name FROM vii_booking_audit b`).all();
    assert.deepEqual(Object.fromEntries(resolved.map(row => [row.id, row.name])), {
      exact: "סוויטת בדיקה", saved: "השם בהזמנה", archive: "עסק לא פעיל",
      "wrong-world": "vacation-618", partial: "vacation-618old", missing: "vacation-620",
    });
    const matches = sqlite.prepare(`SELECT b.id FROM vii_booking_audit b WHERE ${bookingBusinessNameSql} LIKE ?`).all("%סוויטת בדיקה%");
    assert.deepEqual(matches.map(row => row.id), ["exact"]);
    const db = { prepare: (sql) => ({ bind: (id) => ({ first: async () => sqlite.prepare(sql).get({ 1: id }) }) }) };
    assert.equal(await readVacationBookingBusinessName(db, 618), "סוויטת בדיקה");
    assert.equal(await readVacationBookingBusinessName(db, 619), "עסק לא פעיל");
    assert.equal(await readVacationBookingBusinessName(db, 620), null);
  } finally {
    sqlite.close();
  }
});
