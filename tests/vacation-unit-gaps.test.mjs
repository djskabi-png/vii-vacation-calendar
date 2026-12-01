import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { readVacationUnitGaps } from '../app/lib/vacation-unit-gaps.ts';

test('unit gaps use the active vacation generation and never borrow the property or another unit’s photos', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(`CREATE TABLE supplier_catalog_state (world TEXT, active_run_id TEXT, active_count INTEGER, accepted_at TEXT);
      CREATE TABLE supplier_catalog_entries (world TEXT, run_id TEXT, supplier_id INTEGER, summary_json TEXT, detail_json TEXT);
      INSERT INTO supplier_catalog_state VALUES ('vacations', 'active', 2, '2026-11-30'), ('rooms', 'hourly', 1, '2026-11-30'), ('events', 'active', 1, '2026-11-30');`);
    const add = sqlite.prepare('INSERT INTO supplier_catalog_entries VALUES (?, ?, ?, ?, ?)');
    const place = id => JSON.stringify({ name: `מקום ${id}` });
    const detail = rooms => JSON.stringify({ images: ['/place.jpg'], rooms });
    const photo = ['/unit.jpg'];
    const groups = [{ title: 'חדר שינה', items: ['מיטה זוגית'] }];
    add.run('vacations', 'active', 2186, place(2186), detail([
      { id: 3669, name: 'בינות תמרים', images: photo, bedrooms: 1, featureGroups: groups },
      { id: 3773, name: 'צימר דקלים', images: [], bedrooms: 0, featureGroups: [] },
      { id: 3774, name: 'יחידה עם פרטי שינה', images: [], bedrooms: 0, featureGroups: groups },
    ]));
    add.run('vacations', 'inactive', 9999, place(9999), detail([{ id: 1, name: 'ישן' }]));
    add.run('events', 'active', 9998, place(9998), detail([{ id: 1, name: 'אירוע', images: photo, featureGroups: [{ title: 'מתקנים', items: [] }] }]));
    add.run('rooms', 'hourly', 1902, JSON.stringify({ name: 'לאגו סוויט', rooms: [
      { id: 3259, name: 'סוויטת 204', images: [] }, { id: 3260, name: 'לופט גדול', images: photo, features: ['מיזוג'] },
    ] }), null);
    add.run('vacations', 'active', 2200, place(2200), detail(Array.from({ length: 22 }, (_, index) => ({
      id: index + 1, name: 'יחידה', images: photo,
    }))));
    const db = { prepare: sql => ({ bind: (...args) => ({
      first: async () => sqlite.prepare(sql).get(...args),
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    }) }) };
    const target = await readVacationUnitGaps(db, 2186, 0);
    assert.deepEqual(target.rows.map(({ unitId, missingPhotos, missingSleeping }) => [unitId, missingPhotos, missingSleeping]),
      [[3773, true, true], [3774, true, false]]);
    assert.equal(target.rows[0].placeName, 'מקום 2186');
    assert.deepEqual(target.rows.map(row => row.missingAmenities), [true, false]);
    assert.equal(target.nextOffset, null);
    const first = await readVacationUnitGaps(db, null, 0);
    assert.equal(first.nextOffset, 20);
    const second = await readVacationUnitGaps(db, null, first.nextOffset);
    assert.equal(second.rows.length, 4);
    assert.ok(second.rows.every(row => row.supplierId === 2200 && !row.missingPhotos && row.missingSleeping));
    assert.equal(second.nextOffset, null);
    const hourly = await readVacationUnitGaps(db, 1902, 0, 'rooms');
    assert.deepEqual(hourly.rows.map(({ unitId, missingPhotos, missingSleeping }) => [unitId, missingPhotos, missingSleeping]),
      [[3259, true, false]]);
    assert.equal(hourly.rows[0].missingAmenities, true);
    const events = await readVacationUnitGaps(db, 9998, 0, 'events');
    assert.deepEqual(events.rows.map(({ unitId, missingPhotos, missingSleeping, missingAmenities }) =>
      [unitId, missingPhotos, missingSleeping, missingAmenities]), [[1, false, false, true]]);
    sqlite.prepare('UPDATE supplier_catalog_entries SET detail_json = ? WHERE supplier_id = 2186').run(
      detail([{ id: 3773, name: 'צימר דקלים', images: photo, bedrooms: 1, featureGroups: groups }]),
    );
    assert.deepEqual(await readVacationUnitGaps(db, 2186, 0), { rows: [], nextOffset: null });
  } finally {
    sqlite.close();
  }
});
