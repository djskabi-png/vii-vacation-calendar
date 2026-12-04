import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const source = async (path) => readFile(new URL(path, root), "utf8");

test("place cards open detail destinations in a new tab", async () => {
  const [properties, events, spas, showcase, preview, navigation] = await Promise.all([
    source("app/components/property-card.tsx"),
    source("app/components/event-last-minute.tsx"),
    source("app/components/spa-package-deals.tsx"),
    source("app/components/home-showcase.tsx"),
    source("app/components/place-preview-card.tsx"),
    source("app/components/new-tab-navigation.tsx"),
  ]);
  assert.match(properties, /propertyHref[^\n]*target="_blank"/);
  assert.match(events, /<PlacePreviewCard[\s\S]*href=\{href\}/);
  assert.match(preview, /newTab = true/);
  assert.match(preview, /target=\{newTab \? "_blank" : undefined\}/);
  assert.match(navigation, /document\.addEventListener\("click", normalizeMobileClick, true\)/);
  assert.match(spas, /spa-deal-card__body[^\n]*target="_blank"/);
  assert.match(showcase, /home-rating-card__gallery[^\n]*target="_blank"/);
});

test("every place-detail route has an immediate shared loading state", async () => {
  const [business, events, discovery, component, shared, styles, progress, layout] = await Promise.all([
    source("app/business/loading.tsx"),
    source("app/events/place/loading.tsx"),
    source("app/discover/place/loading.tsx"),
    source("app/components/place-page-loading.tsx"),
    source("app/components/public-route-loading.tsx"),
    source("app/components/home-body-loading.css"),
    source("app/components/navigation-progress.tsx"),
    source("app/layout.tsx"),
  ]);
  for (const route of [business, events, discovery]) assert.match(route, /PlacePageLoading/);
  assert.match(component, /<PublicRouteLoading kind="place"/);
  assert.match(shared, /aria-busy="true"/);
  assert.match(shared, /טוענים את פרטי המקום/);
  assert.match(shared, /<SiteLoadingMark \/>/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(progress, /document\.addEventListener\("click", start, true\)/);
  assert.match(progress, /link\.target && link\.target\.toLowerCase\(\) !== "_self"\) return/);
  assert.match(progress, /navigationProgressReady = "true"/);
  assert.match(progress, /role="status"/);
  assert.match(layout, /<NavigationProgress \/>/);
});
