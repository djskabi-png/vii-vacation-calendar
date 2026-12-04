import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { HOME_ENTRY_READY_EVENT, homeEntryIntentBootstrap, nationalSearchEntryMode } from "../app/lib/home-entry-intent.ts";

function browser(pathname = "/fr/events") {
  const events = new Map();
  const timers = new Map();
  const renderedClicks = [];
  const fullNavigations = [];
  let next = 0;
  const location = {
    href: "https://vii.spaplus.co" + pathname,
    pathname,
    origin: "https://vii.spaplus.co",
    assign: href => fullNavigations.push(href),
  };
  const anchor = {
    href: "https://vii.spaplus.co/fr",
    isConnected: true,
    hasAttribute: key => key === "data-vii-home-entry",
    dispatchEvent: event => renderedClicks.push(event),
  };
  class Element { closest() { return anchor; } }
  vm.runInNewContext(homeEntryIntentBootstrap, {
    URL, location, queueMicrotask,
    MouseEvent: class { constructor(type, init) { Object.assign(this, { type }, init); } },
    Element,
    clearTimeout: id => timers.delete(id),
    setTimeout: callback => { timers.set(++next, callback); return next; },
    window: { addEventListener: (name, listener) => events.set(name, listener) },
    document: {
      documentElement: { hasAttribute: () => false },
      addEventListener: (name, listener) => events.set(name, listener),
    },
  });
  const element = new Element();
  function click(detail, props = {}) {
    const event = { isTrusted: true, button: 0, target: element, detail, preventDefault() { this.defaultPrevented = true; }, ...props };
    events.get("click")(event);
    return event;
  }
  return { anchor, events, timers, fullNavigations, renderedClicks, click, element };
}

test("one early logo click reaches its original localized link after the host attaches", async () => {
  const fixture = browser();
  assert.equal(fixture.click(0).defaultPrevented, true);
  assert.equal(fixture.click(1).defaultPrevented, true);
  assert.equal(fixture.timers.size, 1);
  fixture.events.get(HOME_ENTRY_READY_EVENT)();
  await Promise.resolve();
  assert.equal(fixture.timers.size, 0);
  assert.equal(fixture.renderedClicks.length, 1);
  assert.equal(fixture.renderedClicks[0].detail, 0);
  assert.deepEqual(fixture.fullNavigations, []);
});

test("modified clicks stay native and a missing host has one document fallback", () => {
  const fixture = browser();
  assert.equal(fixture.click(1, { metaKey: true }).defaultPrevented, undefined);
  assert.equal(fixture.timers.size, 0);
  fixture.click(1);
  [...fixture.timers.values()][0]();
  assert.deepEqual(fixture.fullNavigations, [fixture.anchor.href]);
  assert.equal(fixture.timers.size, 0);
});

test("back cancels an early logo click", async () => {
  const fixture = browser();
  fixture.click(1);
  fixture.events.get("popstate")();
  fixture.events.get(HOME_ENTRY_READY_EVENT)();
  await Promise.resolve();
  assert.equal(fixture.timers.size, 0);
  assert.deepEqual(fixture.renderedClicks, []);
  assert.deepEqual(fixture.fullNavigations, []);
});

test("logo intent is available from public place, results, magazine and account URLs", () => {
  for (const path of ["/fr/business", "/fr/vacations/kinneret", "/fr/guides/weekend", "/fr/account", "/fr/trails"]) {
    const fixture = browser(path);
    assert.equal(fixture.click(1).defaultPrevented, true, path);
    assert.equal(fixture.timers.size, 1, path);
  }
});

test("clicking the logo on the localized homepage follows the normal link", () => {
  for (const path of ["/fr", "/fr/"]) {
    const fixture = browser(path);
    assert.equal(fixture.click(1).defaultPrevented, undefined, path);
    assert.equal(fixture.timers.size, 0, path);
  }
});

test("early national world tabs replay the selected world and leave regional routes native", async () => {
  for (const [href, mode] of [["/spas", "spa"], ["/en/events/", "events"], ["/ru/hourly", "hourly"]]) {
    const fixture = browser("/fr/business");
    fixture.anchor.href = "https://vii.spaplus.co" + href;
    assert.equal(nationalSearchEntryMode(href), mode);
    assert.equal(fixture.click(1).defaultPrevented, true, href);
    fixture.events.get(HOME_ENTRY_READY_EVENT)();
    await Promise.resolve();
    assert.equal(fixture.renderedClicks.length, 1, href);
    assert.deepEqual(fixture.fullNavigations, []);
  }
  const fixture = browser();
  fixture.anchor.href = "https://vii.spaplus.co/fr/events/search/north";
  assert.equal(nationalSearchEntryMode("/fr/events/search/north"), null);
  assert.equal(fixture.click(1).defaultPrevented, undefined);
});

test("ordinary footer and editorial links get early destination navigation without changing query, anchor or new-tab clicks", async () => {
  const fixture = browser("/guides");
  fixture.anchor.hasAttribute = () => false;
  fixture.anchor.href = "https://vii.spaplus.co/spas";
  assert.equal(fixture.click(1).defaultPrevented, true);
  fixture.events.get(HOME_ENTRY_READY_EVENT)();
  await Promise.resolve();
  assert.equal(fixture.renderedClicks.length, 1);

  for (const href of ["/spas?date=2027-01-01", "/events#details", "/hourly/search/north", "https://other.example/spas"]) {
    const ordinary = browser("/guides");
    ordinary.anchor.hasAttribute = () => false;
    ordinary.anchor.href = new URL(href, "https://vii.spaplus.co").href;
    assert.equal(ordinary.click(1).defaultPrevented, undefined, href);
  }
  fixture.anchor.target = "_blank";
  assert.equal(fixture.click(1).defaultPrevented, undefined);
});
