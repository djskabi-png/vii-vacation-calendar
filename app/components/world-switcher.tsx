"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { publicWorldNavigation, worlds, type WorldId } from "../data/world-navigation";
import { useSiteLanguage } from "../i18n/locale-provider";
import { localizedPath, stripLanguagePrefix } from "../i18n/locale-routing";
import { cleanVacationPath } from "../data/vacation-landings";
import { spaSearchHref, spaSearchStateFromValues } from "../data/spa-search-landings";
import { eventSearchHref, hourlySearchHref } from "../data/world-search-landings";
import { headerWorldCompactLabel, headerWorldLabel, headerWorldOptions } from "../data/world-switcher-labels";
import { useWorldAvailability } from "./world-availability-provider";
import { NAVIGATION_END_EVENT, NAVIGATION_RECOVERY_DELAY_MS, NAVIGATION_START_EVENT } from "../lib/navigation-recovery";
import { nationalSearchEntryMode } from "../lib/home-entry-intent";

type SearchWorld = "vacation" | "spa" | "events" | "hourly";
const primaryWorlds = ["vacation", "spa", "events", "hourly"] as const;
const warmedNationalWorlds = new Map<string, number>();

function searchWorldHref(world: SearchWorld, location?: string) {
  if (!location || location === "כל הארץ") return worlds.find((item) => item.id === world)!.href;
  if (world === "vacation") return cleanVacationPath(location);
  if (world === "spa") return spaSearchHref(spaSearchStateFromValues(location));
  if (world === "events") return eventSearchHref(location);
  return hourlySearchHref(location);
}

export type PublicWorldId = WorldId | "trails" | "attractions" | "gift-card";

export function WorldSwitcher({ active = "vacation" }: { active?: PublicWorldId }) {
  const rootRef = useRef<HTMLDetailsElement>(null);
  const triggerRef = useRef<HTMLElement>(null);
  const lastNavigationRef = useRef<{ href: string; until: number } | null>(null);
  const router = useRouter();
  const { language, translate } = useSiteLanguage();
  const { enabled } = useWorldAvailability();

  useEffect(() => {
    const closeOnOutsideClick = (event: globalThis.MouseEvent) => {
      if (rootRef.current?.open && !rootRef.current.contains(event.target as Node)) rootRef.current.open = false;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !rootRef.current?.open) return;
      rootRef.current.open = false;
      triggerRef.current?.focus();
    };
    document.addEventListener("click", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const closeSwitcher = () => {
    if (rootRef.current) rootRef.current.open = false;
  };
  const navigateFromSwitcher = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.defaultPrevented) {
      closeSwitcher();
      return;
    }
    event.preventDefault();
    const href = event.currentTarget.getAttribute("href");
    if (!href) return;
    if (lastNavigationRef.current?.href === href && performance.now() < lastNavigationRef.current.until) return;
    closeSwitcher();
    lastNavigationRef.current = { href, until: performance.now() + 650 };
    window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href } }));
    router.push(href);
  };

  return (
    <details ref={rootRef} className="world-dock" suppressHydrationWarning>
      <summary ref={triggerRef}><span><strong className="world-label-full">{headerWorldLabel(active, language)}</strong><strong className="world-label-compact">{headerWorldCompactLabel(active, language)}</strong></span><WorldToggleIcon /></summary>
      <nav className="world-dock__panel" aria-label={translate("חיפוש ומעבר בין עולמות")}>
        <header><span>{translate("כל מה שכיף לעשות")}</span><strong>{translate("מה תרצו לחפש?")}</strong></header>
        {headerWorldOptions(language).filter((world) => enabled(world.id)).map((world) => { const href = localizedPath(world.href, language); const isActive = world.id === (active === "activities" ? "attractions" : active); return <Link key={world.id} className={isActive ? "active" : ""} aria-current={isActive ? "page" : undefined} href={href} prefetch={false} data-vii-home-entry={nationalSearchEntryMode(href) ? "" : undefined} onClick={navigateFromSwitcher}><span className={`world-mark world-mark--${world.id}`} aria-hidden="true" /><span><b>{world.label}</b><small>{translate(world.description)}</small></span></Link>; })}
      </nav>
    </details>
  );
}

function WorldToggleIcon() {
  return <svg className="world-toggle-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
}

export function SearchWorldTabs({ active, location, onNavigate, onSelectWorld }: { active: PublicWorldId; location?: string; onNavigate?: () => void; onSelectWorld?: (world: SearchWorld) => void }) {
  const router = useRouter();
  const { language, translate } = useSiteLanguage();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const moreSummaryRef = useRef<HTMLElement>(null);
  const { enabled } = useWorldAvailability();
  const lastNavigationRef = useRef<{ href: string; until: number } | null>(null);
  const moreWorlds = publicWorldNavigation.filter((world) => !primaryWorlds.includes(world.id as typeof primaryWorlds[number]) && enabled(world.id));

  useEffect(() => {
    if (onSelectWorld || !navRef.current || !("IntersectionObserver" in window)) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /^(?:slow-)?[23]g$/.test(connection?.effectiveType || "")) return;
    let timer: number | undefined;
    const schedule = () => {
      const scope = moreOpen ? moreRef.current : navRef.current;
      const links = Array.from(scope?.querySelectorAll<HTMLAnchorElement>("a[data-vii-warm-world]:not([aria-current])") || []);
      const warmNext = () => {
        if (document.visibilityState !== "visible" || document.documentElement.dataset.navigationPending === "true") return;
        const link = links.shift();
        if (!link || !link.isConnected) return;
        const href = link.getAttribute("href");
        if (href && Date.now() - (warmedNationalWorlds.get(href) ?? 0) >= 45_000) {
          warmedNationalWorlds.set(href, Date.now());
          router.prefetch(href);
        }
        if (links.length) timer = window.setTimeout(warmNext, 850);
      };
      timer = window.setTimeout(warmNext, moreOpen ? 100 : 1800);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      schedule();
    });
    observer.observe(navRef.current);
    return () => {
      observer.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [language, location, moreOpen, onSelectWorld, router, pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreSummaryRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [moreOpen]);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname, query]);
  useEffect(() => {
    if (!pendingHref) return;
    const clear = () => setPendingHref(null);
    const timer = window.setTimeout(clear, NAVIGATION_RECOVERY_DELAY_MS);
    window.addEventListener(NAVIGATION_END_EVENT, clear);
    window.addEventListener("popstate", clear);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(NAVIGATION_END_EVENT, clear);
      window.removeEventListener("popstate", clear);
    };
  }, [pendingHref]);

  const navigateWithinSearch = (href: string, afterNavigate?: (event: ReactMouseEvent<HTMLAnchorElement>) => void) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.defaultPrevented) {
      if (event.currentTarget.hasAttribute("data-vii-home-entry")) onNavigate?.();
      return;
    }
    if (lastNavigationRef.current?.href === href && performance.now() < lastNavigationRef.current.until) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    lastNavigationRef.current = { href, until: performance.now() + 650 };
    setPendingHref(href === (query ? pathname + "?" + query : pathname) ? null : href);
    window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href } }));
    afterNavigate?.(event);
    router.push(href, { scroll: false });
    window.setTimeout(() => {
      onNavigate?.();
    }, 0);
  };
  const closeMoreMenu = () => setMoreOpen(false);
  const closeMoreAndRestoreFocus = () => {
    setMoreOpen(false);
    moreSummaryRef.current?.focus();
  };

  const morePending = moreWorlds.some(world => localizedPath(world.href, language) === pendingHref);
  return <nav ref={navRef} className="search-world-tabs" aria-label={translate("בחירת עולם לחיפוש")}>
    <span className="search-world-tabs__prompt">{translate("מה מחפשים?")}</span>
    <div className="search-world-tabs__options">
      {primaryWorlds.filter(enabled).map((worldId) => {
        const world = worlds.find((item) => item.id === worldId)!;
        const destination = searchWorldHref(worldId, location || undefined);
        if (!destination) return null;
        const href = localizedPath(destination, language);
        const label = <>
          <span className={`search-world-tabs__icon search-world-tabs__icon--${worldId}`} aria-hidden="true"><SearchWorldIcon world={worldId} /></span>
          <span>{translate(world.shortLabel)}</span>
        </>;
        const selected = world.id === active;
        const entryMode = /[?#]/.test(href) ? null : nationalSearchEntryMode(href);
        return onSelectWorld
          ? <button key={world.id} type="button" className={`search-world-choice${selected ? " active" : ""}`} aria-pressed={selected} onClick={() => onSelectWorld(worldId)}>{label}</button>
          : <Link key={world.id} href={href} prefetch={false} scroll={false} className={selected ? "active" : ""} aria-current={selected ? "page" : undefined} aria-busy={href === pendingHref || undefined} data-vii-home-entry={entryMode ? "" : undefined} data-vii-warm-world={entryMode && entryMode !== "vacation" ? "" : undefined} onClick={navigateWithinSearch(href)}>{label}</Link>;
      })}
      <details ref={moreRef} className="search-world-tabs__more" open={moreOpen} onKeyDown={event => {
        if (!moreOpen || event.key !== "Escape") return;
        event.stopPropagation();
        closeMoreAndRestoreFocus();
      }}>
        <summary ref={moreSummaryRef} aria-busy={morePending || undefined} aria-label={`${translate("עוד")}, ${translate("עולמות נוספים")}`} aria-expanded={moreOpen} onClick={(event) => { event.preventDefault(); setMoreOpen((value) => !value); }}>
          <span className="search-world-tabs__icon search-world-tabs__icon--more" aria-hidden="true"><i /><i /><i /></span>
          <span>{translate("עוד")}</span>
        </summary>
        <div className="search-world-tabs__menu">
          <header className="search-world-tabs__menu-head"><strong>{translate("עולמות נוספים")}</strong><button type="button" className="search-editor-dismiss" aria-label={translate("סגירת בחירת העולמות")} onClick={closeMoreAndRestoreFocus}><X aria-hidden="true" /></button></header>
          {moreWorlds.map((world) => { const href = localizedPath(world.href, language); return <Link key={world.id} className={world.id === active ? "active" : ""} aria-current={world.id === active ? "page" : undefined} href={href} prefetch={false} data-vii-warm-world={moreOpen ? "" : undefined} aria-busy={href === pendingHref || undefined} onClick={navigateWithinSearch(href, closeMoreMenu)}>
            <span className={`world-mark world-mark--${world.id}`} aria-hidden="true" />
            <span><strong>{translate(world.shortLabel)}</strong><small>{translate(world.description)}</small></span>
          </Link>; })}
        </div>
      </details>
    </div>
  </nav>;
}

function SearchWorldIcon({ world }: { world: "vacation" | "spa" | "events" | "hourly" }) {
  if (world === "vacation") return <svg viewBox="0 0 24 24" fill="none"><path d="m3.5 11 8.5-7 8.5 7v8.4A1.6 1.6 0 0 1 18.9 21H5.1a1.6 1.6 0 0 1-1.6-1.6V11Z" /><circle cx="8.6" cy="12.1" r=".7" /><circle cx="15.4" cy="12.1" r=".7" /><path d="M8.6 14.8c.9 1.1 2 1.6 3.4 1.6s2.5-.5 3.4-1.6M10.3 21v-2.2h3.4V21" /></svg>;
  if (world === "spa") return <svg viewBox="0 0 24 24" fill="none"><path d="M12 20.5c4.3-2.3 6.8-5.3 6.8-8.6A3.6 3.6 0 0 0 12 10.3a3.6 3.6 0 0 0-6.8 1.6c0 3.3 2.5 6.3 6.8 8.6Z" /><path d="M12 6.5c-.1-1.7.6-3 2.1-4M8.4 8C7 6.8 6.5 5.4 6.8 3.7M15.6 8c1.4-1.2 1.9-2.6 1.6-4.3" /></svg>;
  if (world === "events") return <svg viewBox="0 0 24 24" fill="none"><path d="M12 5.2c.7 3.6 2.8 5.7 6.4 6.4-3.6.7-5.7 2.8-6.4 6.4-.7-3.6-2.8-5.7-6.4-6.4 3.6-.7 5.7-2.8 6.4-6.4Z" /><path d="M5.2 4.2v2.4M4 5.4h2.4M19 17.7v2.1M18 18.7h2" /></svg>;
  return <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.3v5l3.3 2M8.2 3.8l-1.6 2.1M15.8 3.8l1.6 2.1" /></svg>;
}
