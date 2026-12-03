import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const helper = fs.readFileSync(new URL("../app/lib/home-deals-snapshot.ts", import.meta.url), "utf8");
const client = fs.readFileSync(new URL("../app/components/home-live-deals.tsx", import.meta.url), "utf8");
const wrapper = fs.readFileSync(new URL("../app/components/home-live-sections-seeded.tsx", import.meta.url), "utf8");
const api = fs.readFileSync(new URL("../app/api/vii/home-deals/route.ts", import.meta.url), "utf8");

test("each streamed discovery seed uses the page locale and waits for its snapshot", () => {
  assert.match(helper, /readCachedDiscovery/);
  assert.doesNotMatch(helper, /refreshVacationDiscoveryPeriod|fetch\s*\(/);
  assert.match(wrapper, /function HomeNearbyDealsSeeded[\s\S]*?await readHomeDealsTabs\(\{ guests: 2, locale \}\)/);
  assert.match(wrapper, /function HomeHolidayDealsSeeded[\s\S]*?await readHomeHolidayTabs\(\{ guests: 2, locale \}\)/);
  assert.doesNotMatch(wrapper, /Promise\.race|setTimeout|refreshVacationDiscoveryPeriod|fetch\s*\(/);
});

test("a late verified section is kept while the other section settles independently", async (t) => {
  const { outputText } = ts.transpileModule(wrapper, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  });
  const nearby = [{ period: "tomorrow", deals: [{ siteID: 1 }] }];
  const holiday = [{ holiday: { id: 2 }, deals: [{ siteID: 3 }] }];
  let completeNearby;
  const waitingNearby = new Promise((resolve) => { completeNearby = resolve; });
  const sections = {
    "react/jsx-runtime": { jsx: (_component, props) => props },
    "./home-showcase": { HomeLiveSections: () => {} },
    "../lib/home-deals-snapshot": { readHomeDealsTabs: () => waitingNearby },
    "../lib/home-holiday-snapshot": { readHomeHolidayTabs: async () => holiday },
  };
  const exports = {};
  new Function("exports", "require", outputText)(exports, (path) => sections[path] ?? {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let nearSettled = false;
  const nearResult = exports.HomeNearbyDealsSeeded({ locale: "he" }).then((value) => {
    nearSettled = true;
    return value;
  });
  assert.deepEqual(await exports.HomeHolidayDealsSeeded({ locale: "he" }), { nearby: [], holidays: holiday });
  t.mock.timers.tick(2000);
  await Promise.resolve();
  assert.equal(nearSettled, false);
  completeNearby(nearby);
  assert.deepEqual(await nearResult, { nearby, holidays: [] });
});

test("seed cannot cross date, locale, region, period or freshness boundaries", () => {
  assert.match(client, /acceptedHomeDealsSeed\(initialData/);
  assert.match(client, /acceptedHomeDealsSeed\(initialData/);
  assert.match(fs.readFileSync(new URL("../app/lib/home-deals-seed.ts", import.meta.url), "utf8"), /seed\.period !== expected\.period/);
  assert.match(fs.readFileSync(new URL("../app/lib/home-deals-seed.ts", import.meta.url), "utf8"), /seed\.guests !== expected\.guests/);
  assert.match(client, /!clock \|\| eligibleDealDate/);
});

test("API and SSR share preparation without duplicate snapshot read", () => {
  assert.doesNotMatch(api, /readHomeDealsSnapshot\(/);
  assert.match(api, /selectHomeDeals\(/);
  assert.match(api, /cached\.cache\.status === "stale"/);
  assert.match(helper, /priceGuests === guests/);
  assert.match(helper, /publicSummaryIds/);
});
