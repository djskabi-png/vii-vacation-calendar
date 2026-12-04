import assert from 'node:assert/strict';
import test from 'node:test';
import { GET } from '../app/api/spa/search-availability/route.ts';
import { cachedDiscovery } from '../app/lib/discovery-offer-cache.ts';
import { eventDealDate } from '../app/lib/event-deal-dates.ts';
import { SPA_DISCOVERY_POLICY, spaDiscoveryAvailabilityCacheKey } from '../app/lib/spa-discovery-cache-key.ts';

const request = date => GET(new Request(`https://example.test/api/spa/search-availability?date=${date}`));

test('SPA search reads accepted inventory, distinguishes missing dates from zero slots, and skips dates outside coverage', async () => {
  const first = eventDealDate(0);
  const last = eventDealDate(5);
  const next = eventDealDate(6);
  assert.deepEqual(await (await request(next)).json(), { mode: 'browse' });
  assert.equal((await request('2026-02-30')).status, 400);
  assert.equal((await request(last)).status, 503);

  await cachedDiscovery({ key: spaDiscoveryAvailabilityCacheKey, policy: SPA_DISCOVERY_POLICY, db: null, validate: Array.isArray, load: async () => [
    { date: first, siteID: 12, available: 0 },
    { date: last, siteID: 12, available: 0 },
    { date: last, siteID: 35, available: 3 },
    { date: last, siteID: 35, available: 1 },
  ] });
  assert.deepEqual(await (await request(first)).json(), { mode: 'check', availableSiteIds: [] });
  const response = await request(last);
  assert.equal(response.headers.get('X-VII-Discovery-Cache'), 'fresh');
  assert.deepEqual(await response.json(), { mode: 'check', availableSiteIds: [35] });
  assert.equal((await request(eventDealDate(2))).status, 503);
});
