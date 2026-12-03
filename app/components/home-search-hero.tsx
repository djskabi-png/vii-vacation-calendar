"use client";

import { createContext, useContext, type ReactNode, type RefCallback } from "react";
import { useSiteLanguage } from "../i18n/locale-provider";
import { SearchBox } from "./search-box";

export const HomeEntrySearchContext = createContext<RefCallback<HTMLDivElement> | null>(null);

export function HomeSearchHero({ headline, children }: { headline: string; children?: ReactNode }) {
  const { translate } = useSiteLanguage();
  const attachRetainedSearch = useContext(HomeEntrySearchContext);
  return <section className="home-hero">
    <div className="shell home-hero__content">
      <h1>{headline}</h1>
      <p>{translate("נופש, ספא, אירועים ופעילויות. מחפשים ומזמינים ישר כאן.")}</p>
      {attachRetainedSearch ? <div ref={attachRetainedSearch} data-vii-home-search-slot style={{ display: "contents" }} /> : <SearchBox homePreview showWorlds />}
      {children}
    </div>
  </section>;
}
