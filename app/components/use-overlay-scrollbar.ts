"use client";

import { useEffect, type RefObject } from "react";

export function useOverlayScrollbar<T extends HTMLElement>(
  ref: RefObject<T | null>,
  enabled: boolean,
  axis: "vertical" | "horizontal" | "both" = "vertical",
) {
  useEffect(() => {
    if (!enabled || !ref.current) return;
    const viewport = ref.current;
    const forcedColors = window.matchMedia("(forced-colors: active)");
    let generation = 0;
    let destroy: (() => void) | undefined;

    const sync = async () => {
      const current = ++generation;
      destroy?.();
      destroy = undefined;
      if (forcedColors.matches) return;
      try {
        const [{ OverlayScrollbars }] = await Promise.all([
          import("overlayscrollbars"),
          import("overlayscrollbars/overlayscrollbars.css"),
        ]);
        if (current !== generation) return;
        const scrollbar = OverlayScrollbars(
          { target: viewport, elements: { viewport }, cancel: { nativeScrollbarsOverlaid: true } },
          {
            overflow: { x: axis === "vertical" ? "hidden" : "scroll", y: axis === "horizontal" ? "hidden" : "scroll" },
            scrollbars: { theme: "os-theme-vii", autoHide: "scroll", autoHideDelay: 700, autoHideSuspend: false, dragScroll: true },
          },
        );
        destroy = () => scrollbar.destroy();
      } catch {
        // The original viewport is still available for native scrolling.
      }
    };

    void sync();
    forcedColors.addEventListener("change", sync);
    return () => {
      generation += 1;
      forcedColors.removeEventListener("change", sync);
      destroy?.();
    };
  }, [axis, enabled, ref]);
}
