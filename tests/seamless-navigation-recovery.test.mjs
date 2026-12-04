import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { recoverRouteBoundaryOnce } from '../app/lib/navigation-recovery.ts';

const progressSource = fs.readFileSync(new URL('../app/components/navigation-progress.tsx', import.meta.url), 'utf8');
const progressCss = fs.readFileSync(new URL('../app/components/navigation-progress-style.ts', import.meta.url), 'utf8');
const warmupSource = fs.readFileSync(new URL('../app/components/smart-navigation-warmup.tsx', import.meta.url), 'utf8');
const errorSource = fs.readFileSync(new URL('../app/error.tsx', import.meta.url), 'utf8');
const globalErrorSource = fs.readFileSync(new URL('../app/global-error.tsx', import.meta.url), 'utf8');

test('route error recovery is reserved once per pathname and never loops', () => {
  const values = new Map();
  const scheduled = [];
  const storage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const recover = now => recoverRouteBoundaryOnce({
    currentHref: 'https://vii.spaplus.co/events?area=north',
    now,
    storage,
    schedule: callback => scheduled.push(callback),
    reset: () => scheduled.push('reset'),
  });
  assert.equal(recover(100_000), true);
  assert.equal(recover(100_001), false);
  assert.equal(scheduled.length, 1);
  scheduled[0]();
  assert.deepEqual(scheduled, [scheduled[0], 'reset']);
  assert.equal(recover(160_001), true);
});

test('storage denial blocks automatic recovery instead of risking a reset loop', () => {
  let reset = false;
  assert.equal(recoverRouteBoundaryOnce({
    currentHref: 'https://vii.spaplus.co/spas',
    now: 100_000,
    storage: { getItem: () => { throw new Error('denied'); }, setItem: () => undefined },
    schedule: callback => callback(),
    reset: () => { reset = true; },
  }), false);
  assert.equal(reset, false);
});

test('a boundary without a segment reset leaves document recovery available', () => {
  assert.equal(recoverRouteBoundaryOnce({
    currentHref: 'https://vii.spaplus.co/discover/place/spa-177?booking=5788',
    now: 100_000,
    storage: { getItem: () => assert.fail('no retry reservation'), setItem: () => assert.fail('no retry reservation') },
    schedule: () => assert.fail('no animation frame without a reset callback'),
    reset: undefined,
  }), false);
});

test('navigation feedback is immediate, localized, accessible and explicitly finishable', () => {
  assert.match(progressSource, /dataset\.navigationPending = "true"/);
  assert.match(progressSource, /delete document\.documentElement\.dataset\.navigationPending/);
  assert.match(progressSource, /window\.addEventListener\(NAVIGATION_END_EVENT, finish\)/);
  assert.match(progressSource, /committed !== previousCommitted/);
  assert.match(progressSource, /timer\.current = setTimeout[\s\S]*?setRetryHref\(next\.href\)[\s\S]*?NAVIGATION_RECOVERY_DELAY_MS/);
  assert.match(progressSource, /<SiteLoadingMark \/>/);
  assert.match(progressSource, /role="status"/);
  assert.match(progressSource, /className="sr-only" role="status"/);
  for (const language of ['he', 'en', 'ru', 'fr']) assert.match(progressSource, new RegExp(`${language}: \\[`));
  assert.match(progressCss, /position:fixed;z-index:10050;inset:0/);
  assert.match(progressCss, /prefers-reduced-motion:reduce/);
});

test('navigation warms a specific link on intent and route failures show recovery before terminal error', () => {
  assert.match(warmupSource, /anchor\.getAttribute\("href"\)/);
  assert.match(warmupSource, /warmup\.warm\(destination/);
  assert.match(warmupSource, /addEventListener\("focusin", onFocusIn/);
  assert.match(warmupSource, /addEventListener\("pointerover", onPointerOver/);
  assert.match(warmupSource, /router\.prefetch\(destination\)/);
  assert.match(errorSource, /ErrorRecoverySurface/);
  assert.match(errorSource, /recoverRouteBoundaryOnce/);
  assert.match(errorSource, /recoverStalledNavigation/);
  assert.match(errorSource, /fallbackTimer = window\.setTimeout\(tryDocumentRecovery, 1_800\)/);
  assert.match(errorSource, /window\.location\.reload\(\)/);
  assert.match(globalErrorSource, /<html lang=\{language\}/);
  assert.match(globalErrorSource, /recoverRouteBoundaryOnce/);
  assert.match(globalErrorSource, /recoverStalledNavigation/);
  assert.match(globalErrorSource, /ErrorRecoverySurface/);
});
