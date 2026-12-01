"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { NAVIGATION_END_EVENT, NAVIGATION_START_EVENT, NAVIGATION_RECOVERY_DELAY_MS, recoverStalledNavigation } from "../lib/navigation-recovery";
import { useSiteLanguage } from "../i18n/locale-provider";
import { languageFromPathname, localizedPath } from "../i18n/locale-routing";
import { PublicNavigationPreview, type NavigationPreview } from "./public-navigation-preview";
import { catalogNavigationFetch } from '../lib/catalog-navigation-fetch';
import { hasFreshPublishedSearchCatalog } from '../lib/published-catalog-client-cache';

declare const __VII_CACHE_BUILD_ID__: string;

export function NavigationProgress() {
  useEffect(() => {
    const previous = window.fetch;
    const wrapped = catalogNavigationFetch(
      previous.bind(window),
      window.location.origin,
      () => hasFreshPublishedSearchCatalog('vacations'),
      {
        clientBuild: typeof __VII_CACHE_BUILD_ID__ === 'string' ? __VII_CACHE_BUILD_ID__ : 'local',
        storage: window.sessionStorage,
        replace: href => window.location.replace(href),
      },
    );
    window.fetch = wrapped;
    return () => { if (window.fetch === wrapped) window.fetch = previous; };
  }, []);
  const { language } = useSiteLanguage();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState<NavigationPreview | null>(null);
  const [retryHref, setRetryHref] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingHref = useRef<string | null>(null);
  const homeSearchEngaged = useRef(false);
  const committedRoute = useRef(`${pathname}?${searchParams.toString()}`);

  useEffect(() => {
    document.documentElement.dataset.navigationProgressReady = "true";
    const committed = `${pathname}?${searchParams.toString()}`;
    const previousCommitted = committedRoute.current;
    committedRoute.current = committed;
    const pending = pendingHref.current ? new URL(pendingHref.current, window.location.href) : null;
    // A canonical redirect or server-side query normalization can commit a
    // valid destination whose serialized URL differs from the clicked href.
    // Any real route commit after begin must finish the visual feedback.
    if (!pending || committed !== previousCommitted || `${pending.pathname}?${pending.searchParams.toString()}` === committed) {
      delete document.documentElement.dataset.navigationPending;
      setActive(false);
      setRetryHref(null);
      if (timer.current) clearTimeout(timer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      timer.current = null;
      feedbackTimer.current = null;
      pendingHref.current = null;
      const atHome = pathname === localizedPath("/", languageFromPathname(pathname));
      setPreview(current => {
        if (!atHome || current?.kind !== "home" || !homeSearchEngaged.current) return null;
        return current.committed ? current : { kind: "home", committed: true };
      });
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    const begin = (href: string, manualRetry = false) => {
      const next = new URL(href, window.location.href);
      if (next.origin !== window.location.origin) return;
      // The search dispatcher and router can both announce the same intent.
      // A duplicate must not replace its explicit failure behavior or restart
      // either timer while the first request is still in flight.
      if (pendingHref.current === next.href) return;
      setPreview(null);
      homeSearchEngaged.current = false;
      if (`${next.pathname}?${next.searchParams.toString()}` === committedRoute.current) {
        if (timer.current) clearTimeout(timer.current);
        if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
        timer.current = null;
        feedbackTimer.current = null;
        delete document.documentElement.dataset.navigationPending;
        pendingHref.current = null;
        setActive(false);
        setRetryHref(null);
        return;
      }
      pendingHref.current = next.href;
      document.documentElement.dataset.navigationPending = "true";
      setActive(true);
      setRetryHref(null);
      if (timer.current) clearTimeout(timer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      // Feedback must never become a permanent blur. Recovery remains armed
      // independently below, but the current page is always usable.
      feedbackTimer.current = setTimeout(() => {
        if (manualRetry) setRetryHref(next.href);
        else {
          delete document.documentElement.dataset.navigationPending;
          setActive(false);
          setPreview(current => current?.kind === "home" && homeSearchEngaged.current ? current : null);
        }
      }, 4_000);
      if (manualRetry) return;
      timer.current = setTimeout(() => {
        if (pendingHref.current !== next.href) return;
        setPreview(null);
        try {
          recoverStalledNavigation(next.href, { currentHref: window.location.href, now: Date.now(), storage: window.sessionStorage, replace: value => window.location.replace(value) });
        } catch { /* Browser storage policy can disable automatic recovery. */ }
      }, NAVIGATION_RECOVERY_DELAY_MS);
    };
    const transition = (event: Event) => {
      const detail = (event as CustomEvent<{ href: string; retry?: "manual" }>).detail;
      if (typeof detail?.href === "string") begin(detail.href, detail.retry === "manual");
    };
    const finish = () => {
      setPreview(null);
      delete document.documentElement.dataset.navigationPending;
      setActive(false);
      setRetryHref(null);
      pendingHref.current = null;
      if (timer.current) clearTimeout(timer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      timer.current = null;
      feedbackTimer.current = null;
    };
    const start = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download")) return;
      // Place links intentionally keep target=_blank for desktop. Their mobile
      // handler removes that target during the same click so they can use the
      // client router. Begin feedback during capture, before that handler runs.
      if (link.target === "_blank" && !window.matchMedia("(max-width: 760px)").matches) return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      if (next.pathname === window.location.pathname && next.search === window.location.search) return;
      begin(next.href);
      if (next.hash) return;
      const locale = languageFromPathname(window.location.pathname);
      if (link.matches("header .brand") && !next.search && next.pathname === localizedPath("/", locale) && !link.target) {
        setPreview({ kind: "home" });
      } else if (window.matchMedia("(max-width: 760px)").matches && next.pathname === localizedPath("/business", locale)) {
        const card = link.closest<HTMLElement>("[data-vii-place-preview-id]");
        const { viiPlacePreviewId: id, viiPlacePreviewName: name, viiPlacePreviewImage: image } = card?.dataset ?? {};
        if (id && /^vacation-\d+$/.test(id) && next.searchParams.get("id") === id && name && image && /^\/(?!\/)/.test(image)) {
          const photo = card?.querySelector<HTMLImageElement>("img");
          const ready = photo?.complete && photo.naturalWidth && photo.currentSrc ? new URL(photo.currentSrc) : null;
          const samePhoto = ready?.origin === next.origin
            && (ready.pathname === image || (ready.pathname === "/_vinext/image" && ready.searchParams.get("url") === image));
          setPreview({ kind: "place", name, image: samePhoto && ready ? ready.pathname + ready.search : image });
        }
      }
    };
    document.addEventListener("click", start, true);
    window.addEventListener(NAVIGATION_START_EVENT, transition);
    window.addEventListener(NAVIGATION_END_EVENT, finish);
    window.addEventListener("popstate", finish);
    return () => {
      document.removeEventListener("click", start, true);
      window.removeEventListener(NAVIGATION_START_EVENT, transition);
      window.removeEventListener(NAVIGATION_END_EVENT, finish);
      window.removeEventListener("popstate", finish);
      if (timer.current) clearTimeout(timer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      delete document.documentElement.dataset.navigationPending;
      delete document.documentElement.dataset.navigationProgressReady;
    };
  }, []);

  const copy = {
    he: ["פותחים את העמוד", "עוד רגע התוכן מוכן", "החיפוש מתעכב", "ניסיון חוזר"],
    en: ["Opening the page", "Your content will be ready shortly", "Search is taking longer", "Try again"],
    ru: ["Открываем страницу", "Контент скоро будет готов", "Поиск занимает больше времени", "Повторить"],
    fr: ["Ouverture de la page", "Votre contenu sera bientôt prêt", "La recherche prend plus de temps", "Réessayer"],
  }[language];

  return <><div className={active ? "navigation-progress is-active" : "navigation-progress"} aria-hidden={!active}>
    <span className="navigation-progress__bar" aria-hidden="true" />
    <span className="navigation-progress__panel" dir={language === "he" ? "rtl" : "ltr"}>
      <span className="navigation-progress__mark" aria-hidden="true"><i /><i /><i /></span>
      <span className="navigation-progress__label" role="status" aria-live="polite"><strong>{retryHref ? copy[2] : copy[0]}</strong>{!retryHref && <small>{copy[1]}</small>}</span>
      {active && retryHref && <a className="navigation-progress__retry" href={retryHref}>{copy[3]}</a>}
    </span>
  </div><PublicNavigationPreview preview={preview} onHomeSearchEngaged={() => { homeSearchEngaged.current = true; }} /></>;
}
