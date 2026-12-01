"use client";

import { useMemo, useState } from "react";

type AcceptedRanking = { key: string; ids: string[] };

export function useStableResultOrder<K extends string, T extends Record<K, string>>(
  ranked: T[],
  key: string,
  idField: K,
  preserveOrder: boolean,
  ready = true,
): T[] {
  const [accepted, setAccepted] = useState<AcceptedRanking | null>(null);
  const ordered = useMemo(() => {
    if (!preserveOrder || accepted?.key !== key) return ranked;
    const remaining = new Map<string, T>(ranked.map(item => [item[idField], item]));
    const result: T[] = [];
    for (const id of accepted.ids) {
      const item = remaining.get(id);
      if (item === undefined) continue;
      result.push(item);
      remaining.delete(id);
    }
    // Keep the latest card data, drop ineligible cards, and add new matches at the end.
    return [...result, ...remaining.values()];
  }, [accepted, idField, key, preserveOrder, ranked]);

  if (preserveOrder && ready) {
    const ids = ordered.map(item => item[idField]);
    if (accepted?.key !== key || ids.length !== accepted.ids.length
      || ids.some((id, index) => id !== accepted.ids[index])) {
      setAccepted({ key, ids });
    }
  }
  return ordered;
}
