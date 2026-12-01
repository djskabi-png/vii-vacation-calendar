"use client";

import { useEffect, useRef, useState } from "react";
import { NAVIGATION_END_EVENT, NAVIGATION_START_EVENT, NAVIGATION_RECOVERY_DELAY_MS } from "../lib/navigation-recovery";
import { peekFreshPublishedSearchCatalog } from "../lib/published-catalog-client-cache";
import { vacationSearchPreview } from "../lib/vacation-search-preview";
import { ResponsiveCardImage } from "./responsive-card-image";

export function VacationSearchPreview() {
  const [preview, setPreview] = useState<ReturnType<typeof vacationSearchPreview>>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let timeout: number | undefined;
    let activeHref: string | undefined;
    const clear = () => {
      window.clearTimeout(timeout);
      activeHref = undefined;
      setPreview(null);
    };
    const begin = (event: Event) => {
      const detail = (event as CustomEvent<{ href?: string; retry?: "manual" }>).detail;
      if (!detail?.href) return;
      const target = new URL(detail.href, location.href);
      if (activeHref === target.href) return;
      clear();
      if (detail.retry !== "manual") return;
      const next = vacationSearchPreview(target, new URL(location.href), peekFreshPublishedSearchCatalog("vacations"));
      if (!next) return;
      activeHref = target.href;
      setPreview(next);
      timeout = window.setTimeout(clear, NAVIGATION_RECOVERY_DELAY_MS);
    };
    window.addEventListener(NAVIGATION_START_EVENT, begin);
    window.addEventListener(NAVIGATION_END_EVENT, clear);
    window.addEventListener("popstate", clear);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener(NAVIGATION_START_EVENT, begin);
      window.removeEventListener(NAVIGATION_END_EVENT, clear);
      window.removeEventListener("popstate", clear);
    };
  }, []);

  useEffect(() => { if (preview) title.current?.focus(); }, [preview]);

  if (!preview) return null;
  return <section className="shell vacation-search-preview" aria-labelledby="vacation-search-preview-heading">
    <h1 id="vacation-search-preview-heading" ref={title} tabIndex={-1}>נופש ב{preview.region.label}</h1>
    <p role="status">מקומות באזור שבחרתם. רשימת התוצאות המלאה נטענת.</p>
    <ul className="vacation-search-preview__places">
      {preview.places.map(place => <li key={place.slug}>
        <a href={`/business?id=${place.slug}`}>
          {typeof place.image === "string" && (/^\/(?!\/)/.test(place.image) || place.image.startsWith("https://")) ? <ResponsiveCardImage src={place.image} alt="" data-image-role="decorative" width="640" height="480" loading="lazy" decoding="async" /> : null}
          <div><strong>{place.name}</strong>{place.location ? <span>{place.location}</span> : null}</div>
        </a>
      </li>)}
    </ul>
  </section>;
}
