"use client";
import { createContext, useContext, type ReactNode } from "react";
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
