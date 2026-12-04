"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { stripLanguagePrefix } from "../i18n/locale-routing";
import { useSiteLanguage } from "../i18n/locale-provider";
import { HomeEntrySearchContext, HomeSearchHero } from "./home-search-hero";
import { HomeBodyLoading } from "./home-body-loading";
import { SearchBox } from "./search-box";
import { HOME_ENTRY_READY_EVENT } from "../lib/home-entry-intent";
import { NAVIGATION_START_EVENT } from "../lib/navigation-recovery";

type Entry = {
  sourcePath: string;
  destination: string;
  sourceMain: HTMLElement;
  preview: HTMLElement;
  releasePreviewLayout: () => void;
  search: HTMLElement;
  stopWatchingSearch?: () => void;
  keyboard: boolean;
  focused: HTMLElement | null;
  interacted: boolean;
};

function pathKey(path: string) {
  return path.replace(/\/+$/, "") || "/";
}

function restoreSource(entry: Entry) {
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

export function HomeEntryNavigation({ children, vacationEnabled }: { children: ReactNode; vacationEnabled: boolean }) {
  const pathname = pathKey(usePathname() || "/");
  const router = useRouter();
  const { translate } = useSiteLanguage();
  const previewContainer = useRef<HTMLDivElement>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [transferredEntry, setTransferredEntry] = useState<Entry | null>(null);
  const atHome = stripLanguagePrefix(pathname) === "/";
  const arrived = Boolean(entry && atHome);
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
    if (!vacationEnabled || entry || atHome) return;
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-vii-home-entry]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const destination = new URL(link.href);
      const destinationPath = pathKey(destination.pathname);
      if (destination.origin !== location.origin || stripLanguagePrefix(destinationPath) !== "/" || destination.search || destination.hash) return;
      const main = document.querySelector<HTMLElement>("#main-content") ?? document.querySelector<HTMLElement>("main");
      const header = link.closest("header.site-header") ?? document.querySelector("header.site-header");
      const container = previewContainer.current;
      if (!main || !header || !container) return;
      event.preventDefault();
      const preview = document.createElement("main");
      preview.className = "home-page";
      preview.dataset.viiHomeEntry = "";
      preview.dataset.world = "vacation";
      preview.dataset.worldSurface = "vacation";
      preview.style.position = "absolute";
      preview.style.insetInline = "0";
      const positionPreview = () => {
        const top = header.getBoundingClientRect().bottom + window.scrollY;
        preview.style.top = `${top}px`;
        document.body.style.setProperty("--vii-home-entry-height", `${top + preview.getBoundingClientRect().height}px`);
      };
      const sizeObserver = new ResizeObserver(positionPreview);
      const releasePreviewLayout = () => {
        sizeObserver.disconnect();
        window.removeEventListener("resize", positionPreview);
        document.body.style.removeProperty("--vii-home-entry-height");
      };
      const search = document.createElement("div");
      search.style.display = "contents";
      const next: Entry = { sourcePath: pathname, destination: destinationPath, sourceMain: main,
        preview, releasePreviewLayout, search, keyboard: event.detail === 0, focused: null, interacted: false };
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
  }, [atHome, entry, pathname, router, vacationEnabled]);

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
    <div ref={previewContainer} data-vii-home-entry-host />
    {previewVisible && entry ? createPortal(
      <HomeEntrySearchContext.Provider value={attachPreviewSearch}>
        <HomeSearchHero headline={translate("החופש שלכם מתחיל כאן")} />
        <HomeBodyLoading label={translate("פותחים את דף הבית...")} />
      </HomeEntrySearchContext.Provider>, entry.preview,
    ) : null}
    {entry ? createPortal(<SearchBox homePreview showWorlds homeEntryPath={entry.destination} />, entry.search) : null}
  </HomeEntrySearchContext.Provider>;
}
