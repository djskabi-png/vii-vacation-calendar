"use client";

import { createContext, useContext, useMemo } from "react";
import type { SupplierCatalogWorld } from "./supplier-catalog-store.ts";
import { unpackVacationSeed } from "./vacation-seed-transport.ts";

type Seed = { world: SupplierCatalogWorld; entries: unknown[]; complete: boolean };
type SeedEntries = Omit<Seed, "complete"> & { vacationFilterDictionary?: never }
  | { world: "vacations"; entries: Parameters<typeof unpackVacationSeed>[0]; vacationFilterDictionary: readonly string[] };
const Context = createContext<Seed | null>(null);

export function PublishedCatalogSeed({ world, entries, vacationFilterDictionary, complete = true, children }: SeedEntries & { complete?: boolean; children: React.ReactNode }) {
  const seed = useMemo(() => ({
    world,
    entries: vacationFilterDictionary === undefined ? entries : unpackVacationSeed(entries, vacationFilterDictionary),
    complete,
  }), [world, entries, vacationFilterDictionary, complete]);
  return <Context.Provider value={seed}>{children}</Context.Provider>;
}

export function usePublishedCatalogSeed(world: SupplierCatalogWorld) {
  const seed = useContext(Context);
  return seed?.world === world ? seed : null;
}
