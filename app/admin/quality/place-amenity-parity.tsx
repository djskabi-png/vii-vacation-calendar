import { useEffect, useState, type FormEvent } from "react";
import type { AmenityParityRow, readAmenityParity } from "../../lib/place-amenity-parity";
import styles from "./quality.module.css";

const endpoint = "/api/admin/quality/amenity-audit";
const labels = { vacations: "נופש", events: "אירועים", rooms: "חדרים לפי שעה", spa: "ספא" };
const reasonLabels: Record<string, string> = {
  source_unavailable: "חסרה תשובה מאחד ממקורות הספק",
  unmapped_source_attributes: "הספק החזיר קודים בלי שם מזוהה",
  list_and_detail_differ: "יש מאפיינים שמופיעים רק ברשימת הספק הקצרה",
  supplier_has_no_place_labels: "הספק לא סיפק מאפייני מתחם",
};
type Report = NonNullable<Awaited<ReturnType<typeof readAmenityParity>>>;

function placePath({ world, supplierId }: AmenityParityRow) {
  if (world === "vacations") return `/business?id=vacation-${supplierId}#features`;
  if (world === "events") return `/events/place/event-${supplierId}`;
  return `/discover/place/${world === "rooms" ? "hourly" : "spa"}-${supplierId}`;
}

function ProviderEvidence({ label, evidence }: { label: string; evidence: AmenityParityRow["short"] }) {
  return <div>
    <dt>{label}</dt>
    <dd>{evidence ? <>
      {evidence.labels.length ? evidence.labels.join(" · ") : "אין מאפייני מתחם מזוהים"}
      <br /><time dateTime={evidence.observedAt}>{new Date(evidence.observedAt).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}</time>
      <br /><small><bdi>{evidence.endpoint}</bdi></small>
    </> : "אין תשובה זמינה"}</dd>
  </div>;
}

export default function PlaceAmenityParity() {
  const [report, setReport] = useState<Report | null>();
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState({ view: "gap", q: "", offset: 0 });
  const [error, setError] = useState(false);
  const [working, setWorking] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const runningId = report?.state === "running" ? report.id : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view: filter.view, q: filter.q, offset: String(filter.offset) });
    void fetch(endpoint + "?" + query, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("audit_unavailable");
      setReport(await response.json());
      setError(false);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [filter, refresh]);

  useEffect(() => {
    if (!runningId || !working || error) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "step", id: runningId }), signal: controller.signal })
        .then(response => {
          if (!response.ok) throw new Error("audit_unavailable");
          setRefresh(value => value + 1);
        }).catch(() => { if (!controller.signal.aborted) setError(true); });
    }, 500);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [runningId, error, refresh, working]);

  async function start() {
    setWorking(true);
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
      if (!response.ok) throw new Error("audit_unavailable");
      setRefresh(value => value + 1);
    } catch {
      setWorking(false);
      setError(true);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFilter({ ...filter, offset: 0, q: draft.trim() });
  }

  return <div id="place-amenity-parity" className={styles.unitGaps}>
    <h3>השוואת מתקני מתחם מול הספק</h3>
    <p>הבדיקה משווה כל מאפיין ברמת המתחם, גם במקומות שכבר מציגים רשימה.</p>
    {report === undefined && !error ? <p role="status">טוענים את מצב הסריקה…</p> : null}
    {error ? <p role="alert">לא הצלחנו לקרוא את מצב הסריקה. <button type="button" onClick={() => { setError(false); setRefresh(value => value + 1); }}>רענון מצב</button></p> : null}
    {report === null ? <button disabled={working} type="button" onClick={() => void start()}>התחלת סריקת ספקים</button> : null}
    {runningId && !working ? <button type="button" onClick={() => { setWorking(true); setRefresh(value => value + 1); }}>המשך בדיקה עכשיו</button> : null}
    {report ? <>
      <p className={report.gaps ? styles.placeGapNotice : undefined} role="status">
        {report.state === "running" ? "הסריקה מתבצעת" : report.state === "stopped" ? "הסריקה נעצרה לפני שהושלמה" : "הסריקה הסתיימה"} · נבדקו {report.checked} מ־{report.total} · {report.gaps} מקומות עם מאפיין חסר לפי מקורות הספק
      </p>
      {report.finishedAt ? <p>מועד הסריקה <time dateTime={report.finishedAt}>{new Date(report.finishedAt).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}</time></p> : null}
      <details>
        <summary>כיסוי לפי תחום ומקור</summary>
        <ul>{report.coverage.map(({ world, total, short, detail, officialPage }) => <li key={world}>
          {labels[world]} · רשימת ספק {short} מ־{total} · {detail === null ? `תשובת API אחת · דפי ספק שאומתו ${officialPage} מ־${total}` : `נתונים מפורטים ${detail} מ־${total}`}
        </li>)}</ul>
      </details>
      <form onSubmit={submit}>
        <label htmlFor="amenity-parity-view">הצגה</label>
        <select id="amenity-parity-view" value={filter.view} onChange={event => setFilter({ ...filter, view: event.target.value, offset: 0 })}>
          <option value="gap">מאפיינים חסרים</option><option value="review">דורשים בירור במקור</option><option value="all">כל המקומות שנבדקו</option>
        </select>
        <label htmlFor="amenity-parity-search">שם או מספר מקום</label>
        <input id="amenity-parity-search" value={draft} maxLength={80} onChange={event => setDraft(event.target.value)} />
        <button type="submit">חיפוש</button>
      </form>
      {report.rows.length === 0 ? <p>אין מקומות בתצוגה הזאת.</p> : <ul className={styles.unitGapList}>
        {report.rows.map(row => <li key={row.world + "-" + row.supplierId}>
          <h4>{row.name} · <bdi>{row.supplierId}</bdi></h4>
          {row.missing.length ? <p>חסר באתר: {row.missing.join(" · ")}</p> : null}
          {row.reason ? <p>{reasonLabels[row.reason] || "נדרשת בדיקה נוספת של תשובת הספק"}</p> : null}
          {row.shortOnly.length ? <p>מופיע רק ברשימה הקצרה: {row.shortOnly.join(" · ")}</p> : null}
          <details><summary>מה נבדק</summary>
            <dl>
              <ProviderEvidence label="רשימת הספק" evidence={row.short} />
              {row.world === "spa" ? null : <ProviderEvidence label="פרטי המקום מהספק" evidence={row.detail} />}
              {row.officialPage ? <ProviderEvidence label="מאפייני המקום באתר הספק" evidence={row.officialPage} /> : null}
              <dt>מתקנים בתצוגת האתר</dt>
              <dd>{row.published.join(" · ") || "לא נמצאה רשימת מתקני מתחם בתצוגה"}</dd>
            </dl>
            <a href={placePath(row)}>פתיחת דף המקום</a>
          </details>
        </li>)}
      </ul>}
      {report.nextOffset !== null || filter.offset > 0 ? <div className={styles.unitGapPagination}>
        {filter.offset > 0 ? <button type="button" onClick={() => setFilter({ ...filter, offset: Math.max(0, filter.offset - 20) })}>הקודם</button> : null}
        {report.nextOffset !== null ? <button type="button" onClick={() => setFilter({ ...filter, offset: report.nextOffset ?? 0 })}>הבא</button> : null}
      </div> : null}
      {report.state === "complete" ? <a href={endpoint + "?download=1&id=" + report.id}>הורדת דוח הבדיקה המלא</a> : null}
    </> : null}
  </div>;
}
