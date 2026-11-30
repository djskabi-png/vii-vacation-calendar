import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { clearCalendarObservation, readCalendarObservations, recordCalendarObservation, stayCalendarPhoneOnly } from '../app/lib/stay-calendar-operations.ts';

test('missing supplier calendar is phone-only only with affirmative source evidence', () => {
  assert.equal(stayCalendarPhoneOnly('supplier_http_409_booking_not_supported', true), true);
  assert.equal(stayCalendarPhoneOnly('supplier_http_404_not_found', false), true);
  for (const flag of [null, true]) assert.equal(stayCalendarPhoneOnly('supplier_http_404_not_found', flag), false);
  for (const diagnostic of ['supplier_timeout', 'supplier_http_503', 'supplier_http_409_conflict', 'schema_day_rules']) {
    assert.equal(stayCalendarPhoneOnly(diagnostic, false), false);
  }
});

test('staff can read recorded provider faults by place and verified recovery clears them', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT);
      INSERT INTO supplier_catalog_state VALUES ('vacations','active');
      INSERT INTO supplier_catalog_entries VALUES ('vacations','active',279,'{"name":"מקום בדיקה"}');`);
    const db = { prepare(sql) {
      const statement = sqlite.prepare(sql);
      const bind = (...args) => ({ run: async () => statement.run(...args), all: async () => ({ results: statement.all(...args) }) });
      return { ...bind(), bind };
    } };
    await recordCalendarObservation(db, 279, 'supplier_http_404_not_found', true);
    const [saved] = await readCalendarObservations(db);
    assert.equal(saved.name, 'מקום בדיקה');
    assert.equal(saved.state, 'phone_only');
    await recordCalendarObservation(db, 279, 'supplier_timeout', false);
    assert.equal((await readCalendarObservations(db))[0].state, 'needs_verification');
    await clearCalendarObservation(db, 279, new Date(Date.now() + 1000).toISOString());
    assert.deepEqual(await readCalendarObservations(db), []);
  } finally { sqlite.close(); }
});
