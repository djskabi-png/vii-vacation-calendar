"use client";
import { cloneElement, createContext, useContext, type ReactElement, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { DiscoveryItem } from "../data/world-data";
import { usePublishedCatalog } from "../lib/use-published-catalog";

const Context = createContext<{ items: DiscoveryItem[]; loading: boolean } | null>(null);
const card = (value: unknown) => value as DiscoveryItem;

type SpaNationalSlotProps = {
  nationalSlot: "popular" | "rail" | "results";
  children: ReactElement<{ hidden?: boolean; className?: string }>;
};

export function SpaCatalogProvider(props: { children: ReactNode; keepVisibleSnapshot?: boolean; nationalSlot?: never } | SpaNationalSlotProps) {
  return props.nationalSlot ? <SpaNationalSlot {...props} /> : <SpaCatalogFeed {...props} />;
}

function SpaCatalogFeed({ children, keepVisibleSnapshot = false }: { children: ReactNode; keepVisibleSnapshot?: boolean }) {
  const { items, loading } = usePublishedCatalog("spa", card, "cards", keepVisibleSnapshot);
  return <Context.Provider value={{ items, loading: loading && items.length === 0 }}>{children}</Context.Provider>;
}
export function useSpaCatalogItems() { return useContext(Context)?.items ?? null; }
export function useSpaCatalogLoading() { return useContext(Context)?.loading ?? false; }
export function SpaCatalogCount({ fallback }: { fallback: number }) {
  const catalog = useContext(Context);
  return <>{catalog?.loading ? null : catalog?.items.length ?? fallback}</>;
}

// Keep one existing Flight export so an open tab on the preceding release
// can render the original server-provided shell during a deployment.
function SpaNationalSlot({ nationalSlot, children }: SpaNationalSlotProps) {
  const params = useSearchParams();
  const dated = params.has("date");
  if (nationalSlot === "results") {
    return cloneElement(children, { className: dated ? "section shell spa-results--after-search" : "section shell" });
  }
  const hidden = nationalSlot === "popular"
    ? [...params].some(([key, value]) => key !== "location" && Boolean(value))
    : dated;
  return hidden ? null : cloneElement(children, { hidden: false });
}
