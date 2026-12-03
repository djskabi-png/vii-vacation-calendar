import type { Property } from "../data/site-data.ts";

type VacationSeedEntry = Omit<Property, "searchFilterIds"> & { searchFilterIndexes?: number[] };

// Keep the exact supplier filter inventory. Only its representation across the
// server/client boundary changes, and the public catalog API stays unchanged.
export function packVacationSeed(entries: readonly Property[]) {
  const vacationFilterDictionary: string[] = [];
  const indexes = new Map<string, number>();

  function indexFor(id: string) {
    const existing = indexes.get(id);
    if (existing !== undefined) return existing;
    const index = vacationFilterDictionary.length;
    vacationFilterDictionary.push(id);
    indexes.set(id, index);
    return index;
  }

  const packedEntries: VacationSeedEntry[] = entries.map(({ searchFilterIds, ...property }) =>
    searchFilterIds === undefined ? property : { ...property, searchFilterIndexes: searchFilterIds.map(indexFor) },
  );
  return { entries: packedEntries, vacationFilterDictionary };
}

export function unpackVacationSeed(entries: readonly VacationSeedEntry[], dictionary: readonly string[]): Property[] {
  return entries.map(({ searchFilterIndexes, ...property }) => searchFilterIndexes === undefined
    ? property
    : { ...property, searchFilterIds: searchFilterIndexes.map((index) => dictionary[index]) });
}
