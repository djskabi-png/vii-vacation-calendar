"use client";

import { useCallback, useEffect, useState } from "react";
import { ModernSelect } from "./modern-select";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";

export type ResultsViewMode = "grid" | "list";

const copy: Record<SiteLanguage, { label: string; grid: string; list: string }> = {
  he: { label: "בחירת תצוגת תוצאות", grid: "כרטיסים", list: "רשימה" },
  en: { label: "Choose results view", grid: "Grid", list: "List" },
  ru: { label: "Выбор вида результатов", grid: "Плитка", list: "Список" },
  fr: { label: "Choisir l’affichage des résultats", grid: "Grille", list: "Liste" },
};

export function useResultsViewMode(world: string) {
  void world;
  const [viewMode, setViewModeState] = useState<ResultsViewMode>("grid");

  useEffect(() => {
    const syncViewMode = () => {
      const requested = new URL(window.location.href).searchParams.get("view");
      setViewModeState(requested === "list" ? "list" : "grid");
    };
    syncViewMode();
    window.addEventListener("popstate", syncViewMode);
    return () => window.removeEventListener("popstate", syncViewMode);
  }, []);

  const setViewMode = useCallback((next: ResultsViewMode) => {
    setViewModeState(next);
    const url = new URL(window.location.href);
    if (next === "list") url.searchParams.set("view", "list");
    else url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return { viewMode, setViewMode };
}

export function ResultsViewToggle({ value, onChange }: { value: ResultsViewMode; onChange: (next: ResultsViewMode) => void }) {
  const { language } = useSiteLanguage();
  const labels = copy[language];
  return <ModernSelect compact className="results-view-toggle compact-result-select" label={labels.label}
    value={value} onChange={next => onChange(next === "list" ? "list" : "grid")}
    options={[{ value: "grid", label: labels.grid }, { value: "list", label: labels.list }]} />;
}
