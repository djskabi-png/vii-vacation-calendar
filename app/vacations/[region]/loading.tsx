"use client";

import { useSiteLanguage } from "../../i18n/locale-provider";
import { SiteHeader } from '../../site-header';

const copy = {
  he: "טוענים מקומות באזור",
  en: "Loading places in this area",
  ru: "Загружаем места в этом районе",
  fr: "Chargement des lieux dans cette région",
} as const;

export default function VacationRegionLoading() {
  const { language } = useSiteLanguage();
  return <><SiteHeader variant="vacation" /><main id="main-content" className="vacation-route-loading" aria-busy="true" aria-live="polite">
    <div className="vacation-route-loading__mark" aria-hidden="true"><span /><span /><span /></div>
    <h2>{copy[language]}</h2>
    <div className="vacation-route-loading__cards" aria-hidden="true">
      <span /><span /><span />
    </div>
  </main></>;
}
