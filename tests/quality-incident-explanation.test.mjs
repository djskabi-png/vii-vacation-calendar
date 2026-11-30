import assert from 'node:assert/strict';
import test from 'node:test';
import { explainQualityIncident } from '../app/admin/quality/incident-explanation.ts';

test('quality notices distinguish missing visible content from a service returning an error', () => {
  const page = explainQualityIncident({ checkId: 'place.vacation.sleeping-fallback',
    route: '/business?id=vacation-2574', lastObserved: '200 text/html; missing:id="sleeping"|איפה תשנו?|חדר שינה אחד' }, 'עמודי מקום');
  assert.deepEqual(page.missing, ['איפה תשנו?', 'חדר שינה אחד']);
  assert.equal(page.placeId, '2574');
  const amenities = explainQualityIncident({ checkId: 'api.vacation.amenity-groups',
    route: '/api/vii/business-amenities?id=2483&v=3', lastObserved: '503 application/json; missing:מתחם חיצוני' }, 'עמודי מקום');
  assert.match(amenities.statusText, /503/);
  assert.deepEqual(amenities.missing, []);
  assert.equal(amenities.href, '/business?id=vacation-2483');
});

test('external or malformed incident routes do not become navigation targets', () => {
  for (const route of ['//example.com', '/\\example.com', 'https://example.com', '/invalid route']) {
    const view = explainQualityIncident({ checkId: 'unknown', route, lastObserved: 'timeout' }, 'חיפוש');
    assert.equal(view.href, null);
    assert.match(view.statusText, /תום הזמן/);
  }
});
