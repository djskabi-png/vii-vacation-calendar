import { ManagedHomeQuickSearches } from "./managed-home-quick-searches";
import { SearchWorldTabs, type PublicWorldId } from "./world-switcher";
import { TranslatedText } from "./translated-text";
import { SpecialSearchSummary } from "./special-search-summary";

type SpecialWorldSearchProps = {
  active: Extract<PublicWorldId, "trails" | "attractions" | "providers">;
  targetId: string;
  description: string;
  initialArea?: string;
  showPopular?: boolean;
  nearbyHref?: string;
  nameSearchLabel?: string;
};

export function SpecialWorldSearch({ active, targetId, description, initialArea, showPopular = true, nearbyHref, nameSearchLabel }: SpecialWorldSearchProps) {
  return <section className="special-search-rail"><div className="shell">
    <details className="special-search-disclosure">
      <SpecialSearchSummary description={description} initialArea={initialArea} />
      <div className="special-search-panel">
        <SearchWorldTabs active={active} />
        {nameSearchLabel && <form className="special-search-local special-search-local--form" action={`#${targetId}`}>
          <label className="provider-search"><TranslatedText text={nameSearchLabel} /><input name="q" type="search" /></label>
          <button className="button primary" type="submit"><TranslatedText text="חיפוש" /></button>
        </form>}
        <a className="special-search-local" href={`#${targetId}`}>
          <span><TranslatedText as="strong" text="שינוי המסננים בעמוד הזה" /><TranslatedText as="small" text={description} /></span>
          <b aria-hidden="true">↓</b>
        </a>
        {nearbyHref && <a className="special-search-local" href={nearbyHref}><TranslatedText text="קרוב אליי" /></a>}
      </div>
    </details>
    {showPopular && <div className="world-popular-searches"><ManagedHomeQuickSearches world={active} /></div>}
  </div></section>;
}
