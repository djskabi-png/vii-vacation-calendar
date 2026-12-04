"use client";

import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { localizedPath, stripLanguagePrefix } from "../i18n/locale-routing";
import { useSiteLanguage } from "../i18n/locale-provider";
import { spaDealCopy } from "../i18n/spa-deal-copy";
import { HomeEntrySearchContext, HomeSearchHero } from "./home-search-hero";
import { SearchBox } from "./search-box";
import type { HomeEntryDeals } from "../lib/home-entry-offers";
import { dealClockKey } from "../lib/deal-clock";
import { isFreshHomeOffer } from "../lib/home-offer-freshness";
import { HOME_ENTRY_READY_EVENT } from "../lib/home-entry-intent";

const offerSections = {
  nearby: { id: "home-live-deals", he: "נופש פנוי בתאריכים הקרובים", en: "Available stays", ru: "Доступное жильё", fr: "Séjours disponibles" },
  holiday: { id: "home-holiday-deals", he: "נופש פנוי בחגים", en: "Available stays for holidays", ru: "Отдых в праздники", fr: "Séjours disponibles pendant les fêtes" },
  spa: { id: "spa-package-deals", he: spaDealCopy.he.title, en: spaDealCopy.en.title, ru: spaDealCopy.ru.title, fr: spaDealCopy.fr.title },
  events: { id: "home-event-deals", he: "מקומות לאירועים בתאריכים הקרובים", en: "Event venues for upcoming dates", ru: "Площадки для мероприятий на ближайшие даты", fr: "Lieux événementiels pour les prochaines dates" },
};

type Entry = {
  sourcePath: string;
  destination: string;
  sourceMain: HTMLElement;
  originalDisplay: string;
  preview: HTMLElement;
  releasePreviewLayout: () => void;
  search: HTMLElement;
  offerHost: HTMLElement;
  stopWatchingSearch?: () => void;
  stopWatchingOffers?: () => void;
  keyboard: boolean;
  focused: HTMLElement | null;
  interacted: boolean;
  deals: HomeEntryDeals | null;
};

function pathKey(path: string) {
  return path.replace(/\/+$/, "") || "/";
}

function restoreSource(entry: Entry) {
  if (entry.sourceMain.style.display === "none") entry.sourceMain.style.display = entry.originalDisplay;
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

function moveOffers(slot: HTMLElement, entry: Entry) {
  if (entry.stopWatchingOffers) return;
  const home = slot.closest("main");
  const target = home?.querySelector("[data-vii-home-entry-offer-slot]");
  if (!home || !target || !entry.deals) return;
  const verifiedCards = `#${offerSections[entry.deals.kind].id}-rail a[href]`;
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timeout);
    entry.offerHost.remove();
  };
  const observer = new MutationObserver(() => { if (home.querySelector(verifiedCards)) stop(); });
  const timeout = window.setTimeout(stop, 8000);
  entry.stopWatchingOffers = stop;
  if (home.querySelector(verifiedCards)) stop();
  else {
    target.append(entry.offerHost);
    observer.observe(home, { childList: true, subtree: true });
  }
}

export function HomeEntryNavigation({ children, vacationEnabled, deals }: { children: ReactNode; vacationEnabled: boolean; deals?: HomeEntryDeals | null }) {
  const pathname = pathKey(usePathname() || "/");
  const { language, translate } = useSiteLanguage();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [transferredEntry, setTransferredEntry] = useState<Entry | null>(null);
  const home = pathKey(localizedPath("/", language));
  const arrived = entry?.destination === pathname;
  const pending = entry?.sourcePath === pathname;
  const previewVisible = pending || arrived && transferredEntry !== entry;
  const offerTitle = entry?.deals ? offerSections[entry.deals.kind][language] : "";
  const attachPreviewSearch = useCallback((slot: HTMLDivElement | null) => {
    if (slot && entry && !entry.search.isConnected) moveSearch(slot, entry);
  }, [entry]);
  const attachSearch = useCallback((slot: HTMLDivElement | null) => {
    if (!slot || !entry) return;
    entry.stopWatchingSearch?.();
    moveOffers(slot, entry);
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
    if (!vacationEnabled || entry || !/^\/(events|spas|hourly)(?:\/|$)/.test(stripLanguagePrefix(pathname))) return;
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-vii-home-entry]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const destination = new URL(link.href);
      if (destination.origin !== location.origin || pathKey(destination.pathname) !== home || destination.search || destination.hash) return;
      const main = document.querySelector<HTMLElement>("#main-content");
      if (!main) return;
      const preview = document.createElement("main");
      preview.className = "home-page";
      preview.dataset.viiHomeEntry = "";
      preview.dataset.world = "vacation";
      preview.dataset.worldSurface = "vacation";
      preview.style.position = "absolute";
      preview.style.insetInline = "0";
      const spacer = document.createElement("div");
      const positionPreview = () => {
        if (spacer.isConnected) preview.style.top = `${spacer.getBoundingClientRect().top + window.scrollY}px`;
        spacer.style.height = `${preview.getBoundingClientRect().height}px`;
      };
      const sizeObserver = new ResizeObserver(positionPreview);
      const releasePreviewLayout = () => {
        sizeObserver.disconnect();
        window.removeEventListener("resize", positionPreview);
        spacer.remove();
      };
      const search = document.createElement("div");
      search.style.display = "contents";
      const offerHost = document.createElement("div");
      offerHost.style.display = "contents";
      const now = new Date();
      const verified = deals && dealClockKey(now) === deals.clockKey && isFreshHomeOffer(deals, now.getTime()) ? deals : null;
      const next: Entry = { sourcePath: pathname, destination: home, sourceMain: main,
        originalDisplay: main.style.display, preview, releasePreviewLayout, search, offerHost, keyboard: event.detail === 0, focused: null, interacted: false, deals: verified };
      const noteInteraction = () => {
        next.interacted = true;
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

      // The router can remove the source page before the destination slot
      // mounts. Put the interactive preview outside both routed page trees.
      main.before(spacer);
      document.body.append(preview);
      main.style.display = "none";
      window.scrollTo(0, 0);
      positionPreview();
      // Keep the ordinary Link responsible for history and the route request.
      // Only the already available search control is mounted immediately.
      flushSync(() => {
        setTransferredEntry(null);
        setEntry(next);
      });
      positionPreview();
      sizeObserver.observe(preview);
      window.addEventListener("resize", positionPreview);
    }
    document.addEventListener("click", onClick, true);
    document.documentElement.dataset.viiHomeEntryReady = "";
    document.dispatchEvent(new Event(HOME_ENTRY_READY_EVENT));
    return () => {
      document.removeEventListener("click", onClick, true);
      delete document.documentElement.dataset.viiHomeEntryReady;
    };
  }, [deals, entry, home, pathname, vacationEnabled]);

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
      entry.stopWatchingOffers?.();
      entry.offerHost.remove();
    };
  }, [entry]);

  useEffect(() => {
    if (!entry || !previewVisible) return;
    // The router can take longer than the preview deadline. A visitor who
    // started using search must keep that same form and its current input.
    const timeout = window.setTimeout(() => { if (!entry.interacted) setEntry(null); }, 8000);
    const pageLeft = () => setEntry(null);
    window.addEventListener("popstate", pageLeft, { once: true });
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("popstate", pageLeft);
    };
  }, [entry, previewVisible]);

  return <HomeEntrySearchContext.Provider value={arrived ? attachSearch : null}>
    {children}
    {previewVisible && entry ? createPortal(
      <HomeEntrySearchContext.Provider value={attachPreviewSearch}>
        <HomeSearchHero headline={translate("החופש שלכם מתחיל כאן")} />
        {entry.deals && <div ref={element => { if (element && !entry.offerHost.isConnected) element.append(entry.offerHost); }} style={{ display: "contents" }} />}
      </HomeEntrySearchContext.Provider>, entry.preview,
    ) : null}
    {entry?.deals ? createPortal(<section className="section home-vacation-discovery" aria-label={offerTitle}>
          <div className="shell home-vacation-strip">
            <div className="home-vacation-strip__head"><h2>{offerTitle}</h2></div>
            <div className="home-vacation-strip__track home-vacation-strip__track--destinations" data-vii-home-entry-offers>
              {entry.deals.deals.map(({ id, name, city, image, href }, index) =>
                <a key={id} className="home-vacation-card home-vacation-card--destination" href={localizedPath(href, language)}>
                  {image && <img src={image} alt="" title="" data-image-role="decorative" decoding="async"
                    fetchPriority={index === 0 ? "high" : "auto"}
                    onError={event => { event.currentTarget.hidden = true; }} />}
                  <div><h3>{name}</h3>{city && <p>{city}</p>}</div>
                </a>)}
            </div>
          </div>
        </section>, entry.offerHost) : null}
    {entry ? createPortal(<SearchBox homePreview showWorlds homeEntryPath={entry.destination} />, entry.search) : null}
  </HomeEntrySearchContext.Provider>;
}
