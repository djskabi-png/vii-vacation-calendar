"use client";

import type { ReactNode } from "react";
import { useSiteLanguage } from "../i18n/locale-provider";
import { SearchBox } from "./search-box";

export function HomeSearchHero({ children, preview = false }: { children?: ReactNode; preview?: boolean }) {
  const { translate } = useSiteLanguage();
  return <section className="home-hero">
    <div className="shell home-hero__content">
      <h1>{translate("כל מה שעושים בחופש, במקום אחד")}</h1>
      <p>{translate("נופש, ספא, אירועים ופעילויות. מחפשים ומזמינים ישר כאן.")}</p>
      {preview ? <SearchBox showWorlds /> : <div data-vii-home-search-destination><div data-vii-default-home-search><SearchBox showWorlds /></div></div>}
      {children}
    </div>
  </section>;
}
