"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSiteLanguage } from "../i18n/locale-provider";
import { HomeSearchHero } from "./home-search-hero";
import { galleryHeroQuality, galleryHeroSizes, heroImageWidths } from "../lib/responsive-media";
import { ResponsiveCardImage } from "./responsive-card-image";
import "./public-navigation-preview.css";

export type NavigationPreview = { kind: "home"; committed?: boolean } | { kind: "place"; name: string; image: string };

function HomeNavigationPreview({ committed, onEngaged }: { committed: boolean; onEngaged: () => void }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const container = document.createElement("div");
    setHost(container);
    return () => container.remove();
  }, []);
  useLayoutEffect(() => {
    if (!host) return;
    const attach = () => {
      const target = document.querySelector(committed ? "[data-vii-home-search-destination]" : "[data-vii-navigation-preview-slot]");
      if (!target) return false;
      host.className = committed ? "public-navigation-preview--carried" : "public-navigation-preview public-navigation-preview--home";
      target.append(host);
      if (committed && document.activeElement === document.body && lastFocused.current?.isConnected) {
        lastFocused.current.focus({ preventScroll: true });
      }
      return true;
    };
    if (attach()) return;
    // The router can publish the URL before the streamed homepage shell mounts.
    const observer = new MutationObserver(() => { if (attach()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [committed, host]);
  return host && createPortal(<div onClickCapture={onEngaged} onFocusCapture={event => {
    if (event.target instanceof HTMLElement) lastFocused.current = event.target;
  }}><HomeSearchHero preview /></div>, host);
}

export function PublicNavigationPreview({ preview, onHomeSearchEngaged }: { preview: NavigationPreview | null; onHomeSearchEngaged: () => void }) {
  const { translate } = useSiteLanguage();
  useEffect(() => {
    if (preview && (preview.kind !== "home" || !preview.committed)) window.scrollTo(0, 0);
  }, [preview]);

  if (!preview) return null;
  if (preview.kind === "home") return <HomeNavigationPreview committed={Boolean(preview.committed)} onEngaged={onHomeSearchEngaged} />;
  const slot = document.querySelector("[data-vii-navigation-preview-slot]");
  if (!slot) return null;
  return createPortal(<section className="public-navigation-preview public-navigation-preview--place shell" aria-busy="true">
    <h1>{preview.name}</h1>
    <ResponsiveCardImage src={preview.image} alt={preview.name} title={preview.name} width="640" height="480" sizes={galleryHeroSizes(1)} quality={galleryHeroQuality} imageWidths={heroImageWidths} loading="eager" fetchPriority="high" decoding="async" />
    <p role="status">{translate("פותחים את העמוד")}</p>
  </section>, slot);
}
