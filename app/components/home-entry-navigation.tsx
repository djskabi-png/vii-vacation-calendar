"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useSiteLanguage } from "../i18n/locale-provider";
import { HomeSearchHero } from "./home-search-hero";
import { HomeBodyLoading } from "./home-body-loading";
import { SearchBox, warmSpaSearchCalendar } from "./search-box";
import { DiscoveryWorldHeroView } from "./discovery-world-hero-view";
import { EventsLandingHero, SpaLandingHero } from "./national-world-heroes";
import { WorldQuickSearches } from "./world-quick-searches";
import { defaultEventHero } from "../lib/event-hero-defaults";
import { defaultWorldLandingPresentations } from "../lib/world-landing-defaults";
import { localizedPath } from "../i18n/locale-routing";
import { WorldEntrySearchContext } from "./world-entry-search-context";
import { HOME_ENTRY_READY_EVENT, nationalSearchEntryMode } from "../lib/home-entry-intent";
import { NAVIGATION_END_EVENT, NAVIGATION_START_EVENT } from "../lib/navigation-recovery";
import type { WorldAvailability } from "../lib/world-availability";
import type { SearchMode } from "../data/search-taxonomy";

type Entry = {
  sourcePath: string;
  destination: string;
  mode: SearchMode;
  sourceMain: HTMLElement;
  preview: HTMLElement;
  releasePreviewLayout: () => void;
  search: HTMLElement;
  stopWatchingSearch?: () => void;
  keyboard: boolean;
  focused: HTMLElement | null;
  restored?: boolean;
};

function pathKey(path: string) {
  return path.replace(/\/+$/, "") || "/";
}

function restoreSource(entry: Entry) {
  if (entry.restored) return;
  entry.restored = true;
  delete entry.sourceMain.dataset.viiHomeEntrySource;
  delete document.documentElement.dataset.viiHomeEntryPending;
  entry.releasePreviewLayout();
  entry.preview.remove();
}

function moveSearch(slot: HTMLElement, entry: Entry) {
  const { search } = entry;
  if (search.parentElement === slot) return;
  const focused = search.contains(document.activeElement) && document.activeElement instanceof HTMLElement
    ? document.activeElement : entry.focused;
  const mover = slot as HTMLElement & { moveBefore?: (node: Node, reference: Node | null) => void };
  if (search.isConnected && focused && mover.moveBefore) mover.moveBefore(search, null);
  else {
    slot.append(search);
    const editor = search.querySelector<HTMLElement>('[data-mobile-editor="true"][popover="manual"]');
    if (editor?.showPopover && !editor.matches(":popover-open")) editor.showPopover();
    if (focused && search.contains(focused)) focused.focus({ preventScroll: true });
  }
}

const worldEntryBreadcrumbs = { spa: "בתי ספא", events: "אירועים", hourly: "חדרים לפי שעה" } as const;

function NationalWorldEntryHero({ mode }: { mode: keyof typeof worldEntryBreadcrumbs }) {
  const { language, translate } = useSiteLanguage();
  const breadcrumbs = [
    { name: translate("ראשי"), path: localizedPath("/", language) },
    { name: translate(worldEntryBreadcrumbs[mode]) },
  ];
  const search = <SearchBox mode={mode} compact showWorlds worldEntrySlot />;
  const source = mode === "events" ? defaultEventHero : defaultWorldLandingPresentations[mode];
  const title = translate(source.title);
  const description = translate(source.description);
  if (mode === "events") {
    return <EventsLandingHero breadcrumbs={breadcrumbs} proofLabel={translate("יתרונות החיפוש")} presentation={{
      ...defaultEventHero, title, description, eyebrow: translate(source.eyebrow), proof: source.proof.map(translate),
    }}>{search}</EventsLandingHero>;
  }
  if (mode === "spa") {
    return <SpaLandingHero breadcrumbs={breadcrumbs} heading={<><h1>{title}</h1><p>{description}</p></>} image={source.heroImages[0]} translate={translate}>
      {search}
    </SpaLandingHero>;
  }
  const hourly = defaultWorldLandingPresentations.hourly;
  return <DiscoveryWorldHeroView type="hourly" breadcrumbs={breadcrumbs} countLabel={translate("מקומות לשהייה קצרה")} targetId="world-results" presentation={{
    ...hourly, title, description, eyebrow: translate(hourly.eyebrow), proof: hourly.proof.map(translate) as typeof hourly.proof,
  }}>{search}<WorldQuickSearches mode={mode} /></DiscoveryWorldHeroView>;
}

export function HomeEntryNavigation({ children, availableWorlds }: { children: ReactNode; availableWorlds: WorldAvailability }) {
  const pathname = pathKey(usePathname() || "/");
  const router = useRouter();
  const { translate } = useSiteLanguage();
  const previewContainer = useRef<HTMLDivElement>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [transferredEntry, setTransferredEntry] = useState<Entry | null>(null);
  const arrived = Boolean(entry && pathname === entry.destination);
  const pending = entry?.sourcePath === pathname;
  const previewVisible = pending || arrived && transferredEntry !== entry;
  const attachPreviewSearch = useCallback((slot: HTMLDivElement | null) => {
    if (slot && entry && !entry.search.isConnected) moveSearch(slot, entry);
  }, [entry]);
  const attachSearch = useCallback((slot: HTMLDivElement | null) => {
    if (!slot || !entry) return;
    entry.stopWatchingSearch?.();
    const transfer = () => {
      entry.stopWatchingSearch?.();
      if (!slot.isConnected) return;
      moveSearch(slot, entry);
      restoreSource(entry);
      setTransferredEntry(entry);
    };
    const activeEditor = '[data-mobile-editor="true"]';
    const editor = entry.search.querySelector<HTMLElement>(activeEditor);
    if (!editor) {
      transfer();
      return;
    }

    // Moving the active top layer can close Safari's editor and keyboard.
    // Reveal the real Home behind it, then transfer the same search once
    // the visitor has selected a destination or closed the editor.
    entry.releasePreviewLayout();
    const previewVisibility = entry.preview.style.visibility;
    const editorVisibility = editor.style.visibility;
    entry.preview.style.visibility = "hidden";
    editor.style.visibility = "visible";
    const observer = new MutationObserver(() => {
      if (!entry.search.querySelector(activeEditor)) transfer();
    });
    observer.observe(entry.search, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-mobile-editor"] });
    entry.stopWatchingSearch = () => {
      observer.disconnect();
      entry.preview.style.visibility = previewVisibility;
      editor.style.visibility = editorVisibility;
      entry.stopWatchingSearch = undefined;
    };
  }, [entry]);

  useLayoutEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target.toLowerCase() !== "_self") || link.hasAttribute("download")
        || link.getAttribute("aria-disabled") === "true" || link.closest("[inert]")) return;
      const destination = new URL(link.href);
      const destinationPath = pathKey(destination.pathname);
      const mode = nationalSearchEntryMode(destinationPath);
      if (destination.origin !== location.origin || !mode || !availableWorlds[mode] || destination.search || destination.hash) return;
      const previous = entry && !entry.restored ? entry : null;
      if (previous?.destination === destinationPath) {
        event.preventDefault();
        return;
      }
      if (destinationPath === pathname) {
        if (previous?.sourcePath === pathname) {
          event.preventDefault();
          previous.stopWatchingSearch?.();
          restoreSource(previous);
          setEntry(null);
          setTransferredEntry(null);
          window.dispatchEvent(new Event(NAVIGATION_END_EVENT));
          router.replace(destinationPath, { scroll: false });
        }
        return;
      }
      const main = document.querySelector<HTMLElement>("#main-content") ?? document.querySelector<HTMLElement>("main");
      const header = link.closest("header.site-header") ?? document.querySelector("header.site-header");
      const container = previewContainer.current;
      if (!main || !header || !container) return;
      event.preventDefault();
      if (mode === "spa") warmSpaSearchCalendar();
      if (previous) {
        previous.stopWatchingSearch?.();
        restoreSource(previous);
      }
      const preview = document.createElement("main");
      preview.className = mode === "vacation" ? "home-page" : mode === "events" ? "events-page"
        : `world-page world-page--${mode} world-page--with-cross-sell${mode === "spa" ? " site-page--spa" : ""}`;
      preview.dataset.viiHomeEntry = "";
      preview.dataset.viiWorldEntryDestination = destinationPath;
      preview.dataset.world = mode;
      preview.dataset.worldSurface = mode;
      preview.style.position = "absolute";
      const surface = header.closest(".site-page") ?? document.body;
      const positionPreview = () => {
        const top = header.getBoundingClientRect().bottom + window.scrollY;
        const bounds = surface.getBoundingClientRect();
        preview.style.top = `${top}px`;
        preview.style.left = `${bounds.left + surface.clientLeft + window.scrollX}px`;
        preview.style.width = `${surface.clientWidth}px`;
        document.body.style.setProperty("--vii-home-entry-height", `${top + preview.getBoundingClientRect().height}px`);
      };
      const sizeObserver = new ResizeObserver(positionPreview);
      let layoutReleased = false;
      const releasePreviewLayout = () => {
        if (layoutReleased) return;
        layoutReleased = true;
        sizeObserver.disconnect();
        window.removeEventListener("resize", positionPreview);
        document.body.style.removeProperty("--vii-home-entry-height");
      };
      const search = document.createElement("div");
      search.style.display = "contents";
      const next: Entry = { sourcePath: pathname, destination: destinationPath, mode, sourceMain: main,
        preview, releasePreviewLayout, search, keyboard: event.detail === 0, focused: null };
      const noteInteraction = () => {
        preview.dataset.viiHomeEntryEngaged = "";
      };
      search.addEventListener("input", noteInteraction);
      search.addEventListener("click", noteInteraction);
      search.addEventListener("focusin", event => {
        if (event.target instanceof HTMLElement) next.focused = event.target;
      });
      search.addEventListener("focusout", event => {
        if (event.relatedTarget instanceof Element && !search.contains(event.relatedTarget)) next.focused = null;
      });

      // Keep the preview outside the routed page. A source Suspense boundary
      // may still be hydrating when its shared logo is already interactive.
      container.append(preview);
      main.dataset.viiHomeEntrySource = "";
      document.documentElement.dataset.viiHomeEntryPending = "";
      window.scrollTo(0, 0);
      positionPreview();
      // The shared host owns this transition as soon as it can mount the
      // search, even if a source page's Link has not hydrated yet.
      flushSync(() => {
        setTransferredEntry(null);
        setEntry(next);
      });
      positionPreview();
      sizeObserver.observe(preview);
      window.addEventListener("resize", positionPreview);
      window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href: destination.href } }));
      router.push(destinationPath, { scroll: false });
    }
    document.addEventListener("click", onClick, true);
    document.documentElement.dataset.viiHomeEntryReady = "";
    document.dispatchEvent(new Event(HOME_ENTRY_READY_EVENT));
    return () => {
      document.removeEventListener("click", onClick, true);
      delete document.documentElement.dataset.viiHomeEntryReady;
    };
  }, [availableWorlds, entry, pathname, router]);

  useLayoutEffect(() => {
    if (!entry) return;
    if (pending) {
      if (entry.keyboard) {
        const heading = entry.preview.querySelector("h1");
        heading?.setAttribute("tabindex", "-1");
        heading?.focus({ preventScroll: true });
      }
    } else if (!arrived) {
      restoreSource(entry);
      setEntry(null);
      setTransferredEntry(null);
    }
  }, [entry, pending, arrived]);

  useEffect(() => {
    if (!entry) return;
    return () => {
      entry.stopWatchingSearch?.();
      restoreSource(entry);
      entry.search.remove();
    };
  }, [entry]);

  useEffect(() => {
    if (!entry || !previewVisible) return;
    // NavigationProgress owns stalled-route recovery. Keep the destination
    // visible while it retries or shows a retry action.
    const pageLeft = () => setEntry(null);
    window.addEventListener("popstate", pageLeft, { once: true });
    return () => window.removeEventListener("popstate", pageLeft);
  }, [entry, previewVisible]);

  return <WorldEntrySearchContext.Provider value={arrived && entry ? { mode: entry.mode, attach: attachSearch } : null}>
    {children}
    <div ref={previewContainer} data-vii-home-entry-host />
    {previewVisible && entry ? createPortal(
      <WorldEntrySearchContext.Provider value={{ mode: entry.mode, attach: attachPreviewSearch }}>
        {entry.mode === "vacation" ? <>
          <HomeSearchHero headline={translate("החופש שלכם מתחיל כאן")} />
          <HomeBodyLoading label={translate("פותחים את דף הבית...")} />
        </> : <>
          <NationalWorldEntryHero mode={entry.mode} />
          <HomeBodyLoading label={translate("טוענים מקומות שמתאימים לחיפוש...")} />
        </>}
      </WorldEntrySearchContext.Provider>, entry.preview,
    ) : null}
    {entry ? createPortal(<SearchBox mode={entry.mode} homePreview={entry.mode === "vacation"} compact={entry.mode !== "vacation"} showWorlds homeEntryPath={entry.destination} />, entry.search, entry.destination) : null}
  </WorldEntrySearchContext.Provider>;
}
