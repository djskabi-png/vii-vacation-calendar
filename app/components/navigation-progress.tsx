"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { NAVIGATION_END_EVENT, NAVIGATION_START_EVENT, NAVIGATION_RECOVERY_DELAY_MS, recoverStalledNavigation } from "../lib/navigation-recovery";
import { useSiteLanguage } from "../i18n/locale-provider";
import { catalogNavigationFetch } from '../lib/catalog-navigation-fetch';
import { fetchPublishedSearchCatalog, hasFreshPublishedSearchCatalog } from '../lib/published-catalog-client-cache';
import { publishedCatalogForNavigation } from '../../shared/public-catalog-navigation';

declare const __VII_CACHE_BUILD_ID__: string;

export function NavigationProgress() {
  const pendingHref = useRef<{ href: string } | null>(null);
  useEffect(() => {
    const previous = window.fetch;
    const wrapped = catalogNavigationFetch(
      previous.bind(window),
      window.location.origin,
      () => hasFreshPublishedSearchCatalog('vacations'),
      {
        clientBuild: typeof __VII_CACHE_BUILD_ID__ === 'string' ? __VII_CACHE_BUILD_ID__ : 'local',
        intent: () => pendingHref.current,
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
  const [retryHref, setRetryHref] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committedRoute = useRef(`${pathname}?${searchParams.toString()}`);

  useEffect(() => {
    document.documentElement.dataset.navigationProgressReady = "true";
    const committed = `${pathname}?${searchParams.toString()}`;
    const previousCommitted = committedRoute.current;
    committedRoute.current = committed;
    const pending = pendingHref.current ? new URL(pendingHref.current.href) : null;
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
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    const begin = (href: string, manualRetry = false) => {
      const next = new URL(href, window.location.href);
      if (next.origin !== window.location.origin) return;
      // The search dispatcher and router can both announce the same intent.
      // A duplicate must not replace its explicit failure behavior or restart
      // either timer while the first request is still in flight.
      if (pendingHref.current?.href === next.href) return;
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
      const intent = { href: next.href };
      const sourceHref = window.location.href;
      pendingHref.current = intent;
      const catalog = publishedCatalogForNavigation(next.pathname);
      if (catalog) {
        // Start the same read the results view subscribes to while its route loads.
        void Promise.resolve().then(() => fetchPublishedSearchCatalog(catalog)).catch(() => undefined);
      }
      document.documentElement.dataset.navigationPending = "true";
      setActive(true);
      setRetryHref(null);
      if (timer.current) clearTimeout(timer.current);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      // Feedback must never become a permanent blur. Recovery remains armed
      // independently below, but the current page is always usable.
      feedbackTimer.current = setTimeout(() => {
        if (pendingHref.current !== intent) return;
        if (manualRetry) setRetryHref(next.href);
        else {
          delete document.documentElement.dataset.navigationPending;
          setActive(false);
        }
      }, manualRetry ? NAVIGATION_RECOVERY_DELAY_MS : 4_000);
      if (manualRetry) return;
      timer.current = setTimeout(() => {
        if (pendingHref.current !== intent || window.location.href !== sourceHref) return;
        // The home preview already owns an active form. Replacing the whole
        // document here discards typed input while its route is still loading.
        if (/^\/(?:(?:en|ru|fr)\/?)?$/.test(next.pathname)
          && document.querySelector("[data-vii-home-entry-engaged]")) return;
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
      if (!link || link.hasAttribute("download") || link.closest('[inert]')) return;
      if (link.target && link.target.toLowerCase() !== "_self") return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      if (next.pathname === window.location.pathname && next.search === window.location.search) return;
      begin(next.href);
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
    he: ["פותחים את העמוד", "החיפוש מתעכב", "ניסיון חוזר"],
    en: ["Opening the page", "Search is taking longer", "Try again"],
    ru: ["Открываем страницу", "Поиск занимает больше времени", "Повторить"],
    fr: ["Ouverture de la page", "La recherche prend plus de temps", "Réessayer"],
  }[language];

  return <div className={active ? "navigation-progress is-active" : "navigation-progress"}>
    {!retryHref && <span className="navigation-progress__bar" aria-hidden="true" />}
    <span className="sr-only" role="status">{active && !retryHref ? copy[0] : ""}</span>
    {active && retryHref && <span className="navigation-progress__panel" dir={language === "he" ? "rtl" : "ltr"}>
      <span className="navigation-progress__label" role="status">{copy[1]}</span>
      <a className="navigation-progress__retry" href={retryHref}>{copy[2]}</a>
    </span>}
  </div>;
}
