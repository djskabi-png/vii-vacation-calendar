import { useEffect, useState } from "react";
import styles from "./quality.module.css";

type CapacityGap = { id: number; name: string; guests: number };

export default function EventCapacityGaps() {
  const [rows, setRows] = useState<CapacityGap[] | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");

  useEffect(() => {
    if (status !== "loading") return;
    const controller = new AbortController();
    void fetch("/api/admin/quality?eventCapacityGaps=1", {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw Error("event_capacity_unavailable");
      const items: CapacityGap[] = await response.json();
      if (!controller.signal.aborted) {
        setRows(items);
        setStatus("idle");
      }
    }).catch(() => { if (!controller.signal.aborted) setStatus("failed"); });
    return () => controller.abort();
  }, [status]);

  return <section id="event-capacity-gaps" className={styles.section} aria-labelledby="event-capacity-heading">
    <h2 id="event-capacity-heading">קיבולת מקומות לאירועים</h2>
    <p><strong>לטיפול מול הספק.</strong> לבקש קיבולת אירוע מאומתת כשחסר מספר או כשנמסרה רק קיבולת החלל הגדול ביותר במתחם עם כמה חללים.</p>
    {rows === null ? <button type="button" className="button subtle" disabled={status === "loading"} onClick={() => setStatus("loading")}>
      {status === "loading" ? "טוענים רשימה…" : status === "failed" ? "הטעינה נכשלה, נסו שוב" : "הצגת מקומות לטיפול"}
    </button> : rows.length ? <ul className={styles.unitGapList}>
      {rows.map(row => <li key={row.id}>
        <h3><a href={`/events/place/event-${row.id}`}>{row.name || `מקום ${row.id}`}</a></h3>
        <p>מזהה אצל הספק <bdi>{row.id}</bdi> · {row.guests > 0 ? `עד ${row.guests} בחלל הגדול ביותר. חסרה קיבולת לאירוע שמשלב חללים.` : "לא התקבלה קיבולת משתתפים."}</p>
      </li>)}
    </ul> : <p role="status">אין מקומות ברשימת הטיפול.</p>}
  </section>;
}
