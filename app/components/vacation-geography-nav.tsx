"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import type { Property } from "../data/site-data";
import { vacationRegionHierarchy, type VacationRegion } from "../data/vacation-landings";
import { useSiteLanguage } from "../i18n/locale-provider";

export function VacationGeographyNav({ region, inventory }: { region: VacationRegion; inventory: Property[] }) {
  const { translate } = useSiteLanguage();
  const hierarchy = vacationRegionHierarchy(region, inventory);
  const nav = useRef<HTMLElement>(null);
  const group = useId();
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) {
        nav.current?.querySelector("details[open]")?.removeAttribute("open");
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  if (!hierarchy.subregions.length && !hierarchy.towns.length) return null;
  return <nav ref={nav} className="vacation-geography-nav" aria-label={translate("אזורים ויישובים בנופש")} onKeyDown={event => {
    if (event.key !== "Escape") return;
    const open = nav.current?.querySelector<HTMLDetailsElement>("details[open]");
    if (!open) return;
    event.stopPropagation();
    open.open = false;
    open.querySelector("summary")?.focus();
  }}>
    {hierarchy.subregions.length ? <details name={group}>
      <summary><span>{translate("אזורים")} · {translate(region.label)}</span><span className="modern-select__chevron" aria-hidden="true" /></summary>
      <div className="vacation-geography-nav__links">
        {hierarchy.subregions.map((item) => <Link key={`area-${item.label}`} href={item.path}><span>{translate(item.label)}</span><small>{item.count}</small></Link>)}
      </div>
    </details> : null}
    {hierarchy.towns.length ? <details name={group}>
      <summary><span>{translate("יישובים באזור")}</span><span className="modern-select__chevron" aria-hidden="true" /></summary>
      <div className="vacation-geography-nav__links">
        {hierarchy.towns.map((item) => <Link key={`town-${item.label}`} href={item.path}><span>{translate(item.label)}</span><small>{item.count}</small></Link>)}
      </div>
    </details> : null}
  </nav>;
}
