"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useOverlayScrollbar } from "./use-overlay-scrollbar";

const monthsPerBatch = 4;

export function SearchCalendarMonths({ label, initialMonth, lastMonth = Infinity, renderMonth }: {
  label: string;
  initialMonth: number;
  lastMonth?: number;
  renderMonth: (index: number) => ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const initialMonthRef = useRef<HTMLDivElement>(null);
  const beforePrepend = useRef<{ height: number; top: number } | null>(null);
  const [first, setFirst] = useState(Math.max(0, initialMonth - 1));
  const [last, setLast] = useState(Math.min(lastMonth, initialMonth + monthsPerBatch - 1));

  useOverlayScrollbar(viewport, true);
  useLayoutEffect(() => {
    const rail = viewport.current;
    const month = initialMonthRef.current;
    if (rail && month) rail.scrollTop = month.getBoundingClientRect().top - rail.getBoundingClientRect().top;
  }, [initialMonth]);

  useLayoutEffect(() => {
    const rail = viewport.current;
    const previous = beforePrepend.current;
    if (!rail || !previous) return;
    rail.scrollTop = previous.top + rail.scrollHeight - previous.height;
    beforePrepend.current = null;
  }, [first]);

  return <div ref={viewport} className="search-calendar-months" role="region" aria-label={label} tabIndex={0} onScroll={event => {
    const rail = event.currentTarget;
    if (rail.scrollTop < 64 && first > 0 && !beforePrepend.current) {
      beforePrepend.current = { height: rail.scrollHeight, top: rail.scrollTop };
      setFirst(Math.max(0, first - monthsPerBatch));
    }
    if (rail.scrollHeight - rail.clientHeight - rail.scrollTop < 96 && last < lastMonth) {
      setLast(Math.min(lastMonth, last + monthsPerBatch));
    }
  }}>
    {Array.from({ length: last - first + 1 }, (_, offset) => {
      const index = first + offset;
      return <div key={index} ref={index === initialMonth ? initialMonthRef : undefined}>{renderMonth(index)}</div>;
    })}
  </div>;
}
