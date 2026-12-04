"use client";

import { publicChrome } from "./lib/public-chrome-client.ts";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LanguageSwitcher, useSiteLanguage } from "./i18n/locale-provider";
import { localizedPath, stripLanguagePrefix } from "./i18n/locale-routing";
import { publicWorldNavigation, type WorldId } from "./data/world-navigation";
import { headerSearchTitle, headerWorldCompactLabel } from "./data/world-switcher-labels";
import { AccessibilityWidget } from "./components/accessibility-widget";
import { useAccountAccess } from "./components/account-access";
import type { ManagedLink } from "./lib/content-studio";
import { useWorldAvailability } from "./components/world-availability-provider";
import { dateLabelFromSearch, initialVacationParty, SearchBox, warmQuickChoices } from "./components/search-box";
import { SearchWorldTabs } from "./components/world-switcher";
import { nationalSearchEntryMode } from "./lib/home-entry-intent";
import { useOverlayScrollbar } from "./components/use-overlay-scrollbar";
import { CalendarIcon, GiftIcon, PinIcon, SearchIcon } from "./components/site-icons";
import { hasInPageSearchSurface, OPEN_RESULT_SEARCH, showsHeaderSearch, usesHeaderSearchForResults } from "./lib/header-search-visibility";

export { CalendarIcon, GiftIcon, PeopleIcon, PinIcon, SearchIcon } from "./components/site-icons";

const defaultNav = publicWorldNavigation.map((world) => ({ id: String(world.id), href: world.href, label: world.shortLabel, description: world.description }));
const defaultSecondary: ManagedLink[] = [
  { id: "gift-card", label: "גיפט קארד", href: "/gift-card", group: "עוד באתר", order: 1, visible: true, newWindow: false },
  { id: "destinations", label: "יעדים", href: "/destinations", group: "עוד באתר", order: 2, visible: true, newWindow: false },
  { id: "holidays", label: "נופש בחג", href: "/holidays", group: "עוד באתר", order: 3, visible: true, newWindow: false },
  { id: "guides", label: "מגזין ומדריכים", href: "/guides", group: "עוד באתר", order: 4, visible: true, newWindow: false },
  { id: "questions", label: "שאלות ותשובות", href: "/questions", group: "עוד באתר", order: 5, visible: true, newWindow: false },
  { id: "accessibility", label: "הצהרת נגישות", href: "/accessibility", group: "עוד באתר", order: 6, visible: true, newWindow: false },
];

type HeaderIntentWindow = Window & { __viiEarlyHeaderSearch?: { url: string; at: number } };

export type HeaderSearchPlace = { name: string; location: string };

export function SiteHeader({ variant = "vacation", searchPlace, searchDestination }: { variant?: WorldId; searchPlace?: HeaderSearchPlace; searchDestination?: string }) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchPending, setSearchPending] = useState(false);
  const [managedChrome, setManagedChrome] = useState<{ language: string; primary?: ManagedLink[] | null; secondary?: ManagedLink[] | null } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLElement>(null);
  useOverlayScrollbar(menuPanelRef, menuOpen);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const resultSearchRef = useRef<HTMLSpanElement>(null);
  const pathname = stripLanguagePrefix(usePathname());
  const searchParams = useSearchParams();
  const showHeaderSearch = showsHeaderSearch(pathname, searchParams);
  const expectsResultSearch = hasInPageSearchSurface(pathname) && usesHeaderSearchForResults(pathname, searchParams);
  const previousSearchPath = useRef(pathname);
  const { language, translate } = useSiteLanguage();
  const { enabled, allowsWorldLink } = useWorldAvailability();
  const managedNav = (managedChrome?.language === language && managedChrome.primary?.length
    ? managedChrome.primary.filter((item) => item.visible).map((item) => ({ ...item, description: defaultNav.find((entry) => entry.id === item.id)?.description || item.group }))
    : defaultNav).filter((item) => enabled(item.id === "activities" ? "attractions" : item.id) && allowsWorldLink(item.href));
  const usingDefaultSecondary = !(managedChrome?.language === language && managedChrome.secondary?.length);
  const secondaryNav = (usingDefaultSecondary
    ? defaultSecondary
    : managedChrome!.secondary!.filter((item) => item.visible))
    .filter((item) => enabled(item.id) && allowsWorldLink(item.href));
  const homeHref = localizedPath("/", language);
  const advertiseHref = localizedPath("/join#join-pricing", language);
  const homeLoadingLabel = translate("פותחים את דף הבית...");
  const { account, openLogin } = useAccountAccess();
  const magazineActive = pathname === "/guides" || pathname.startsWith("/guides/");
  const activeWorld = pathname === "/gift-card" || pathname.startsWith("/gift-card/")
    ? "gift-card"
    : pathname === "/trails" || pathname.startsWith("/trails/")
      ? "trails"
      : pathname === "/attractions" || pathname.startsWith("/attractions/")
        ? "attractions"
        : variant;
  const searchLabel = {
    he: "חיפוש באתר",
    en: "Search the site",
    ru: "Поиск по сайту",
    fr: "Rechercher sur le site",
  }[language];
  const magazineCopy = {
    he: { badge: "חדש", label: "מגזין", menuLabel: "מגזין ומדריכים" },
    en: { badge: "New", label: "Magazine", menuLabel: "Magazine and guides" },
    ru: { badge: "Новое", label: "Журнал", menuLabel: "Журнал и путеводители" },
    fr: { badge: "Nouveau", label: "Magazine", menuLabel: "Magazine et guides" },
  }[language];
  const accountCopy = {
    he: { connected: "מחוברים לחשבון", title: "החשבון האישי שלי", summary: "אהובים, הזמנות ובקשות במקום אחד" },
    en: { connected: "Signed in", title: "My account", summary: "Favorites, bookings and requests in one place" },
    ru: { connected: "Вы вошли", title: "Мой аккаунт", summary: "Избранное, бронирования и запросы в одном месте" },
    fr: { connected: "Connecté", title: "Mon compte", summary: "Favoris, réservations et demandes au même endroit" },
  }[language];
  const accessibilityLabel = { he: "נגישות", en: "Accessibility", ru: "Специальные возможности", fr: "Accessibilité" }[language];

  useEffect(() => {
    const controller = new AbortController();
    void publicChrome(language, controller.signal)
      .then((payload: { primary?: ManagedLink[] | null; secondary?: ManagedLink[] | null } | null) => {
        if (payload) setManagedChrome({ language, ...payload });
      }).catch(() => undefined);
    return () => controller.abort();
  }, [language]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
        return;
      }

      if (event.key !== "Tab") return;
      const panel = document.querySelector<HTMLElement>(".menu-panel");
      const focusable = panel?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const desktopViewport = window.matchMedia("(min-width: 821px)");
    const openedFromMobile = !desktopViewport.matches;
    const handleViewportChange = () => {
      if (desktopViewport.matches) setMenuOpen(false);
    };
    const viewportFallback = openedFromMobile ? window.setInterval(handleViewportChange, 120) : undefined;

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);
    desktopViewport.addEventListener("change", handleViewportChange);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("orientationchange", handleViewportChange);
      desktopViewport.removeEventListener("change", handleViewportChange);
      if (viewportFallback !== undefined) window.clearInterval(viewportFallback);
    };
  }, [menuOpen]);

  const openResultSearch = useCallback(() => {
    const target = resultSearchRef.current;
    return Boolean(target && !target.dispatchEvent(new Event(OPEN_RESULT_SEARCH, { cancelable: true })));
  }, []);

  const openHeaderSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
    if (openResultSearch()) {
      delete (window as HeaderIntentWindow).__viiEarlyHeaderSearch;
      setSearchPending(false);
    } else if (expectsResultSearch) {
      setSearchPending(true);
    } else {
      delete (window as HeaderIntentWindow).__viiEarlyHeaderSearch;
      setSearchOpen(true);
    }
  }, [expectsResultSearch, openResultSearch, searchOpen]);

  useEffect(() => {
    if (!searchPending || !showHeaderSearch) return;
    const target = resultSearchRef.current;
    if (!target) return;
    const openWhenReady = () => {
      if (!openResultSearch()) return false;
      delete (window as HeaderIntentWindow).__viiEarlyHeaderSearch;
      setSearchPending(false);
      return true;
    };
    if (openWhenReady()) return;
    const observer = new MutationObserver(openWhenReady);
    observer.observe(target, { childList: true });
    const timer = window.setTimeout(() => {
      if (openWhenReady()) return;
      delete (window as HeaderIntentWindow).__viiEarlyHeaderSearch;
      setSearchPending(false);
      setSearchOpen(true);
    }, 1800);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [openResultSearch, pathname, searchPending, showHeaderSearch]);

  useLayoutEffect(() => {
    const button = searchButtonRef.current;
    if (!button) return;
    // Text rendered through a portal bubbles through its own React tree.
    // The native listener also handles clicks on that text and on the icon.
    button.addEventListener("click", openHeaderSearch);
    return () => button.removeEventListener("click", openHeaderSearch);
  }, [openHeaderSearch, showHeaderSearch]);

  useEffect(() => {
    const browser = window as HeaderIntentWindow;
    const intent = browser.__viiEarlyHeaderSearch;
    if (showHeaderSearch && intent?.url === location.pathname + location.search && Date.now() - intent.at < 15_000) {
      openHeaderSearch();
    } else if (!showHeaderSearch || previousSearchPath.current !== pathname) {
      setSearchOpen(false);
      setSearchPending(false);
    }
    previousSearchPath.current = pathname;
  }, [openHeaderSearch, pathname, showHeaderSearch]);

  const closeMenu = () => {
    setMenuOpen(false);
    window.setTimeout(() => menuButtonRef.current?.focus(), 0);
  };


  const openAccountLogin = () => {
    setMenuOpen(false);
    window.setTimeout(() => {
      menuButtonRef.current?.focus();
      openLogin();
    }, 0);
  };
  const menu = menuOpen && typeof document !== "undefined" ? createPortal(
    <div className="menu-layer" role="dialog" aria-modal="true" aria-label={translate("תפריט האתר")} onMouseDown={(event) => event.target === event.currentTarget && closeMenu()}>
      <nav ref={menuPanelRef} className="menu-panel" aria-label={translate("ניווט מלא")}>
        <div className="menu-panel__head">
          <Link href={homeHref} prefetch={false} data-vii-home-entry onClick={closeMenu} aria-label={translate("וי פור ויקיישן, דף הבית")} data-global-feedback="true" data-loading-label={homeLoadingLabel}>
            <img src="/vii-logo.png" alt={translate("וי פור ויקיישן")} title={translate("וי פור ויקיישן")} />
          </Link>
          <button ref={closeButtonRef} type="button" onClick={closeMenu} aria-label={translate("סגירת תפריט")}><CloseIcon /></button>
        </div>

        <div className="menu-panel__language">
          <LanguageSwitcher compact />
        </div>
        <AccessibilityWidget placement="menu" label={accessibilityLabel} />

        {account ? (
          <Link className="menu-panel__account" href="/account" onClick={closeMenu}>
            <span className="menu-panel__account-avatar" aria-hidden="true">{account.name.trim().slice(0, 1).toUpperCase()}</span>
            <span className="menu-panel__account-copy">
              <small>{accountCopy.connected}</small>
              <strong>{account.name}</strong>
              <span>{account.email}</span>
            </span>
          </Link>
        ) : (
          <button className="menu-panel__account" type="button" onClick={openAccountLogin}>
            <span className="menu-panel__account-avatar menu-panel__account-avatar--guest" aria-hidden="true"><UserIcon /></span>
            <span className="menu-panel__account-copy">
              <strong>{accountCopy.title}</strong>
              <span>{accountCopy.summary}</span>
            </span>
          </button>
        )}
        <div className="menu-panel__intro">
          <h2>{translate("לאן תרצו להגיע?")}</h2>
        </div>

        <div className="menu-panel__main">
          <Link href={advertiseHref} onClick={closeMenu}>
            <span><strong>{translate("פרסום באתר")}</strong><small>{translate("פרסום עסק, ספק, אטרקציה או מקום אירוח")}</small></span>
            <ArrowIcon />
          </Link>
          {managedNav.map((item) => (
            <Link key={item.href} href={item.href} data-vii-home-entry={nationalSearchEntryMode(item.href) ? "" : undefined} onClick={closeMenu}>
              <span><strong>{translate(item.label)}</strong><small>{translate(item.description)}</small></span>
              <ArrowIcon />
            </Link>
          ))}
        </div>

        <Link className="menu-panel__join" href={advertiseHref} onClick={closeMenu}>
          <ContactIcon />
          <span>
            <strong>{translate("פרסום והצטרפות לאתר")}</strong>
            <small>{translate("פרסום עסק, ספק, אטרקציה או מקום אירוח")}</small>
          </span>
          <ArrowIcon />
        </Link>

        <span className="menu-panel__section-title">{translate("עוד באתר")}</span>
        <div className="menu-panel__secondary">
          <Link href="/favorites?view=saved" onClick={closeMenu}><HeartIcon /><span>{translate("המקומות שאהבתי")}</span></Link>
          <Link href="/favorites?view=viewed" onClick={closeMenu}><EyeIcon /><span>{translate("נצפו לאחרונה")}</span></Link>
          {usingDefaultSecondary ? <>{enabled("gift-card") ? <Link href={localizedPath("/gift-card", language)} onClick={closeMenu}><GiftIcon /><span>{translate("גיפט קארד")}</span></Link> : null}<Link href="/destinations" onClick={closeMenu}><PinIcon /><span>{translate("יעדים")}</span></Link><Link href={localizedPath("/holidays", language)} onClick={closeMenu}><CalendarIcon /><span>{translate("נופש בחג")}</span></Link><Link href="/guides" onClick={closeMenu} aria-current={magazineActive ? "page" : undefined}><InfoIcon /><span>{magazineCopy.menuLabel}</span></Link><Link href="/questions" onClick={closeMenu}><InfoIcon /><span>{translate("שאלות ותשובות")}</span></Link><Link href="/accessibility" onClick={closeMenu}><AccessibilityIcon /><span>{translate("הצהרת נגישות")}</span></Link></> : <>{secondaryNav.map((item) => <Link key={item.id} href={localizedPath(item.href, language)} onClick={closeMenu} target={item.newWindow ? "_blank" : undefined} rel={item.newWindow ? "noopener noreferrer" : undefined} aria-current={item.id === "guides" && magazineActive ? "page" : undefined}><InfoIcon /><span>{translate(item.id === "guides" ? magazineCopy.menuLabel : item.label)}</span></Link>)}{secondaryNav.some((item) => item.href === "/holidays") ? null : <Link href={localizedPath("/holidays", language)} onClick={closeMenu}><CalendarIcon /><span>{translate("נופש בחג")}</span></Link>}</>}
        </div>

      </nav>
    </div>,
    document.body,
  ) : null;

  const searchMode = activeWorld === "events" || activeWorld === "spa" || activeWorld === "hourly" ? activeWorld : "vacation";
  const directoryWorld = activeWorld === "providers" || activeWorld === "trails" || activeWorld === "corporate" ? activeWorld : null;
  useEffect(() => {
    if (showHeaderSearch && !directoryWorld) warmQuickChoices();
  }, [showHeaderSearch, directoryWorld]);
  const searchWorld = headerWorldCompactLabel(searchPlace || directoryWorld ? activeWorld : searchMode, language);
  const searchTitle = searchPlace ? `${searchWorld}, ${searchPlace.name}` : directoryWorld ? searchWorld : headerSearchTitle(searchWorld, translate(searchDestination || "כל הארץ"), language);
  const dateCriteria = expectsResultSearch && ["from", "date", "dateMode"].some(key => searchParams.has(key))
    ? dateLabelFromSearch(searchParams, searchMode, language, false) : "";
  const party = initialVacationParty(searchParams, Number(searchParams.get("guests")) || 2);
  const participants = Number(searchParams.get("guests")) || 0;
  const maxPrice = Number(searchParams.get("maxPrice")) || 0;
  const criteria = searchMode === "vacation"
    ? [dateCriteria, translate(`${party.adults + party.children} אורחים`)].filter(Boolean).join(" · ")
    : searchMode === "hourly" ? maxPrice > 0 ? `₪ ${maxPrice}` : translate("ללא הגבלת מחיר")
      : [dateCriteria, searchMode === "events" && participants > 0 ? translate(`${participants} משתתפים`) : ""].filter(Boolean).join(" · ") || translate("בחרו תאריך");
  const directoryLabel = directoryWorld === "providers" ? "חיפוש ספק" : directoryWorld === "trails" ? "חיפוש מסלול" : "בונים הצעה";
  const directoryPath = directoryWorld === "providers" ? "/providers" : "/trails";
  const directoryAnchor = directoryWorld === "providers" ? "#world-results" : "#trail-search";
  const searchSummary = searchPlace?.location ?? (directoryWorld ? translate(directoryLabel) : criteria);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    window.requestAnimationFrame(() => searchButtonRef.current?.focus({ preventScroll: true }));
  }, []);
  const searchOverlay = showHeaderSearch && searchOpen
    ? directoryWorld
      ? <section className="special-search-panel" aria-label={translate(directoryLabel)} onKeyDown={event => {
          if (event.key === "Escape" && !event.defaultPrevented) closeSearch();
        }}>
          <SearchWorldTabs active={directoryWorld} onNavigate={closeSearch} />
          {directoryWorld === "corporate" ? <>
            <Link className="special-search-local" href={localizedPath("/corporate", language) + "#corporate-contact"} onClick={closeSearch}>{translate("בונים הצעה")}</Link>
            {enabled("events") && <Link className="special-search-local" href={localizedPath("/events/near-me", language)} onClick={closeSearch}>{translate("מקומות לאירועים קרובים אליי")}</Link>}
          </> : <form className="special-search-local special-search-local--form" action={localizedPath(directoryPath, language)} onSubmit={event => {
            event.preventDefault();
            const text = String(new FormData(event.currentTarget).get("q") ?? "").trim();
            const query = new URLSearchParams(text ? { q: text } : {});
            router.push(localizedPath(directoryPath, language) + (query.size ? "?" + query : "") + directoryAnchor);
            closeSearch();
          }}>
            <label className="provider-search"><span>{translate(directoryLabel)}</span><input name="q" type="search" placeholder={translate(directoryWorld === "providers" ? "שם, שירות או תחום" : "לדוגמה: כנרת, מפל, חוף")} /></label>
            <button className="button primary" type="submit">{translate("חיפוש")}</button>
          </form>}
          {directoryWorld !== "corporate" && <Link className="special-search-local" href={localizedPath(directoryPath + "/near-me", language)} onClick={closeSearch}>{translate("קרוב אליי")}</Link>}
        </section>
      : <SearchBox mode={searchMode} forceExpanded showWorlds initialLocation={searchDestination} onEditorClose={closeSearch} />
    : null;

  return (
    <>
      <header className="site-header">
        <div className="site-header__inner shell">
          <Link className="brand" href={homeHref} prefetch={false} data-vii-home-entry aria-label={translate("וי פור ויקיישן, דף הבית")}>
            <img src="/vii-logo.png" alt={translate("וי פור ויקיישן")} title={translate("וי פור ויקיישן")} />
          </Link>

          {showHeaderSearch && <button ref={searchButtonRef} type="button" className="header-results-search" data-vii-header-search aria-controls="vii-header-search-expansion" aria-expanded={searchOpen} aria-busy={searchPending || undefined}>
            <SearchIcon />
            <span className="sr-only">{searchLabel}</span>
            <span ref={resultSearchRef} className="site-header__results-search" data-vii-header-results-search />
            <span className="header-results-search__copy header-results-search__fallback-copy">
              <strong className="header-results-search__title" title={searchTitle}>{searchTitle}</strong>
              <span className="header-results-search__summary">{searchSummary}</span>
            </span>
          </button>}
          <div className="header-actions">
            <button ref={menuButtonRef} className="menu-button" type="button" aria-expanded={menuOpen} aria-haspopup="dialog" aria-label={translate("פתיחת תפריט")} onClick={() => setMenuOpen(true)}><MenuIcon /></button>
            <Link className="header-saved-places" href={localizedPath("/favorites?view=saved", language)} prefetch={false} aria-label={translate("המקומות שאהבתי")} title={translate("המקומות שאהבתי")}><HeartIcon /></Link>
          </div>
        </div>
      </header>
      {showHeaderSearch && <div id="vii-header-search-expansion" className="site-header__search-expansion shell" data-vii-header-search-expansion>{searchOverlay}</div>}
      {menu}
    </>
  );
}

export function MenuIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>; }
export function CloseIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>; }
export function HeartIcon({ filled = false }: { filled?: boolean }) { return <svg viewBox="0 0 24 24" aria-hidden="true" className={filled ? "filled" : ""}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" /></svg>; }
export function EyeIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.8" /></svg>; }
export function AccessibilityIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4" r="2" /><path d="M5 8h14M12 6v7m0 0-4 7m4-7 4 7" /></svg>; }
export function ArrowIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>; }
export function MapIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 5-2 8 3 5-2v13l-5 2-8-3-5 2V6Z" /><path d="M8 4v13m8-10v13" /></svg>; }
export function UserIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c.7-5 3.3-8 8-8s7.3 3 8 8" /></svg>; }
function ContactIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v12H8l-4 3V5Z" /><path d="M8 9h8M8 13h5" /></svg>; }
function InfoIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></svg>; }
