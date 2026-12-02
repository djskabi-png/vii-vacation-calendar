"use client";

import { usePathname } from "next/navigation";
import { vacationRegionBySlug } from "../../data/vacation-landings";
import { useSiteLanguage } from "../../i18n/locale-provider";
import { stripLanguagePrefix } from "../../i18n/locale-routing";
import { SiteHeader } from '../../site-header';

const copy = {
  he: "טוענים מקומות באזור",
  en: "Loading places in this area",
  ru: "Загружаем места в этом районе",
  fr: "Chargement des lieux dans cette région",
} as const;

export default function VacationRegionLoading() {
  const { language } = useSiteLanguage();
  const pathname = stripLanguagePrefix(usePathname());
  const region = vacationRegionBySlug(pathname.split("/").filter(Boolean).at(-1));
  return <><SiteHeader variant="vacation" searchDestination={region?.label} /><main id="main-content" className="vacation-route-loading" aria-busy="true" aria-live="polite">
    <div className="vacation-route-loading__mark" aria-hidden="true"><span /><span /><span /></div>
    <h2>{copy[language]}</h2>
    <div className="vacation-route-loading__cards" aria-hidden="true">
      <span /><span /><span />
    </div>
  </main></>;
}
