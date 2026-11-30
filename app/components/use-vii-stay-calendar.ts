"use client";
import { useCallback, useEffect, useState } from "react";
import { readStayCalendarResponse, type StayCalendar } from "../lib/vii-stay-calendar.ts";

export function useViiStayCalendar(siteID: number | null, open: boolean, from: string, guests = 2) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; calendar: StayCalendar | null; status: "ready" | "error" | "phone_only" } | null>(null);
  const date = new Date(`${from}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 365);
  const till = Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
  const key = `${siteID}|${from}|${till}|${guests}|${attempt}`;
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (!siteID || !open || !from || !till) return;
    const controller = new AbortController();
    let active = true;
    let receivedAvailability = false;
    const deadline = window.setTimeout(() => {
      if (!active || receivedAvailability) return;
      setResult({ key, calendar: null, status: "error" });
      controller.abort();
    }, 8_000);
    setResult(null);
    fetch(`/api/vii/stay-calendar?${new URLSearchParams({ siteID: String(siteID), from, till, guests: String(guests), mode: "progressive" })}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.headers.get("X-VII-Calendar-Availability") === "phone_only") {
          window.clearTimeout(deadline);
          if (active && !controller.signal.aborted) setResult({ key, calendar: null, status: "phone_only" });
          return;
        }
        return readStayCalendarResponse(response, siteID, from, till, (calendar) => {
        if (!active || controller.signal.aborted) return;
        receivedAvailability = true;
        window.clearTimeout(deadline);
        setResult({ key, calendar, status: "ready" });
        });
      })
      .catch(() => {
        window.clearTimeout(deadline);
        if (active && !receivedAvailability) setResult({ key, calendar: null, status: "error" });
      });
    return () => { active = false; window.clearTimeout(deadline); controller.abort(); };
  }, [siteID, open, from, till, guests, key]);
  return { calendar: result?.key === key ? result.calendar : null, status: !siteID || !open ? "idle" as const : result?.key === key ? result.status : "loading" as const, retry };
}
