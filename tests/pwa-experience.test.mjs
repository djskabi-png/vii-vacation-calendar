import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("manifest exposes a scoped standalone experience with safe any and maskable icons", () => {
  const manifest = source("../app/manifest.ts");
  assert.match(manifest, /id: "\/"/);
  assert.match(manifest, /scope: "\/"/);
  assert.match(manifest, /display: "standalone"/);
  assert.match(manifest, /vii-app-icon\.svg[\s\S]*purpose: "any"/);
  assert.match(manifest, /vii-app-icon-maskable\.svg[\s\S]*purpose: "maskable"/);
});

test("service worker supports offline navigation and updates without caching private surfaces", () => {
  const worker = source("../public/sw.js");
  assert.match(worker, /caches\.match\(OFFLINE\)/);
  assert.match(worker, /SKIP_WAITING/);
  for (const prefix of ["/api/", "/admin", "/auth", "/account", "/booking", "/favorites", "/checkout"]) assert.ok(worker.includes(`"${prefix}"`), prefix);
  assert.match(worker, /if \(url\.origin !== self\.location\.origin \|\| privateRequest\(url\)\) return/);
});

test("service worker never replays an old rendered document across releases", () => {
  const worker = source("../public/sw.js");
  const navigation = worker.slice(worker.indexOf('if (request.mode === "navigate")'), worker.indexOf('if (["style", "script", "font", "image"]'));
  assert.match(worker, /const CACHE = "vii-public-v2"/);
  assert.match(navigation, /fetch\(request\)\.catch/);
  assert.match(navigation, /caches\.match\(OFFLINE\)/);
  assert.doesNotMatch(navigation, /cache\.put\(request/);
  assert.doesNotMatch(navigation, /caches\.match\(request\)/);
});

test("the public asset can stream to the page before the service worker cache opens", async () => {
  const listeners = new Map();
  let openCache;
  const delayedCache = new Promise((resolve) => { openCache = resolve; });
  const stored = [];
  const url = "https://vii.test/assets/calendar.js";
  const network = new Response("calendar bundle");
  const lifetimes = [];
  const responses = [];
  runInNewContext(source("../public/sw.js"), {
    self: { location: { origin: "https://vii.test" }, addEventListener: (type, listener) => listeners.set(type, listener) },
    URL, Response,
    caches: { match: async () => undefined, open: () => delayedCache },
    fetch: async () => network,
  });
  const dispatch = (request) => listeners.get("fetch")({
    request,
    waitUntil: (promise) => lifetimes.push(promise),
    respondWith: (promise) => responses.push(promise),
  });
  dispatch({ method: "GET", url: "https://vii.test/api/vii/stay-calendar", destination: "" });
  assert.equal(responses.length, 0, "the service worker leaves live availability to the browser");
  dispatch({ method: "GET", url, destination: "script" });
  assert.equal(lifetimes.length, 1);
  assert.equal(await (await responses[0]).text(), "calendar bundle");
  assert.equal(network.bodyUsed, true);
  openCache({ put: async (request, response) => stored.push([request.url, await response.text()]) });
  await lifetimes[0];
  assert.deepEqual(stored, [[url, "calendar bundle"]]);
});

test("PWA controls cover install, iOS guidance, update and offline states in all public languages", () => {
  const experience = source("../app/components/pwa-experience.tsx");
  for (const language of ["he", "en", "fr", "ru"]) assert.match(experience, new RegExp(`\\n  ${language}: \\{`));
  assert.match(experience, /beforeinstallprompt/);
  assert.match(experience, /appinstalled/);
  assert.match(experience, /controllerchange/);
  assert.match(experience, /role="status"/);
  assert.match(experience, /role="dialog" aria-modal="true"/);
});

test("first service-worker control never reloads an active public flow", () => {
  const experience = source("../app/components/pwa-experience.tsx");
  assert.match(experience, /let hadController = Boolean\(navigator\.serviceWorker\.controller\)/);
  assert.match(experience, /if \(!hadController\) \{[\s\S]*hadController = true;[\s\S]*return;/);
  assert.match(experience, /if \(!refreshing\) \{ refreshing = true; location\.reload\(\); \}/);
});

test("the global footer keeps desktop installation and hides the install offer on mobile", () => {
  const experience = source("../app/components/pwa-experience.tsx");
  const footer = source("../app/components/site-footer.tsx");
  const css = source("../app/pwa.css");
  assert.match(footer, /<PwaInstallControl \/>/);
  assert.doesNotMatch(experience, /if \(!state\.update && !state\.installPrompt && !state\.ios\) return null/);
  assert.doesNotMatch(experience, /if \(state\.installed && !state\.update\) return null/);
  assert.match(experience, /state\.ios \? copy\[language\]\.ios : copy\[language\]\.browser/);
  assert.match(experience, /disabled=\{state\.installed && !state\.update\}/);
  assert.match(experience, /if \(state\.installPrompt\) \{ await state\.installPrompt\.prompt\(\)/);
  assert.match(experience, /state\.update \? " is-update"/);
  assert.match(css, /@media \(max-width: 820px\), \(hover: none\) and \(pointer: coarse\) \{\s*\.footer-pwa-button:not\(\.is-update\),\s*\.pwa-install-help \{\s*display: none;/);
});
