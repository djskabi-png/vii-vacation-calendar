"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { DiscoveryItem } from "../data/world-data";
import { usePublishedCatalog } from "../lib/use-published-catalog";

const Context = createContext<{ items: DiscoveryItem[]; loading: boolean } | null>(null);
const card = (value: unknown) => value as DiscoveryItem;

export function SpaCatalogProvider({ children, keepVisibleSnapshot = false }: { children: ReactNode; keepVisibleSnapshot?: boolean }) {
  const { items, loading } = usePublishedCatalog("spa", card, "cards", keepVisibleSnapshot);
  return <Context.Provider value={{ items, loading: loading && items.length === 0 }}>{children}</Context.Provider>;
}
export function useSpaCatalogItems() { return useContext(Context)?.items ?? null; }
export function useSpaCatalogLoading() { return useContext(Context)?.loading ?? false; }
export function SpaCatalogCount({ fallback }: { fallback: number }) {
  const catalog = useContext(Context);
  return <>{catalog?.loading ? null : catalog?.items.length ?? fallback}</>;
}

// The national SPA listing can update a date in place. Its browse-only
// sections follow the same URL as its results, including on browser back.
export function SpaNationalBrowseContent({ children, hideOnSearch = false }: { children: ReactNode; hideOnSearch?: boolean }) {
  const params = useSearchParams();
  const hidden = hideOnSearch
    ? [...params].some(([key, value]) => key !== "location" && Boolean(value))
    : params.has("date");
  return hidden ? null : children;
}

export function SpaNationalResultsSection({ children }: { children: ReactNode }) {
  const dated = useSearchParams().has("date");
  return <section id="world-results" className={dated ? "section shell spa-results--after-search" : "section shell"}
    data-vii-spa-calendar-results tabIndex={-1}>{children}</section>;
}
