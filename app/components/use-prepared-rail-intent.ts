"use client";

import { useLayoutEffect } from "react";

type Intent = { choice: string; path: string; at: number };
type WindowWithRailIntent = Window & { __viiPreparedRailIntent?: Record<string, Intent> };

export function usePreparedRailIntent(id: string, enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const rail = document.getElementById(id);
    if (!rail) return;
    rail.setAttribute("data-vii-prepared-ready", "");
    const pending = (window as WindowWithRailIntent).__viiPreparedRailIntent;
    const intent = pending?.[id];
    if (pending) delete pending[id];
    if (intent?.path === location.pathname && Date.now() - intent.at < 5_000) {
      const button = Array.from(rail.querySelectorAll<HTMLButtonElement>("button[data-vii-prepared-choice]"))
        .find(choice => choice.dataset.viiPreparedChoice === intent.choice);
      if (button && button.getAttribute("aria-selected") !== "true" && button.getAttribute("aria-pressed") !== "true") {
        queueMicrotask(() => { if (button.isConnected) button.click(); });
      }
    }
    return () => rail.removeAttribute("data-vii-prepared-ready");
  }, [id, enabled]);
}
