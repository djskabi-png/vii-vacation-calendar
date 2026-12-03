"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminCanEdit } from "../admin-access-context";
import type { readHomeSliderSync } from "../../lib/home-slider-sync";
import styles from "./quality.module.css";

type Dashboard = Awaited<ReturnType<typeof readHomeSliderSync>>;
type SyncRow = Dashboard["rows"][number];
const formatTime = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "short", timeStyle: "short" });
const formatDate = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
const endpoint = "/api/admin/home-slider-sync";

function range(row: SyncRow) {
  const from = formatDate.format(new Date(row.from));
  return row.from === row.till ? from : `${from} עד ${formatDate.format(new Date(row.till))}`;
}

function status(row: SyncRow) {
  switch (row.state) {
    case "disabled": return "העולם כבוי";
    case "failed": return "משיכת הזמינות נכשלה";
    case "missing": return "אין נתוני זמינות מאומתים";
    case "empty": return "המשיכה תקינה. אין הצעות לטווח הזה";
    case "filtered": return "התקבלו נתונים. אין כרטיסים כשירים להצגה";
    default: return `${row.count} ${row.id.startsWith("spa:") ? "מקומות שנקלטו" : "הצעות שנקלטו"}`;
  }
}

function DisplayTime({ value, fallback }: { value: number | null; fallback: string }) {
  return value ? <time dateTime={new Date(value).toISOString()}><bdi>{formatTime.format(value)}</bdi></time> : <>{fallback}</>;
}

export default function HomeSliderSync() {
  const canEdit = useAdminCanEdit();
  const [data, setData] = useState<Dashboard | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fetchRows = useCallback(async (signal?: AbortSignal) => {
    try {
      const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500);
      const response = await fetch(endpoint, { cache: "no-store", signal: requestSignal });
      if (!response.ok) throw new Error("unavailable");
      setData(await response.json());
      setError("");
    } catch {
      if (!signal?.aborted) setError("לא הצלחנו לטעון את מצב המשיכות. אפשר לרענן ולנסות שוב.");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void fetchRows(controller.signal);
    return () => controller.abort();
  }, [fetchRows]);
  const pending = data?.rows.some(row => row.pending);
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void fetchRows(controller.signal), 6500);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [fetchRows, data, pending]);

  async function change(row: SyncRow, action: "refresh" | "interval", interval?: number | null) {
    if (!canEdit || busy) return;
    setBusy(row.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(9000),
        body: JSON.stringify({ id: row.id, action, interval }),
      });
      if (!response.ok) throw new Error("unavailable");
      setNotice(action === "refresh" ? `המשיכה של ״${row.label}״ התקבלה. התוצאה תופיע כאן.` : `התדירות של ״${row.label}״ נשמרה.`);
      await fetchRows();
    } catch {
      setError("לא התקבל אישור לפעולה. רעננו את המצב לפני ניסיון נוסף.");
    } finally { setBusy(null); }
  }

  return <section id="quality-home-slider-sync" className={`${styles.section} ${styles.qualityAnchor} ${styles.homeSliderSync}`} aria-labelledby="home-slider-sync-title">
    <header>
      <h2 id="home-slider-sync-title">משיכות זמינות לדף הבית</h2>
      <button type="button" onClick={() => void fetchRows()} disabled={Boolean(busy)}>רענון מצב</button>
    </header>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {notice ? <p role="status">{notice}</p> : null}
    {!data && !error ? <p role="status">טוענים את מצב המשיכות</p> : null}
    {data ? <p>ריצה מתוזמנת אחרונה <DisplayTime value={data.latestScheduledAt} fallback="טרם נקלטה" />
      {" · "}סיום ריצה אחרון <DisplayTime value={data.latestCompletedAt} fallback="טרם נקלט" /></p> : null}
    {data?.calendarMissing ? <p role="alert" className={styles.placeGapNotice}>חגים · לוח הספק חסר מתאריך <bdi>{formatDate.format(new Date(data.calendarFrom))}</bdi></p> : null}
    {[...new Set(data?.rows.map(row => row.group))].map(group =>
      <div key={group}>
        <h3>{group}</h3>
        <ul className={styles.homeSliderSyncRows}>
          {data?.rows.filter(row => row.group === group).map(row => <li key={row.id} data-sync-state={row.state}>
            <div><strong dir="auto">{row.label}</strong><div>{range(row)}</div></div>
            <div className={styles.homeSliderSyncStatus}>
              <strong>{status(row)}</strong>
              {row.visible !== null && row.state !== "disabled" ? <div>{row.visible ? "יש כרטיסים להצגה" : "הלשונית מוסתרת"}</div> : null}
              {row.failedAt ? <div>מועד הכשל <DisplayTime value={row.failedAt} fallback="טרם ידוע" /></div> : null}
              {row.pending ? <div>משיכה ידנית ממתינה</div> : null}
            </div>
            <div className={styles.homeSliderSyncTimes}>
              <div>משיכה תקינה אחרונה <DisplayTime value={row.checkedAt} fallback="טרם בוצעה" /></div>
              <div>משיכה הבאה <DisplayTime value={row.nextAt} fallback="מושבתת" /></div>
            </div>
            <div className={styles.homeSliderSyncActions}>
              <label>תדירות
                <select aria-label={`תדירות ${row.group} ${row.label}`} value={row.interval === row.defaultInterval ? "" : row.interval}
                  disabled={!canEdit || Boolean(busy)} onChange={event => void change(row, "interval", event.target.value ? Number(event.target.value) : null)}>
                  <option value="">ברירת מחדל · {row.defaultInterval} דקות</option>
                  {row.options.filter(option => option !== row.defaultInterval).map(option => <option key={option} value={option}>{option} דקות</option>)}
                </select>
              </label>
              {row.effectiveInterval !== row.interval ? <small>מקור משותף · {row.effectiveInterval} דקות</small> : null}
              {canEdit ? <button type="button" aria-label={`משיכה ידנית ${row.group} ${row.label}`}
                onClick={() => void change(row, "refresh")} disabled={!row.enabled || row.pending || Boolean(busy)}>משכו עכשיו</button> : null}
            </div>
          </li>)}
        </ul>
      </div>
    )}
  </section>;
}
