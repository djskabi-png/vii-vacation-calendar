"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { DiscoveryItem } from "../data/world-data";
import { usePublishedCatalog } from "../lib/use-published-catalog";

const Context = createContext<DiscoveryItem[] | null>(null);
const card = (value: unknown) => value as DiscoveryItem;

export function SpaCatalogProvider({ children, keepVisibleSnapshot = false }: { children: ReactNode; keepVisibleSnapshot?: boolean }) {
  const { items } = usePublishedCatalog("spa", card, "cards", keepVisibleSnapshot);
  return <Context.Provider value={items}>{children}</Context.Provider>;
}
export function useSpaCatalogItems() { return useContext(Context); }
export function SpaCatalogCount({ fallback }: { fallback: number }) {
  const items = useSpaCatalogItems();
  return <>{items === null ? fallback : items.length}</>;
}
