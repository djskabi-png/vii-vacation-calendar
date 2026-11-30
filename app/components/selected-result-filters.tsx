"use client";

import { useId, useState, type ReactNode } from "react";
import { CurrencyText } from "./currency-text";
import { useSiteLanguage } from "../i18n/locale-provider";

export type SelectedResultFilter = { id: string; label: string; remove: () => void };

export function SelectedResultFilters({ filters, onClear }: {
  filters: readonly (SelectedResultFilter | null)[];
  onClear: () => void;
}) {
  const { language, translate } = useSiteLanguage();
  const id = useId();
  const selected = filters.filter((filter): filter is SelectedResultFilter => Boolean(filter));
  if (!selected.length) return null;
  const copy = {
    he: ["מסננים שנבחרו", "הסרת הסינון", "ניקוי הכל"],
    en: ["Selected filters", "Remove filter", "Clear all"],
    ru: ["Выбранные фильтры", "Удалить фильтр", "Сбросить всё"],
    fr: ["Filtres sélectionnés", "Retirer le filtre", "Tout effacer"],
  }[language];
  return <section className="selected-result-filters" aria-labelledby={id}>
    <div className="selected-result-filters__heading"><h3 id={id}>{copy[0]}</h3><button type="button" onClick={onClear}>{copy[2]}</button></div>
    <div className="selected-result-filters__chips">{selected.map(filter =>
      <button key={filter.id} type="button" onClick={filter.remove} aria-label={`${copy[1]} ${translate(filter.label)}`}>
        <CurrencyText text={translate(filter.label)} /><span aria-hidden="true">×</span>
      </button>,
    )}</div>
  </section>;
}

export function ResultsFilterDisclosure({ count, children }: { count: number; children: ReactNode }) {
  const { translate } = useSiteLanguage();
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="results-filter-disclosure">
    <button className="results-filter-trigger" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      {translate("מסננים")}{count ? <b>{count}</b> : null}<span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
    </button>
    <div id={id} hidden={!open}>{children}</div>
  </div>;
}
