"use client";

import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { localizedPath, stripLanguagePrefix } from "../i18n/locale-routing";
import { useSiteLanguage } from "../i18n/locale-provider";
import { HomeEntrySearchContext, HomeSearchHero } from "./home-search-hero";
import { SearchBox } from "./search-box";

type Entry = {
  sourcePath: string;
  destination: string;
  sourceMain: HTMLElement;
  originalDisplay: string;
  preview: HTMLElement;
  releasePreviewLayout: () => void;
  search: HTMLElement;
  keyboard: boolean;
  focused: HTMLElement | null;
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

export function HomeEntryNavigation({ children, vacationEnabled }: { children: ReactNode; vacationEnabled: boolean }) {
  const pathname = pathKey(usePathname() || "/");
  const { language, translate } = useSiteLanguage();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [transferredEntry, setTransferredEntry] = useState<Entry | null>(null);
  const home = pathKey(localizedPath("/", language));
  const arrived = entry?.destination === pathname;
  const pending = entry?.sourcePath === pathname;
  const previewVisible = pending || arrived && transferredEntry !== entry;
  const attachPreviewSearch = useCallback((slot: HTMLDivElement | null) => {
    if (slot && entry && !entry.search.isConnected) moveSearch(slot, entry);
  }, [entry]);
  const attachSearch = useCallback((slot: HTMLDivElement | null) => {
    if (!slot || !entry) return;
    moveSearch(slot, entry);
    // On Safari the active popover closes if its host leaves the document.
    // Keep the preview attached until the real slot has received that host.
    restoreSource(entry);
    setTransferredEntry(entry);
  }, [entry]);

  useEffect(() => {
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
      const next: Entry = { sourcePath: pathname, destination: home, sourceMain: main,
        originalDisplay: main.style.display, preview, releasePreviewLayout, search, keyboard: event.detail === 0, focused: null };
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
    return () => document.removeEventListener("click", onClick, true);
  }, [entry, home, pathname, vacationEnabled]);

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
      restoreSource(entry);
      entry.search.remove();
    };
  }, [entry]);

  useEffect(() => {
    if (!entry || !previewVisible) return;
    const timeout = window.setTimeout(() => setEntry(null), 8000);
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
      </HomeEntrySearchContext.Provider>, entry.preview,
    ) : null}
    {entry ? createPortal(<SearchBox homePreview showWorlds homeEntryPath={entry.destination} />, entry.search) : null}
  </HomeEntrySearchContext.Provider>;
}
