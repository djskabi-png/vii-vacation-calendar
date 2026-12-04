"use client";

import { usePathname } from "next/navigation";
import { vacationRegionBySlug } from "../../data/vacation-landings";
import { useSiteLanguage } from "../../i18n/locale-provider";
import { stripLanguagePrefix } from "../../i18n/locale-routing";
import { SiteHeader } from '../../site-header';
import { RegionalSearchLoading } from "../../components/regional-search-loading";

const copy = {
  he: "טוענים מקומות באזור",
  en: "Loading places in this area",
  ru: "Загружаем места в этом районе",
  fr: "Chargement des lieux dans cette région",
} as const;

export default function VacationRegionLoading() {
  const { language, translate } = useSiteLanguage();
  const pathname = stripLanguagePrefix(usePathname());
  const region = vacationRegionBySlug(pathname.split("/").filter(Boolean).at(-1));
  return <><SiteHeader variant="vacation" searchDestination={region?.label} /><RegionalSearchLoading title={region ? translate(`נופש ב${region.label}`) : copy[language]} status={copy[language]} /></>;
}
