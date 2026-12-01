"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ModernSelect } from "./modern-select";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";

export type ResultsViewMode = "grid" | "list";
const cardsOnlyViewport = "(max-width: 820px), (max-width: 950px) and (pointer: coarse)";

const copy: Record<SiteLanguage, { label: string; grid: string; list: string }> = {
  he: { label: "בחירת תצוגת תוצאות", grid: "כרטיסים", list: "רשימה" },
  en: { label: "Choose results view", grid: "Grid", list: "List" },
  ru: { label: "Выбор вида результатов", grid: "Плитка", list: "Список" },
  fr: { label: "Choisir l’affichage des résultats", grid: "Grille", list: "Liste" },
};

export function useResultsViewMode(world: string) {
  void world;
  const [viewMode, setViewModeState] = useState<ResultsViewMode>("grid");
  const [cardsOnly, setCardsOnly] = useState(false);

  useEffect(() => {
    const viewport = window.matchMedia(cardsOnlyViewport);
    const syncViewport = () => setCardsOnly(viewport.matches);
    const syncViewMode = () => {
      const requested = new URL(window.location.href).searchParams.get("view");
      setViewModeState(requested === "list" ? "list" : "grid");
    };
    syncViewport();
    syncViewMode();
    viewport.addEventListener("change", syncViewport);
    window.addEventListener("popstate", syncViewMode);
    return () => {
      viewport.removeEventListener("change", syncViewport);
      window.removeEventListener("popstate", syncViewMode);
    };
  }, []);

  const setViewMode = useCallback((next: ResultsViewMode) => {
    setViewModeState(next);
    const url = new URL(window.location.href);
    if (next === "list") url.searchParams.set("view", "list");
    else url.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  return { viewMode: cardsOnly ? "grid" as const : viewMode, setViewMode };
}

export function ResultsViewToggle({ value, onChange }: { value: ResultsViewMode; onChange: (next: ResultsViewMode) => void }) {
  const { language } = useSiteLanguage();
  const labels = copy[language];
  return <ModernSelect compact className="results-view-toggle compact-result-select" label={labels.label}
    value={value} onChange={next => onChange(next === "list" ? "list" : "grid")}
    options={[{ value: "grid", label: labels.grid }, { value: "list", label: labels.list }]} />;
}

/** Compose a fast follow-up sort on the requested filters while navigation is in flight. */
export function useResultsFilterNavigation(push: (href: string) => void) {
  const navigation = useRef<{ from: string; destination: string; expiresAt: number } | null>(null);

  function identity(href: string) {
    const url = new URL(href, window.location.origin);
    url.searchParams.delete("view");
    url.searchParams.sort();
    return url.pathname + url.search;
  }

  function navigate(href: string) {
    const from = identity(window.location.href);
    navigation.current = from === identity(href) ? null : { from, destination: href, expiresAt: Date.now() + 8_000 };
    push(href);
  }

  function sortPendingResults(sort: string | null) {
    const pending = navigation.current;
    if (!pending || pending.expiresAt < Date.now()) return false;
    const current = identity(window.location.href);
    if (current !== pending.from && current !== identity(pending.destination)) return false;
    const target = new URL(pending.destination, window.location.origin);
    const view = new URLSearchParams(window.location.search).get("view");
    if (view === "list") target.searchParams.set("view", view);
    else target.searchParams.delete("view");
    if (sort) target.searchParams.set("sort", sort);
    else target.searchParams.delete("sort");
    navigate(target.pathname + target.search + target.hash);
    return true;
  }

  return { navigate, sortPendingResults };
}
