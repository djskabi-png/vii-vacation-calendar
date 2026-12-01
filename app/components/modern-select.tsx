"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CurrencyText } from "./currency-text";
import { useOverlayScrollbar } from "./use-overlay-scrollbar";

export type ModernSelectOption = {
  value: string;
  label: string;
};

type ModernSelectProps = {
  label: string;
  value?: string;
  defaultValue?: string;
  options: ModernSelectOption[];
  onChange?: (value: string) => void;
  name?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  /** Human-readable search identities can outlive a partial catalog response. */
  retainSelectedOption?: boolean;
  retainedSelectionLabel?: string;
};

export function ModernSelect({
  label,
  value,
  defaultValue,
  options,
  onChange,
  name,
  className = "",
  compact = false,
  disabled = false,
  retainSelectedOption = false,
  retainedSelectionLabel,
}: ModernSelectProps) {
  const generatedId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useOverlayScrollbar(menuRef, open);
  const [internalValue, setInternalValue] = useState(defaultValue ?? options[0]?.value ?? "");
  const selectedValue = value ?? internalValue;
  const visibleOptions = retainSelectedOption && selectedValue && !options.some((option) => option.value === selectedValue)
    ? [{ value: selectedValue, label: retainedSelectionLabel || selectedValue }, ...options]
    : options;
  const selected = visibleOptions.find((option) => option.value === selectedValue) ?? visibleOptions[0];

  useEffect(() => {
    function closeFromOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function closeFromKeyboard(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", closeFromOutside);
    document.addEventListener("keydown", closeFromKeyboard);
    return () => {
      document.removeEventListener("pointerdown", closeFromOutside);
      document.removeEventListener("keydown", closeFromKeyboard);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open || !menuRef.current || !rootRef.current) return;
    const menu = menuRef.current;
    const root = rootRef.current;
    const safeViewportInset = 12;

    function keepMenuInsideViewport() {
      menu.style.setProperty("--modern-select-menu-shift-x", "0px");
      const rect = menu.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      let shift = 0;
      if (rect.left < safeViewportInset) shift = safeViewportInset - rect.left;
      else if (rect.right > viewportWidth - safeViewportInset) shift = viewportWidth - safeViewportInset - rect.right;
      menu.style.setProperty("--modern-select-menu-shift-x", `${Math.round(shift)}px`);

      const anchor = root.getBoundingClientRect();
      const visual = window.visualViewport;
      const top = visual?.offsetTop ?? 0;
      const bottom = top + (visual?.height ?? document.documentElement.clientHeight);
      // Leave room for the dropdown's CSS gap from its trigger as well as the screen edge.
      const clearance = safeViewportInset + 10;
      const below = bottom - anchor.bottom - clearance;
      const above = anchor.top - top - clearance;
      const scrollViewport = menu.querySelector<HTMLElement>("[data-overlayscrollbars-viewport]") ?? menu;
      const opensUp = scrollViewport.scrollHeight + 2 > below && above > below;
      menu.toggleAttribute("data-opens-up", opensUp);
      menu.style.setProperty("--modern-select-menu-max-height", `${Math.max(0, Math.floor(opensUp ? above : below))}px`);
    }

    keepMenuInsideViewport();
    window.addEventListener("resize", keepMenuInsideViewport);
    window.visualViewport?.addEventListener("resize", keepMenuInsideViewport);
    return () => {
      window.removeEventListener("resize", keepMenuInsideViewport);
      window.visualViewport?.removeEventListener("resize", keepMenuInsideViewport);
    };
  }, [open, visibleOptions.length]);

  function choose(nextValue: string) {
    if (value === undefined) setInternalValue(nextValue);
    onChange?.(nextValue);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className={`modern-select ${compact ? "modern-select--compact" : ""} ${open ? "is-open" : ""} ${className}`.trim()}>
      <span className="modern-select__label" id={`${generatedId}-label`}>{label}</span>
      {name ? <input type="hidden" name={name} value={selectedValue} /> : null}
      <button
        type="button"
        className="modern-select__trigger"
        aria-labelledby={`${generatedId}-label ${generatedId}-value`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${generatedId}-options`}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <strong id={`${generatedId}-value`}><CurrencyText text={selected?.label ?? "בחרו"} /></strong>
        <span className="modern-select__chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div ref={menuRef} className="modern-select__menu" id={`${generatedId}-options`} role="listbox" aria-labelledby={`${generatedId}-label`}>
          {visibleOptions.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === selectedValue}
              className={option.value === selectedValue ? "is-selected" : ""}
              key={option.value}
              onClick={() => choose(option.value)}
            >
              <span><CurrencyText text={option.label} /></span>
              {option.value === selectedValue ? <span className="modern-select__check" aria-hidden="true">✓</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
