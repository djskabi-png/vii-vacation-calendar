"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { SavedBookingDateFields } from "../../components/booking-date-fields";
import styles from "./operations.module.css";

type Booking = { id: string; world: string; placeId: string; placeName: string; destination: string;
  status: string; supplierId: string | null; createdAt: string; updatedAt: string; arrivalDate: string | null;
  departureDate: string | null; amount: number | null; currency: string | null;
  supplierBookingId: number | null; supplierOrderId: number | null; supplierRoomId: number | null };
type Review = { id: string; subjectType: string; subjectId: string; placeName: string; author: string;
  rating: number; status: string; createdAt: string; updatedAt: string };
type ManualCheck = { id: string; date: string; reporter: string; bookingDelivered: boolean;
  reviewDelivered: boolean; linkedToReferences: boolean };
type Report = { bookings: Booking[]; reviews: Review[]; manualChecks: ManualCheck[];
  bookingTotal: number; reviewTotal: number; offset: number; warnings?: string[]; integrationStatus?: { spa: { requestCapture: string; providerBookingConfirmation: string; conversionMeasurement: string; requiredFromGal: string[] } } };

const statusText: Record<string, string> = {
  submission_started: "נרשמה לפני שליחה; ממתינה לתוצאת המקור",
  supplier_pending: "הספק קיבל וממתין לאישור", supplier_cancelled: "הספק דיווח על ביטול", supplier_rejected: "הספק דחה את ההזמנה",
  supplier_accepted: "הספק החזיר אישור", lead_service_accepted: "מערכת הלידים קיבלה; מסירה לספק לא אומתה",
  lead_service_rejected: "מערכת הלידים דחתה את הבקשה",
  status_unknown: "תוצאת שליחה לא ידועה; לבדוק לפי אסמכתה, בלי לשלוח שוב",
  pending: "ממתינה לטיפול ב-V", approved: "אושרה לפרסום", rejected: "נדחתה ב-V",
};
const worlds: Record<string, string> = { vacation: "נופש", spa: "ספא", events: "אירועים", hourly: "חדרים לפי שעה", activities: "אטרקציות", corporate: "אירועי חברה" };
function date(value: string) { return new Date(value).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" }); }

function ReviewDetails({ id }: { id: string }) {
  const [detail, setDetail] = useState<{ body: string; visitDate: string }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ reviewId: id });
    void fetch(`/api/admin/operations/?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("review_unavailable");
        const { review } = await response.json();
        if (!controller.signal.aborted) setDetail(review);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, attempt]);

  if (failed) return <div role="alert">לא הצלחנו לטעון את חוות הדעת. <button type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>ניסיון נוסף</button></div>;
  if (!detail) return <p role="status">טוענים את חוות הדעת...</p>;
  return <div className={styles.reviewContent}>
    {detail.visitDate ? <p>תאריך ביקור <time dateTime={detail.visitDate} dir="ltr">{detail.visitDate.split("-").reverse().join(".")}</time></p> : null}
    <p className={styles.reviewBody} dir="auto">{detail.body}</p>
  </div>;
}

export default function OperationsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState<string | null>(null);
  const [world, setWorld] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [till, setTill] = useState("");
  const [moderating, setModerating] = useState("");
  const [openReview, setOpenReview] = useState("");
  const [reviewError, setReviewError] = useState("");
  const refresh = useCallback(async (offset = 0, search = "") => {
    setLoading(true);
    setError("");
    setForbidden(false);
    try {
      const params = new URLSearchParams({ offset: String(offset) });
      if (search.trim()) params.set("q", search.trim());
      if (world) params.set("world", world);
      if (status) params.set("status", status);
      if (from) params.set("from", from);
      if (till) params.set("till", till);
      const response = await fetch(`/api/admin/operations/?${params}`, { cache: "no-store" });
      if (response.status === 403) setForbidden(true);
      if (!response.ok) throw new Error(response.status === 403 ? "יש להתחבר לחשבון מנהל מורשה." : "לא ניתן לטעון את הדוח כרגע.");
      const next = await response.json() as Report;
      setReport((current) => offset && current ? { ...next,
        bookings: [...current.bookings, ...next.bookings], reviews: [...current.reviews, ...next.reviews] } : next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "לא ניתן לטעון את הדוח כרגע."); }
    finally { setLoading(false); }
  }, [world, status, from, till]);
  useEffect(() => {
    const initial = new URL(window.location.href).searchParams.get("q")?.trim().slice(0, 100) || "";
    setQuery(initial);
    setAppliedQuery(initial);
  }, []);
  useEffect(() => {
    if (appliedQuery === null) return;
    const timer = window.setTimeout(() => void refresh(0, appliedQuery), 0);
    return () => window.clearTimeout(timer);
  }, [appliedQuery, refresh]);

  function submitSearch() {
    const term = query.trim().slice(0, 100);
    const url = new URL(window.location.href);
    if (term) url.searchParams.set("q", term);
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
    if (term === appliedQuery) void refresh(0, term);
    else setAppliedQuery(term);
  }
  const moderateReview = useCallback(async (id: string, status: "approved" | "rejected") => {
    setModerating(id);
    setReviewError("");
    try {
      const response = await fetch("/api/admin/operations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) });
      const result = await response.json();
      if (response.ok || response.status === 409) {
        setReport(current => current ? { ...current, reviews: current.reviews.map(review => review.id === id ? { ...review, status: result.status } : review) } : current);
      }
      if (response.status === 409) throw new Error("חוות הדעת כבר טופלה. המצב הנוכחי מעודכן כאן.");
      if (!response.ok) throw new Error(response.status === 403 ? "אין הרשאה לעדכון חוות הדעת." : "לא הצלחנו לעדכן את חוות הדעת.");
    } catch (cause) { setReviewError(cause instanceof Error ? cause.message : "לא הצלחנו לעדכן את חוות הדעת."); }
    finally { setModerating(""); }
  }, []);

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return <main dir="rtl" className={styles.page}>
    <header className={styles.hero}>
      <div><h1 style={{ margin: 0, fontSize: "1.7rem" }}>הזמנות וחוות דעת</h1>
        <p>יומן בדיקה של פעולות V. אישור של מערכת לידים אינו הוכחה שהספק קיבל את הבקשה.</p>
        <a href="/admin/catalog-sync">סנכרון קטלוגים</a></div>
      <button className={styles.refresh} type="button" onClick={() => void refresh(0, appliedQuery || "")} disabled={loading} aria-label="רענון הדוח" title="רענון הדוח"><RefreshCw size={18} aria-hidden="true" /></button>
    </header>
    <form className={styles.filters} onSubmit={(event) => { event.preventDefault(); submitSearch(); }}>
      <label htmlFor="operation-query">חיפוש לפי שם העסק, אסמכתה או מספר הזמנה</label>
      <input id="operation-query" value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label="תחום הזמנה" value={world} onChange={(event) => setWorld(event.target.value)}><option value="">כל התחומים</option><option value="vacation">נופש</option><option value="spa">ספא</option><option value="events">אירועים</option><option value="hourly">חדרים לפי שעה</option></select>
      <select aria-label="מצב הזמנה" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">כל המצבים</option>{Object.entries(statusText).filter(([key]) => !["pending", "approved", "rejected"].includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <label>מתאריך <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>עד תאריך <input type="date" value={till} onChange={(event) => setTill(event.target.value)} /></label>
      <button type="submit" disabled={loading}>חיפוש</button>
    </form>
    {report ? <section className={styles.summary} aria-label="סיכום תפעול"><button type="button" onClick={() => jump("bookings-title")}><strong>{report.bookingTotal.toLocaleString("he-IL")}</strong><span>בקשות הזמנה, מעבר ליומן</span></button><button type="button" onClick={() => jump("reviews-title")}><strong>{report.reviewTotal.toLocaleString("he-IL")}</strong><span>חוות דעת, מעבר לטיפול</span></button><article><strong>{report.bookings.filter((item) => item.status === "status_unknown" || item.status === "submission_started").length}</strong><span>דורשות אימות מקור בעמוד הנוכחי</span></article></section> : null}
    {report?.warnings?.length ? <p role="alert">חלק ממקורות הדוח אינם זמינים כרגע. הנתונים הזמינים מוצגים בלי להסתיר את התקלה.</p> : null}
    {report?.integrationStatus?.spa ? <aside className={styles.integrationTruth}><strong>מצב חיבור הזמנות ספא</strong><p>בקשת ספא נשמרת כעת ביומן לפני השליחה למערכת הלידים. קבלה במערכת הלידים אינה מוצגת כאישור הזמנה מהספק.</p><p>כדי להציג הזמנה מאושרת וביטול בזמן אמת, גל צריך לספק: {report.integrationStatus.spa.requiredFromGal.join("; ")}.</p><small>תג המדידה נשלח רק לאחר תשובת הצלחה מהשרת, עם אסמכתה וללא ספירה כפולה. הוא אינו הופך ליד להזמנה מאושרת.</small></aside> : null}
    {report && !loading && !forbidden && !error ? report.manualChecks.map((check) =>
      <aside key={check.id} aria-label="בדיקה ידנית קודמת" style={{ borderInlineStart: "3px solid #167b78", paddingInlineStart: 14, marginBlock: 20 }}>
        <strong>בדיקה ידנית, {new Date(check.date + "T12:00:00Z").toLocaleDateString("he-IL")}</strong>
        <p>{check.reporter} דיווח שהזמנת הבדיקה וחוות הדעת הגיעו לספק. {check.linkedToReferences ? "" : "לא נמסרו מזהי רשומות, ולכן הבדיקה אינה משויכת להזמנה או לחוות דעת מסוימות."}</p>
      </aside>) : null}
    {loading ? <p role="status">טוענים נתונים...</p> : error ? <div><p role="alert">{error}</p>{forbidden ? <a href="/api/auth/google?returnTo=%2Fadmin%2Foperations">כניסה עם Google</a> : null}</div> : report ? <>
      <section className={styles.panel} aria-labelledby="bookings-title"><h2 id="bookings-title">בקשות הזמנה</h2>
        <div className={styles.bookings}>{report.bookings.map((item) => <details
          className={styles.booking}
          key={item.id}
          open={!!appliedQuery && [item.id, item.supplierId, item.supplierBookingId, item.supplierOrderId].some((value) =>
            value != null && String(value).toLowerCase() === appliedQuery.toLowerCase())}
        >
          <summary>
            <strong><bdi>{item.placeName || item.placeId}</bdi></strong>
            <code dir="ltr">{item.id}</code>
            <span className={styles.operationStatus} data-status={item.status}>{statusText[item.status] || item.status}</span>
          </summary>
          <dl className={styles.bookingDetail}>
            <div><dt>שם העסק</dt><dd><bdi>{item.placeName && item.placeName !== item.placeId ? item.placeName : "שם העסק לא זמין"}</bdi></dd></div>
            <div><dt>תחום</dt><dd>{worlds[item.world] || item.world}</dd></div>
            <div><dt>מערכת ההזמנה</dt><dd>{item.destination === "sergey" ? "BizOnline" : "מערכת הלידים של ספא פלוס"}</dd></div>
            <div><dt>מזהה מקום</dt><dd><bdi>{item.placeId}</bdi></dd></div>
            <div><dt>מספר הזמנה אצל הספק</dt><dd>{item.supplierBookingId ?? "לא נמסר"}</dd></div>
            <div><dt>מספר הזמנה במערכת הספק</dt><dd>{item.supplierOrderId ?? "לא נמסר"}</dd></div>
            {item.supplierId && !item.supplierBookingId && !item.supplierOrderId ? <div><dt>אסמכתה שהתקבלה מהספק</dt><dd><bdi>{item.supplierId}</bdi></dd></div> : null}
            {item.supplierRoomId ? <div><dt>מזהה יחידה</dt><dd>{item.supplierRoomId}</dd></div> : null}
            <div><dt>נוצרה</dt><dd>{date(item.createdAt)}</dd></div>
            <div><dt>עדכון אחרון</dt><dd>{date(item.updatedAt)}</dd></div>
            <div><dt>סכום</dt><dd>{item.amount != null ? `${item.amount.toLocaleString("he-IL")} ${item.currency || "ILS"}` : "לא נמסר"}</dd></div>
          </dl>
          {item.arrivalDate ? <dl className={styles.bookingDates}>
            <SavedBookingDateFields
              value={item.departureDate ? `${item.arrivalDate} עד ${item.departureDate}` : item.arrivalDate}
              language="he"
              stay={item.world === "vacation"}
            />
          </dl> : null}
        </details>)}</div>
        {!report.bookings.length ? <p>לא נמצאו בקשות הזמנה.</p> : null}
      </section>
      <section className={styles.panel} aria-labelledby="reviews-title"><h2 id="reviews-title">חוות דעת שנשלחו ל-V</h2>
        <p>פתחו חוות דעת כדי לקרוא אותה במלואה. טקסט שאושר מופיע בעמוד המקום בטעינה הבאה של מקטע חוות הדעת.</p>
        {reviewError ? <p role="alert">{reviewError}</p> : null}
        <div className={styles.bookings}>{report.reviews.map(item => <details
          key={item.id}
          className={styles.booking}
          open={openReview === item.id}
          onToggle={event => {
            if (event.currentTarget.open) setOpenReview(item.id);
            else setOpenReview(current => current === item.id ? "" : current);
          }}
        >
          <summary><strong><bdi>{item.placeName}</bdi></strong><bdi>{item.author}</bdi><bdi>{item.rating}/5</bdi>
            <span className={styles.operationStatus} data-status={item.status}>{statusText[item.status] || item.status}</span>
          </summary>
          {openReview === item.id ? <>
            <dl className={styles.bookingDetail}>
              <div><dt>מזהה</dt><dd><bdi>{item.id}</bdi></dd></div>
              <div><dt>נשלחה</dt><dd>{date(item.createdAt)}</dd></div>
            </dl>
            <ReviewDetails id={item.id} />
            {item.status === "pending" ? <div className={styles.reviewActions}>
              <button type="button" disabled={Boolean(moderating)} onClick={() => void moderateReview(item.id, "approved")}><Check size={16} aria-hidden="true" /> אישור</button>
              <button type="button" disabled={Boolean(moderating)} onClick={() => void moderateReview(item.id, "rejected")}><X size={16} aria-hidden="true" /> דחייה</button>
            </div> : null}
          </> : null}
        </details>)}</div>
        {!report.reviews.length ? <p>לא נמצאו חוות דעת.</p> : null}
      </section>
      {(report.bookings.length < report.bookingTotal || report.reviews.length < report.reviewTotal) ?
        <button type="button" onClick={() => void refresh(report.offset + 100, appliedQuery || "")} disabled={loading} style={{ marginTop: 24 }}>עוד רשומות</button> : null}
    </> : null}
  </main>;
}
