"use client";

import { useEffect, useRef, useState } from "react";

/** Avoid repeating the same first result on consecutive visits to an unchanged
 * rail in this tab. The pool and its order are supplied by the caller. */
export function useRailRefreshOrder<T>(scope: string | null, items: readonly T[], id: (item: T) => string | number) {
  const [previous, setPrevious] = useState<{ scope: string; first: string | null } | null>(null);
  const observed = useRef(new Map<string, string | null>());
  useEffect(() => {
    if (!scope) return;
    if (!observed.current.has(scope)) {
      let first = null;
      try {
        first = sessionStorage.getItem(`vii:rail:${scope}`);
      } catch { /* Storage can be disabled. The per-document random order still works. */ }
      observed.current.set(scope, first);
    }
    setPrevious({ scope, first: observed.current.get(scope) ?? null });
  }, [scope]);

  const first = items.length ? String(id(items[0])) : null;
  const ready = scope !== null && previous?.scope === scope;
  const nextIndex = ready && first === previous.first
    ? items.findIndex(item => String(id(item)) !== first) : -1;
  const nextFirst = nextIndex > 0 ? String(id(items[nextIndex])) : first;

  useEffect(() => {
    if (!ready || nextFirst === null) return;
    try { sessionStorage.setItem(`vii:rail:${scope}`, nextFirst); } catch { /* Optional storage. */ }
  }, [nextFirst, ready, scope]);

  return nextIndex > 0 ? [items[nextIndex], ...items.slice(0, nextIndex), ...items.slice(nextIndex + 1)] : items;
}
