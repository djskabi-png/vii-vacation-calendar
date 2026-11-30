"use client";

import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { useSiteLanguage } from '../i18n/locale-provider';
import { parseCalendarDate as parse, calendarDateKey as iso, calendarDateValidity } from '../lib/modern-date-model';
import "./modern-date-input.css";

function monthDays(month: Date) { return new Date(month.getFullYear(), month.getMonth()+1, 0).getDate(); }
function displayDate(value: string) { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}.${match[2]}.${match[1]}` : value; }
function canonicalDate(value: string) { const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value); return match ? `${match[3]}-${match[2]}-${match[1]}` : null; }

export type ModernDateInputProps = InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; labelClassName?: string; openRequest?: number; pickerOnly?: boolean };
export function ModernDateInput({ value, defaultValue, onChange, name, min, max, required, disabled, id, className, label, labelClassName, openRequest = 0, pickerOnly = false, ...props }: ModernDateInputProps) {
  const { language } = useSiteLanguage();
  const locale = { he: 'he-IL', en: 'en-GB', ru: 'ru-RU', fr: 'fr-FR' }[language];
  const labels = { he: ['בחירת תאריך', 'החודש הקודם', 'החודש הבא', 'ניקוי', 'סגירה', 'בחרו תאריך תקין בטווח המותר'], en: ['Choose a date', 'Previous month', 'Next month', 'Clear', 'Close', 'Enter a valid date in the allowed range'], ru: ['Выбрать дату', 'Предыдущий месяц', 'Следующий месяц', 'Очистить', 'Закрыть', 'Укажите верную дату в допустимом диапазоне'], fr: ['Choisir une date', 'Mois précédent', 'Mois suivant', 'Effacer', 'Fermer', 'Choisissez une date dans la période autorisée'] }[language];
  const popupId = useId();
  const fieldId = id || `${popupId}-field`;
  const lower = typeof min === 'string' ? min : undefined;
  const upper = typeof max === 'string' ? max : undefined;
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue || "");
  const current = String(controlled ? value ?? "" : inner);
  const [display, setDisplay] = useState(displayDate(current));
  const [open, setOpen] = useState(false);
  const selected = parse(current) || parse(lower || "") || new Date();
  const [month, setMonth] = useState(new Date(selected.getFullYear(), selected.getMonth(), 1));
  const days = useMemo(() => { const first = new Date(month.getFullYear(), month.getMonth(), 1).getDay(); return [...Array(first).fill(null), ...Array.from({ length: monthDays(month) }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))]; }, [month]);
  const fieldRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLButtonElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const suppressFocusOpen = useRef(false);
  const close = () => {
    setOpen(false);
    const field = pickerOnly ? pickerRef.current : fieldRef.current;
    if (field && field !== document.activeElement) {
      if (!pickerOnly) suppressFocusOpen.current = true;
      field.focus({ preventScroll: true });
    }
  };
  useEffect(() => { setDisplay(displayDate(current)); }, [current]);
  useEffect(() => { const canonical = display === "" ? "" : canonicalDate(display); fieldRef.current?.setCustomValidity(canonical !== null && (canonical === "" || calendarDateValidity(canonical, lower, upper) === 'valid') ? '' : labels[5]); }, [display, lower, upper, language]);
  useEffect(() => { const form = hiddenRef.current?.form; const reset = () => { const next = String(defaultValue || ''); if (!controlled) setInner(next); setDisplay(displayDate(next)); setOpen(false); }; form?.addEventListener('reset', reset); return () => form?.removeEventListener('reset', reset); }, [controlled, defaultValue]);
  useEffect(() => { if (!open) return; const outside = (event: PointerEvent) => { if (!containerRef.current?.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, [open]);
  const choose = (next: string, event: MouseEvent<HTMLButtonElement>) => {
    // Clearing is an intentional form action and must not be rejected by the
    // date-range validator. A cleared required field remains invalid until the
    // visitor picks a valid date, while optional fields become genuinely empty.
    if (next !== "" && calendarDateValidity(next, lower, upper) !== 'valid') return;
    if (!hiddenRef.current) return;
    hiddenRef.current.value = next;
    if (!controlled) setInner(next);
    setDisplay(displayDate(next));
    onChange?.({ ...event, type: 'change', target: hiddenRef.current, currentTarget: hiddenRef.current } as unknown as ChangeEvent<HTMLInputElement>);
    close();
  };
  const show = () => { if (disabled || props.readOnly) return; const date = parse(current) || parse(lower || '') || parse(upper || '') || new Date(); setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); setOpen(true); };
  useEffect(() => { if (openRequest > 0 && !disabled && !props.readOnly) { show(); (pickerOnly ? pickerRef.current : fieldRef.current)?.focus(); } }, [openRequest]);
  return <div ref={containerRef} className={`modern-date-input ${className || ""} ${labelClassName || ''}`} onBlur={event => {
    // WebKit can blur the input without focusing a day button on a tap.
    // Outside taps are handled by the pointer listener.
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)
      && !(pickerOnly && event.relatedTarget === event.currentTarget.closest("dialog"))) setOpen(false);
  }} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); } }}>
    {label ? <label id={pickerOnly ? `${fieldId}-label` : undefined} htmlFor={fieldId}>{label}</label> : null}
    <input ref={hiddenRef} type="hidden" name={name} value={current} disabled={disabled} readOnly />
    <div className="modern-date-input__control">{pickerOnly ? <button ref={pickerRef} type="button" id={fieldId} className="modern-date-input__field modern-date-input__picker" aria-labelledby={label ? `${fieldId}-label ${fieldId}-value` : undefined} aria-haspopup="dialog" aria-controls={open ? popupId : undefined} aria-expanded={open} disabled={disabled || props.readOnly} onClick={() => open ? close() : show()}>
      <bdi id={`${fieldId}-value`}>{display || labels[0]}</bdi>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v4m10-4v4M4 10h16M5 5h14v15H4V5Z" /></svg>
    </button> : <><input {...props} ref={fieldRef} type="text" id={fieldId} className={`modern-date-input__field ${className || ""}`} value={display} placeholder={props.placeholder || "dd.mm.yyyy"} dir="ltr" inputMode={props.inputMode ?? "numeric"} pattern="[0-9]{2}\.[0-9]{2}\.[0-9]{4}" required={required} disabled={disabled} aria-controls={popupId} aria-expanded={open} onClick={event => { props.onClick?.(event); if (!open) show(); }} onChange={event => { const nextDisplay = event.target.value; setDisplay(nextDisplay); const next = nextDisplay === "" ? "" : canonicalDate(nextDisplay); if (next !== null && (next === "" || calendarDateValidity(next, lower, upper) === 'valid')) { if (!controlled) setInner(next); if (hiddenRef.current) { hiddenRef.current.value = next; onChange?.({ ...event, target: hiddenRef.current, currentTarget: hiddenRef.current } as ChangeEvent<HTMLInputElement>); } } }} onFocus={event => { props.onFocus?.(event); if (suppressFocusOpen.current) suppressFocusOpen.current = false; else show(); }} />
    <button type="button" className="modern-date-input__toggle" aria-label={labels[0]} aria-haspopup="dialog" aria-expanded={open} disabled={disabled || props.readOnly} onClick={() => open ? close() : show()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v4m10-4v4M4 10h16M5 5h14v15H4V5Z" /></svg></button></>}</div>
    {open ? <div id={popupId} className="modern-date-input__popup" role="dialog" aria-label={labels[0]} dir={language === 'he' ? 'rtl' : 'ltr'} onMouseDown={event => {
      // WebKit moves focus to the parent dialog before delivering the click.
      // Keep pointer activation inside the calendar without changing Tab order.
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    }}>
      <div className="modern-date-input__nav"><button type="button" aria-label={labels[1]} disabled={!!lower && iso(month).slice(0, 7) <= lower.slice(0, 7)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth()-1, 1))}>{language === "he" ? "›" : "‹"}</button><strong>{month.toLocaleDateString(locale, { month: "long", year: "numeric" })}</strong><button type="button" aria-label={labels[2]} disabled={!!upper && iso(month).slice(0, 7) >= upper.slice(0, 7)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth()+1, 1))}>{language === "he" ? "‹" : "›"}</button></div>
      <div className="modern-date-input__weekdays" aria-hidden="true">{Array.from({length:7}, (_, i) => <span key={i}>{new Date(2026, 10, i + 1).toLocaleDateString(locale, {weekday:'narrow'})}</span>)}</div>
      <div className="modern-date-input__grid">{days.map((day, index) => day ? (() => { const key = iso(day); const blocked = calendarDateValidity(key, lower, upper) !== 'valid'; return <button type="button" key={key} disabled={blocked} aria-pressed={key === current} aria-label={day.toLocaleDateString(locale, {day:'numeric',month:'long',year:'numeric'})} onClick={event => choose(key, event)}>{day.getDate()}</button>; })() : <span key={`blank-${index}`} aria-hidden="true" />)}</div>
      <footer><button type="button" onClick={event => choose('', event)}>{labels[3]}</button><button type="button" onClick={close}>{labels[4]}</button></footer>
    </div> : null}
  </div>;
}
