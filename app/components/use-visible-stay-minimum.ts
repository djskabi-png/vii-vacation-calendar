"use client";

import { useEffect, useState, type RefObject } from "react";
import { discoveryJson } from "../lib/discovery-client-cache.ts";

const queue = new Set<() => Promise<void>>();
let active = 0;

function drain() {
  for (const next of queue) {
    if (active >= 2) return;
    queue.delete(next);
    active += 1;
    void next().finally(() => { active -= 1; drain(); });
  }
}

export function useVisibleStayMinimum(card: RefObject<HTMLElement | null>, siteId: string | undefined, from?: string, till?: string) {
  const key = siteId && from && till ? `${siteId}:${from}:${till}` : "";
  const [value, setValue] = useState<{ key: string; minimum: number } | null>(null);

  useEffect(() => {
    const node = card.current;
    if (!node || !siteId || !from || !till) return;
    const controller = new AbortController();
    const load = async () => {
      const params = new URLSearchParams({ siteID: siteId, from, till, mode: "minimum" });
      try {
        const data = await discoveryJson<{ minimumNights: number | null }>(`/api/vii/stay-calendar?${params}`, "stay-minimum", {
          signal: controller.signal, retries: 0, timeoutMs: 6500, staleWhileRevalidate: false, freshMs: 120_000, staleMs: 120_000,
        });
        if (!controller.signal.aborted && data.minimumNights && data.minimumNights > 1) setValue({ key, minimum: data.minimumNights });
      } catch { /* The existing exact quote remains intact when the calendar cannot verify a restriction. */ }
    };
    const enqueue = () => { queue.add(load); drain(); };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      enqueue();
    }, { rootMargin: "160px" });
    observer.observe(node);
    return () => { observer.disconnect(); queue.delete(load); controller.abort(); };
  }, [card, from, key, siteId, till]);

  return value?.key === key ? value.minimum : null;
}

