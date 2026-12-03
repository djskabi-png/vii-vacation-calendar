"use client";

import { useEffect, useImperativeHandle, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { SearchWorldTabs } from "./world-switcher";
import { SearchCalendarMonths } from "./search-calendar-months";
import { useSiteLanguage } from "../i18n/locale-provider";
import { inlineSearchDateCopy } from "../i18n/inline-search-date-copy";
import { calendarMonthOffset, parseCalendarDate } from "../lib/modern-date-model";

type EventDateMode = "exact" | "around" | "period";

export type EventDateResult = {
  mode: EventDateMode;
  from: string | null;
  to: string | null;
  summary: string;
};

const WEEKDAYS = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
const FLEXIBILITY_OPTIONS = [
  { value: 1, label: "יום לכל כיוון" },
  { value: 3, label: "עד 3 ימים" },
  { value: 7, label: "עד שבוע" },
];

const PERIOD_OPTIONS = [
  { id: "two-weeks", label: "בשבועיים הקרובים", days: 14 },
  { id: "month", label: "בחודש הקרוב", days: 30 },
  { id: "two-months", label: "בחודשיים הקרובים", days: 60 },
] as const;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function keyOf(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

const monthFormatter = new Intl.DateTimeFormat("he-IL", { month: "long", year: "numeric" });
const dayFormatter = new Intl.DateTimeFormat("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });

function monthLabel(date: Date) {
  return monthFormatter.format(date);
}

function dateLabel(key: string) {
  return dayFormatter.format(dateFromKey(key));
}

function monthOnlyLabel(date: Date) {
  return new Intl.DateTimeFormat("he-IL", { month: "long", year: "numeric" }).format(date);
}

function daysInMonth(month: Date) {
  return new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
}

export function EventDatePicker({
  open,
  embedded = false,
  advanceOnSelection = false,
  scrollMonths = false,
  editorSelectionRef,
  initialRange,
  onClose,
  onCancel,
  onSkip,
  onConfirm,
}: {
  open: boolean;
  embedded?: boolean;
  advanceOnSelection?: boolean;
  scrollMonths?: boolean;
  editorSelectionRef?: RefObject<(() => boolean) | null>;
  initialRange?: Pick<EventDateResult, "from" | "to">;
  onClose: () => void;
  onCancel?: () => void;
  onSkip?: () => void;
  onConfirm: (result: EventDateResult) => void;
}) {
  const { language, translate } = useSiteLanguage();
  const compactCopy = inlineSearchDateCopy[language];
  const cancel = onCancel ?? onClose;
  const today = useMemo(() => startOfDay(new Date()), []);
  const firstMonth = useMemo(() => startOfMonth(today), [today]);
  const [mode, setMode] = useState<EventDateMode>("exact");
  const [selectedDate, setSelectedDate] = useState(() => {
    const from = initialRange?.from;
    return from && parseCalendarDate(from) ? from : null;
  });
  const [savedEnd, setSavedEnd] = useState(() => {
    const to = initialRange?.to;
    return selectedDate && to && to >= selectedDate && parseCalendarDate(to) ? to : null;
  });
  const [initialMonth] = useState(() => calendarMonthOffset(firstMonth, selectedDate));
  const [monthOffset, setMonthOffset] = useState(initialMonth);
  const [flexibility, setFlexibility] = useState(3);
  const [period, setPeriod] = useState<(typeof PERIOD_OPTIONS)[number]["id"]>("month");
  const [specificMonthOffset, setSpecificMonthOffset] = useState<number | null>(null);

  const displayedMonth = addMonths(firstMonth, monthOffset);
  const futureMonths = [0, 1, 2, 3].map((offset) => ({ offset, date: addMonths(firstMonth, offset) }));

  useEffect(() => {
    if (!open || embedded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeWithEscape(event: KeyboardEvent) {
      if (event.key === "Escape") cancel();
    }
    window.addEventListener("keydown", closeWithEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeWithEscape);
    };
  }, [cancel, embedded, open]);

  const ready = mode === "period" || Boolean(selectedDate);
  useImperativeHandle(editorSelectionRef, () => () => {
    if (ready) confirm();
    else onSkip?.();
    return true;
  });
  if (!open) return null;
  const selectedLabel = selectedDate
    ? savedEnd && savedEnd !== selectedDate ? `${dateLabel(selectedDate)} עד ${dateLabel(savedEnd)}` : dateLabel(selectedDate)
    : null;

  function switchMode(nextMode: EventDateMode) {
    if (nextMode !== mode) setSavedEnd(null);
    setMode(nextMode);
  }

  function confirm() {
    if (!ready) return;

    if (mode === "exact" && selectedDate && selectedLabel) {
      onConfirm({ mode, from: selectedDate, to: savedEnd ?? selectedDate, summary: selectedLabel });
    }

    if (mode === "around" && selectedDate) {
      const selected = dateFromKey(selectedDate);
      onConfirm({
        mode,
        from: keyOf(addDays(selected, -flexibility)),
        to: keyOf(addDays(selected, flexibility)),
        summary: `סביב ${dateLabel(selectedDate)}, גמישות של ${flexibility === 1 ? "יום" : `${flexibility} ימים`}`,
      });
    }

    if (mode === "period") {
      if (specificMonthOffset !== null) {
        const month = addMonths(firstMonth, specificMonthOffset);
        const from = month < today ? today : month;
        const to = new Date(month.getFullYear(), month.getMonth() + 1, 0);
        onConfirm({ mode, from: keyOf(from), to: keyOf(to), summary: `במהלך ${monthOnlyLabel(month)}` });
      } else {
        const selectedPeriod = PERIOD_OPTIONS.find((option) => option.id === period) ?? PERIOD_OPTIONS[1];
        onConfirm({
          mode,
          from: keyOf(today),
          to: keyOf(addDays(today, selectedPeriod.days)),
          summary: selectedPeriod.label,
        });
      }
    }

    onClose();
  }

  function renderMonth(month: Date, showTitle = false) {
    const offset = month.getDay();
    const cells = Array.from({ length: offset + daysInMonth(month) }, (_, index) =>
      index < offset ? null : new Date(month.getFullYear(), month.getMonth(), index - offset + 1));
    const title = monthLabel(month);
    return <section className="event-calendar" aria-label={title}>
      {showTitle && <h3>{title}</h3>}
      <div className="event-calendar__weekdays" aria-hidden="true">{WEEKDAYS.map((day) => <span key={day}>{day}</span>)}</div>
      <div className="event-calendar__days">
        {cells.map((date, index) => {
          if (!date) return <span className="event-calendar__empty" key={`empty-${index}`} />;
          const key = keyOf(date);
          const disabled = date < today;
          const selected = key === selectedDate || key === savedEnd;
          return <button type="button" key={key} disabled={disabled} aria-pressed={selected} aria-label={dateLabel(key)} className={selected ? "selected" : ""} onClick={() => {
            if (advanceOnSelection && mode === "exact") {
              onConfirm({ mode, from: key, to: key, summary: dateLabel(key) });
              return;
            }
            setSelectedDate(key);
            setSavedEnd(null);
          }}>{date.getDate()}</button>;
        })}
      </div>
      </section>;
  }

  const calendar = (
      <section className={embedded ? "event-date-dialog calendar-date-stage" : "event-date-dialog"} role={embedded ? "region" : "dialog"} aria-modal={embedded ? undefined : true} aria-labelledby="event-date-title">
        {embedded ? <h2 className="sr-only" id="event-date-title">{translate("מתי האירוע?")}</h2> : <header className="event-date-dialog__header">
          <div>
            <span>תכנון האירוע</span>
            <h2 id="event-date-title">מתי תרצו לקיים את האירוע?</h2>
            <p>אפשר לבחור יום מסוים, לחפש סביב תאריך מועדף או להגדיר תקופה.</p>
          </div>
          {!embedded && <button type="button" className="dialog-close" aria-label="סגירת בחירת תאריך לאירוע" onClick={cancel} autoFocus>×</button>}
        </header>}

        {!embedded && <div className="search-dialog-worlds"><SearchWorldTabs active="events" onNavigate={cancel} /></div>}

        <div className={embedded ? "calendar-date-stage__modes" : undefined}>
          <div className={embedded ? "calendar-date-stage__segments event-date-stages" : "event-date-modes"} role="tablist" aria-label={translate("אופן בחירת מועד לאירוע")}>
            <button type="button" role="tab" aria-selected={mode === "exact"} className={mode === "exact" ? "active" : ""} onClick={() => switchMode("exact")}>{embedded ? compactCopy.exact : translate("תאריך מדויק")}</button>
            <button type="button" role="tab" aria-selected={mode === "around"} className={mode === "around" ? "active" : ""} onClick={() => switchMode("around")}>{embedded ? compactCopy.flexible : translate("גמיש סביב תאריך")}</button>
            <button type="button" role="tab" aria-selected={mode === "period"} className={mode === "period" ? "active" : ""} onClick={() => switchMode("period")}>{translate(embedded ? "תקופה" : "במהלך תקופה")}</button>
          </div>
          {embedded && onSkip && <button type="button" className="calendar-date-stage__skip" onClick={onSkip}>{compactCopy.skip}</button>}
        </div>

        {mode !== "period" ? (
          <div className="event-date-dialog__body">
            {!embedded && <div className="event-date-selection">
              <span>{mode === "exact" ? "התאריך שבחרתם" : "התאריך המועדף"}</span>
              <strong>{selectedLabel ?? "עדיין לא נבחר תאריך"}</strong>
              {mode === "around" && <small>נבדוק מקומות פנויים גם בימים הסמוכים.</small>}
            </div>}

            {scrollMonths ? <SearchCalendarMonths label={translate("בחירת תאריכים")} initialMonth={initialMonth}
              renderMonth={index => renderMonth(addMonths(firstMonth, index), true)}
            /> : <>
              <div className="event-calendar-toolbar">
                <button type="button" aria-label="החודש הקודם" disabled={monthOffset === 0} onClick={() => setMonthOffset((value) => Math.max(0, value - 1))}>→</button>
                <strong>{monthLabel(displayedMonth)}</strong>
                <button type="button" aria-label="החודש הבא" onClick={() => setMonthOffset((value) => value + 1)}>←</button>
              </div>

              {renderMonth(displayedMonth)}
            </>}

            {mode === "around" && <fieldset className="event-flexibility">
              <legend>{embedded ? compactCopy.flexibility : "עד כמה אתם גמישים בתאריך?"}</legend>
              <div>{FLEXIBILITY_OPTIONS.map((option) => <button type="button" key={option.value} className={flexibility === option.value ? "selected" : ""} aria-pressed={flexibility === option.value} onClick={() => setFlexibility(option.value)}>{option.label}</button>)}</div>
            </fieldset>}
          </div>
        ) : (
          <div className="event-period-picker">
            <section aria-label={embedded ? translate("אופן בחירת מועד לאירוע") : undefined}>
              {!embedded && <h3>מתי נוח לכם לחגוג?</h3>}
              {!embedded && <p>נחפש מקומות שיכולים להתאים בתוך חלון הזמן שבחרתם.</p>}
              <div className="event-period-options">{PERIOD_OPTIONS.map((option) => <button type="button" key={option.id} aria-pressed={specificMonthOffset === null && period === option.id} className={specificMonthOffset === null && period === option.id ? "selected" : ""} onClick={() => { setPeriod(option.id); setSpecificMonthOffset(null); }}>{option.label}</button>)}</div>
            </section>
            <section>
              <h3>{embedded ? compactCopy.specificMonth : "או בחודש מסוים"}</h3>
              <div className="event-month-options">{futureMonths.map(({ offset, date }) => <button type="button" key={offset} aria-pressed={specificMonthOffset === offset} className={specificMonthOffset === offset ? "selected" : ""} onClick={() => setSpecificMonthOffset(offset)}>{monthOnlyLabel(date)}</button>)}</div>
            </section>
          </div>
        )}

        {embedded ? ready && <footer className="calendar-date-stage__actions">
          <button type="button" className="calendar-date-stage__next" onClick={confirm}>{translate("המשך")}</button>
        </footer> : <footer className="event-date-dialog__footer">
          <div>
            <span>{mode === "exact" ? "תאריך אחד" : mode === "around" ? "חיפוש גמיש" : "חלון זמן"}</span>
            <strong>{mode === "period" ? (specificMonthOffset !== null ? `במהלך ${monthOnlyLabel(addMonths(firstMonth, specificMonthOffset))}` : (PERIOD_OPTIONS.find((option) => option.id === period)?.label ?? "בחודש הקרוב")) : selectedLabel ?? "בחרו תאריך כדי להמשיך"}</strong>
          </div>
          <div className="event-date-dialog__actions">{onSkip && <button type="button" className="mobile-date-skip" onClick={onSkip}>דלגו על התאריך</button>}<button type="button" className="event-date-confirm" disabled={!ready} onClick={confirm}>הבא</button></div>
        </footer>}
      </section>
  );

  return embedded ? calendar : createPortal(
    <div className="calendar-overlay event-date-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && cancel()}>{calendar}</div>,
    document.body,
  );
}
