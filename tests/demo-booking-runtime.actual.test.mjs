import assert from "node:assert/strict";
import test from "node:test";
import worker from "../dist/server/index.js";

test("fictional vacation checkout renders without looking up supplier inventory", async () => {
  const url = new URL("/booking", "https://vii.spaplus.co");
  url.search = new URLSearchParams({
    world: "vacation",
    place: "villa-palumbo-demo",
    from: "2026-12-14",
    till: "2026-12-16",
    guests: "2",
    price: "2400",
  });

  const response = await worker.fetch(
    new Request(url),
    { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } },
    { waitUntil(promise) { promise.catch(() => {}); }, passThroughOnException() {} },
  );

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /זו המחשה בלבד\. לא נשלחת הזמנה ולא מתבצע חיוב/);
  assert.match(html, /להמחשה השתמשו בפרטים פיקטיביים בלבד/);
  assert.doesNotMatch(html, /<input[^>]*name="privacy"/);
  assert.doesNotMatch(html, /<a[^>]*href="\/business\?id=villa-palumbo-demo/);
  assert.match(html, /<button[^>]*disabled[^>]*>טוענים את טופס ההזמנה…<\/button>/);
});
