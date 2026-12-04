"use client";

import type { ReactNode } from "react";
import { useSiteLanguage } from "../i18n/locale-provider";
import { SearchBox } from "./search-box";

export function HomeSearchHero({ headline, children }: { headline: string; children?: ReactNode }) {
  const { translate } = useSiteLanguage();
  return <section className="home-hero">
    <div className="shell home-hero__content">
      <h1>{headline}</h1>
      <p>{translate("נופש, ספא, אירועים ופעילויות. מחפשים ומזמינים ישר כאן.")}</p>
      <SearchBox worldEntrySlot homePreview showWorlds />
      {children}
    </div>
  </section>;
}
