import { useEffect, useState } from "react";
import type { CalendarObservation } from "../../lib/stay-calendar-operations.ts";
import styles from "./quality.module.css";

export default function CalendarSupplierIssues() {
  const [rows, setRows] = useState<CalendarObservation[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/admin/quality?calendarIssues=1", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]), cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw Error("calendar_observations_unavailable");
        const data: CalendarObservation[] = await response.json();
        if (!controller.signal.aborted) setRows(data);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);

  return <section id="calendar-supplier-issues" className={`${styles.section} ${styles.unitGaps}`} aria-labelledby="calendar-supplier-title">
    <h2 id="calendar-supplier-title">לוחות זמינות אצל הספק</h2>
    <p>מוצגות עד 30 תשובות אחרונות שדורשות תשומת לב. ההבחנה מבוססת על תשובת הספק בבדיקה שנרשמה.</p>
    {error ? <p role="alert">לא ניתן לטעון את התשובות כרגע. <button type="button" onClick={() => { setError(false); setAttempt(value => value + 1); }}>ניסיון חוזר</button></p> : null}
    {!rows && !error ? <p role="status">טוענים תשובות מהבדיקות האחרונות…</p> : null}
    {rows?.length ? <ul className={styles.unitGapList}>{rows.map(row => <li key={row.supplierId}>
      <h3>{row.name || `מקום ${row.supplierId}`}</h3>
      <p>מקום <bdi>{row.supplierId}</bdi> · נבדק ב־{new Date(row.observedAt).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}</p>
      {row.state === "phone_only" ? <p><strong>הספק לא מספק לוח אונליין.</strong> הגולשים מופנים לבירור מול המקום. אם אמור להיות לוח באתר, לבקש מביזאונליין להפעיל אותו למזהה הזה.</p>
        : <p><strong>הזמינות לא אומתה.</strong> לבדוק את תגובת הלוח מול ביזאונליין. עד שתתקבל תשובה תקינה, אי אפשר להסיק אם התאריכים פנויים.</p>}
      <a href={`/business?id=vacation-${row.supplierId}`}>פתיחת דף המקום</a>
      <details><summary>קוד התשובה לצוות הטכני</summary><bdi dir="ltr">{row.diagnostic}</bdi></details>
    </li>)}</ul> : rows ? <p role="status">טרם נרשמו תשובות ספק לטיפול.</p> : null}
  </section>;
}
