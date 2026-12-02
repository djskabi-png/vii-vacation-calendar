"use client";

import type { ReactNode } from "react";
import { useSiteLanguage } from "../i18n/locale-provider";
import { SearchBox } from "./search-box";

export function HomeSearchHero({ children }: { children?: ReactNode }) {
  const { translate } = useSiteLanguage();
  return <section className="home-hero">
    <div className="shell home-hero__content">
      <h1>{translate("כל מה שעושים בחופש, במקום אחד")}</h1>
      <p>{translate("נופש, ספא, אירועים ופעילויות. מחפשים ומזמינים ישר כאן.")}</p>
      <SearchBox homePreview showWorlds />
      {children}
    </div>
  </section>;
}
