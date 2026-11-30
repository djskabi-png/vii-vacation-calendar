"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSiteLanguage } from "../i18n/locale-provider";

export type SliderRailState = { previous: boolean; next: boolean };

export function sliderRailBoundaryState({ rtl, railLeft, railRight, itemRects, fallbackProgress, fallbackMax }: {
  rtl: boolean; railLeft?: number; railRight?: number; itemRects?: Array<{ left: number; right: number }>;
  fallbackProgress: number; fallbackMax: number;
}): SliderRailState {
  if (typeof railLeft === "number" && typeof railRight === "number" && itemRects?.length) {
    const left = itemRects.some((rect) => rect.left < railLeft - 3);
    const right = itemRects.some((rect) => rect.right > railRight + 3);
    return rtl ? { previous: right, next: left } : { previous: left, next: right };
  }
  return rtl
    ? { previous: fallbackProgress > 2, next: fallbackProgress < fallbackMax - 2 }
    : { previous: fallbackProgress > 2, next: fallbackProgress < fallbackMax - 2 };
}

type SliderRailTarget = {
  railId?: string;
  railRef?: RefObject<HTMLElement | null>;
  controlsRef?: RefObject<HTMLElement | null>;
  itemSelector?: string;
  disabled?: boolean;
};

export function boundedSliderIndex(current: number, direction: -1 | 1, length: number) {
  return Math.max(0, Math.min(Math.max(0, length - 1), current + direction));
}

// Read actual card anchors instead of accumulating relative smooth-scroll
// deltas. This also handles fractional mobile widths, RTL rubber-banding and
// variable-width cards without asking the browser to scroll any ancestor.
function sliderRailGeometry(rail: HTMLElement, itemSelector: string) {
  const items = [...rail.querySelectorAll<HTMLElement>(itemSelector)];
  const rtl = getComputedStyle(rail).direction === "rtl";
  const first = items[0]?.getBoundingClientRect();
  const max = Math.max(0, rail.scrollWidth - rail.clientWidth);
  const progress = Math.max(0, Math.min(max, rail.scrollLeft * (rtl ? -1 : 1)));
  const anchors = first ? items.map(item => {
    const rect = item.getBoundingClientRect();
    return Math.max(0, Math.min(max, rtl ? first.right - rect.right : rect.left - first.left));
  }) : [];
  const computed = typeof getComputedStyle === "function" ? getComputedStyle(rail) : null;
  const paddingStart = Number.parseFloat(computed?.scrollPaddingInlineStart || "0");
  const paddingEnd = Number.parseFloat(computed?.scrollPaddingInlineEnd || "0");
  return { rtl, max, progress, anchors, snapEpsilon: Math.max(4, Number.isFinite(paddingStart) ? paddingStart + 2 : 0, Number.isFinite(paddingEnd) ? paddingEnd + 2 : 0) };
}

function scrollSliderRail(rail: HTMLElement, target: number, rtl: boolean) {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  rail.scrollTo({ left: target * (rtl ? -1 : 1), behavior: reducedMotion ? "instant" : "smooth" });
}

export function moveSliderRailByCard(rail: HTMLElement, direction: -1 | 1, itemSelector = ":scope > *") {
  const { rtl, max, progress, anchors, snapEpsilon } = sliderRailGeometry(rail, itemSelector);
  if (!anchors.length) return;
  // Snap padding and fractional pixels can leave the settled position a few
  // pixels short of an anchor. Treat it as the same card, not another advance.
  const target = direction === 1
    ? anchors.find(anchor => anchor > progress + snapEpsilon) ?? max
    : anchors.slice().reverse().find(anchor => anchor < progress - snapEpsilon) ?? 0;
  scrollSliderRail(rail, target, rtl);
}

export function scrollSliderRailToCard(rail: HTMLElement, index: number, itemSelector = ":scope > *") {
  const { rtl, anchors } = sliderRailGeometry(rail, itemSelector);
  if (!anchors.length) return;
  const targetIndex = Math.max(0, Math.min(anchors.length - 1, index));
  scrollSliderRail(rail, anchors[targetIndex], rtl);
}

export function useSliderRailBoundaries({ railId, railRef, controlsRef, itemSelector = ":scope > *", disabled = false }: SliderRailTarget) {
  // SSR and a still-hydrating rail cannot handle an arrow yet. Publish enabled
  // controls only after the first actual geometry measurement, including when
  // streamed cards arrive later, rather than accepting a click that does nothing.
  const [state, setState] = useState<SliderRailState>({ previous: false, next: false });
  const boundaryFrame = useRef<number | null>(null);
  const observing = useRef(false);
  const resolveRail = useCallback(() => {
    if (railRef?.current || !railId) return railRef?.current ?? null;
    const section = controlsRef?.current?.closest("section");
    // A streamed fallback can temporarily render the same IDs beside the
    // live section. Only read the rail belonging to these controls.
    return section ? section.querySelector<HTMLElement>(`#${CSS.escape(railId)}`) : document.getElementById(railId);
  }, [controlsRef, railId, railRef]);

  const measure = useCallback(() => {
    const rail = resolveRail();
    const item = rail?.querySelector<HTMLElement>(itemSelector);
    if (disabled || !rail || !item) {
      setState((current) => current.previous || current.next ? { previous: false, next: false } : current);
      return;
    }

    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const progress = Math.min(maxScroll, Math.abs(rail.scrollLeft));
    const style = typeof getComputedStyle === "function" ? getComputedStyle(rail) : { direction: "ltr" } as CSSStyleDeclaration;
    const rtl = style.direction === "rtl";
    const railRect = rail.getBoundingClientRect?.();
    const itemRects = railRect ? [...rail.querySelectorAll<HTMLElement>(itemSelector)].map((node) => node.getBoundingClientRect()) : undefined;
    const nextState = sliderRailBoundaryState({ rtl, railLeft: railRect?.left, railRight: railRect?.right, itemRects, fallbackProgress: progress, fallbackMax: maxScroll });

    setState((current) => current.previous === nextState.previous && current.next === nextState.next ? current : nextState);
  }, [disabled, itemSelector, resolveRail]);

  // Resize, mutation and scroll notifications can arrive together while cards
  // stream in. Read geometry once per frame, rather than flushing layout for
  // each notification. The item observers remain responsible for size changes.
  const update = useCallback(() => {
    if (!observing.current || boundaryFrame.current !== null) return;
    boundaryFrame.current = window.requestAnimationFrame(() => {
      boundaryFrame.current = null;
      if (observing.current) measure();
    });
  }, [measure]);

  useLayoutEffect(() => {
    let rail = resolveRail();
    const scope = controlsRef?.current?.closest("section") ?? rail?.parentElement;
    if (!rail && !scope) return;
    observing.current = true;

    // Normalize the initial rail before measuring its arrows. A replacement
    // node already owns its own position and may have received user input.
    if (rail && rail.scrollLeft !== 0) rail.scrollLeft = 0;
    update();
    const resizeObserver = new ResizeObserver(update);
    const observeItems = () => rail?.querySelectorAll<HTMLElement>(itemSelector).forEach((item) => resizeObserver.observe(item));
    const observeRail = () => {
      if (!rail) return;
      resizeObserver.observe(rail);
      observeItems();
      rail.addEventListener("scroll", update, { passive: true });
    };
    const mutationObserver = new MutationObserver((records) => {
      const currentRail = resolveRail();
      if (currentRail !== rail) {
        rail?.removeEventListener("scroll", update);
        resizeObserver.disconnect();
        rail = currentRail;
        observeRail();
      } else if (!records || records.some(record => record.target === rail)) {
        observeItems();
      }
      update();
    });
    observeRail();
    if (scope) mutationObserver.observe(scope, { childList: true, subtree: true });
    else if (rail) mutationObserver.observe(rail, { childList: true });
    window.addEventListener("resize", update);

    return () => {
      observing.current = false;
      if (boundaryFrame.current !== null) window.cancelAnimationFrame(boundaryFrame.current);
      boundaryFrame.current = null;
      rail?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [controlsRef, itemSelector, resolveRail, update]);

  const move = useCallback((direction: -1 | 1) => {
    const allowed = direction === -1 ? state.previous : state.next;
    const rail = resolveRail();
    if (!allowed || !rail) return;
    moveSliderRailByCard(rail, direction, itemSelector);
  }, [itemSelector, resolveRail, state.next, state.previous]);

  return { ...state, move, update, resolveRail };
}

export function SliderRailControls({
  railId,
  railRef,
  label,
  itemSelector = ":scope > *",
  disabled = false,
  className,
}: SliderRailTarget & { label: string; className: string }) {
  const { language } = useSiteLanguage();
  const controlsRef = useRef<HTMLDivElement>(null);
  const controlInteracted = useRef(false);
  const state = useSliderRailBoundaries({ railId, railRef, controlsRef, itemSelector, disabled });
  useLayoutEffect(() => {
    const { resolveRail } = state;
    if (!resolveRail() || disabled) return;
    let settleFrame = 0;
    let settleTimer = 0;
    let settleInterval = 0;
    controlInteracted.current = false;
    let userInteracted = false;
    let normalizedRail: HTMLElement | null = null;
    const normalize = () => {
      if (userInteracted || controlInteracted.current) return;
      const rail = resolveRail();
      if (!rail) return;
      // Polling still detects a streamed replacement or restored RTL offset,
      // but an unchanged rail must not repeatedly write scroll position and
      // force another full boundary/layout measurement every 100ms.
      if (rail === normalizedRail && rail.scrollLeft === 0) return;
      normalizedRail = rail;
      if (rail.scrollLeft !== 0) rail.scrollLeft = 0;
      state.update();
    };
    const preserveUserPosition = (event: Event) => {
      const rail = resolveRail();
      if (rail && event.target instanceof Node && rail.contains(event.target)) userInteracted = true;
    };
    const frame = window.requestAnimationFrame(() => {
      normalize();
      settleFrame = window.requestAnimationFrame(normalize);
      settleTimer = window.setTimeout(() => {
        window.clearInterval(settleInterval);
        normalize();
      }, 3_000);
      // React streaming can replace a server-rendered rail after the controls
      // have mounted. Keep normalizing only during the initial settle window,
      // and stop immediately if the visitor starts interacting with the rail.
      settleInterval = window.setInterval(normalize, 100);
    });
    document.addEventListener("pointerdown", preserveUserPosition, true);
    document.addEventListener("touchstart", preserveUserPosition, true);
    document.addEventListener("wheel", preserveUserPosition, true);
    document.addEventListener("keydown", preserveUserPosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(settleFrame);
      window.clearTimeout(settleTimer);
      window.clearInterval(settleInterval);
      document.removeEventListener("pointerdown", preserveUserPosition, true);
      document.removeEventListener("touchstart", preserveUserPosition, true);
      document.removeEventListener("wheel", preserveUserPosition, true);
      document.removeEventListener("keydown", preserveUserPosition, true);
    };
  }, [disabled, language, state.resolveRail, state.update]);
  const previous = { he: "הקודם", en: "Previous", ru: "Назад", fr: "Précédent" }[language];
  const next = { he: "הבא", en: "Next", ru: "Далее", fr: "Suivant" }[language];
  const PreviousIcon = language === "he" ? ChevronRight : ChevronLeft;
  const NextIcon = language === "he" ? ChevronLeft : ChevronRight;

  return <div
    ref={controlsRef}
    className={className}
    role="group"
    aria-label={label}
    aria-controls={disabled ? undefined : railId}
    data-slider-controls
    style={{ direction: language === "he" ? "rtl" : "ltr" }}
  >
    <button type="button" onClick={() => { controlInteracted.current = true; state.move(-1); }} aria-label={`${previous}, ${label}`} title={previous} disabled={disabled || !state.previous}><PreviousIcon aria-hidden="true" /></button>
    <button type="button" onClick={() => { controlInteracted.current = true; state.move(1); }} aria-label={`${next}, ${label}`} title={next} disabled={disabled || !state.next}><NextIcon aria-hidden="true" /></button>
  </div>;
}
