"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, Eye, Play, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import styles from "./quality.module.css";
import { readQualityJobIntent, persistQualityJobIntent, clearQualityJobIntent, type QualityJobIntent } from "../../lib/quality-job-intent";
import SchedulerAttention, { type SchedulerAttentionRow } from "./scheduler-attention.tsx";
import BrowserProfileControl, {type BrowserProfileOptions} from "./browser-profile-control.tsx";
import ExperienceMetricsControl from './experience-metrics-control';
import VacationUnitGaps from './vacation-unit-gaps';
import PlaceAmenityGaps from './place-amenity-gaps';
import CalendarSupplierIssues from './calendar-supplier-issues';
import HomeSliderSync from './home-slider-sync';
import EventCapacityGaps from './event-capacity-gaps';
import { explainQualityIncident } from './incident-explanation';
import { useAdminAccess, useAdminCanEdit } from "../admin-access-context";
import { adminRouteAllowed } from "../access-policy";

type Run = { id: string; triggerKind: string; releaseId: string | null; status: string; startedAt: string; finishedAt: string | null; passedCount: number; failedCount: number; degradedCount: number; blockedCount: number; durationMs: number | null; totalChecks: number; currentCheckId: string | null };
type Incident = { id: string; checkId: string; family: string; world: string; route: string; viewport: string; severity: string; status: string; firstSeenAt: string; lastSeenAt: string; recoveredAt: string | null; occurrences: number; lastObserved: string };
type Check = { checkId: string; family: string; world: string; route: string; viewport: string; severity: string; cadenceMinutes: number; expected: string; active: number };
type Dashboard = { generatedAt: string; notificationProvider: { email: string; queued?: number; uncertain?: number }; checks: Check[]; runs: Run[]; incidents: Incident[]; deliveries: Array<{ incidentId: string; status: string; reason: string | null; createdAt: string }>; scheduler?: {attention: SchedulerAttentionRow[]}; browser?:BrowserProfileOptions };
type BackgroundJob = { runId: string; executionKind?:'browser'|'http';status: "queued" | "running" | "completed" | "blocked" | "cancelled"; nextIndex: number; totalChecks: number; passedCount: number; attentionCount: number; reason: string | null; receipts: Array<{ checkId: string; status: string; observed: string; evidenceUrl?:string }> };
type ScopeMetadata = { metadata: Record<string, { boxIds: string[]; engine: string }>; boxes: string[]; scopes: Record<string, Record<RunLevel, { supported: boolean; checkIds: string[] }>> };
const scopeLabels: Record<string, string> = { "global-shell": "מעטפת האתר", "multilingual-shell": "שפות", search: "חיפוש", vacations: "נופש", events: "אירועים", spa: "ספא", hourly: "לפי שעה", activities: "אטרקציות", trails: "מסלולים", providers: "ספקים", maps: "מפות", "catalog-source": "נתוני המקור", "home-sliders": "סליידרים", "quality-control": "בקרת איכות", "quality-auth": "הרשאות", content: "תוכן ומידע", legal: "מדיניות ותקנון", seo: "עמודי קידום" };

const dt = (value: string | null) => value ? new Date(value).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "short", timeStyle: "short" }) : "—";
const statusLabel: Record<string, string> = { passed: "עבר", failed: "נכשל", degraded: "חלקי", blocked: "נעצר בבטחה", running: "רץ", open: "פתוח", acknowledged: "בטיפול", resolved: "נסגר" };
const notificationLabel: Record<string, string> = { configured: "מחובר", not_configured: "לא הוגדר", incomplete_configuration: "חסרה הגדרה", unsupported_provider: "ספק לא נתמך" };
const cadenceLabel = (minutes: number) => minutes < 60 ? `כל ${minutes} דקות` : minutes === 60 ? "פעם בשעה" : minutes < 1440 ? `כל ${minutes / 60} שעות` : "פעם ביום";
const cadenceOptions = [5, 10, 30, 60, 180, 360, 720, 1440] as const;
type RunLevel = "full" | "medium" | "regular";
const levelCopy: Record<RunLevel, { title: string; detail: string }> = {
  full: { title: "מלאה", detail: "כל בדיקות השרת, הדפים והנתונים הפעילות במערכת." },
  medium: { title: "בינונית", detail: "בדיקות קריטיות ובדיקות בעדיפות גבוהה." },
  regular: { title: "רגילה", detail: "בדיקות קריטיות בלבד, כדי לזהות במהירות תקלה שמשביתה מסלול מרכזי." },
};
const familyLabel: Record<string, string> = { "global-shell": "מעטפת האתר", "multilingual-shell": "שפות", "multilingual-pages": "עמודים בשפות", search: "חיפוש", "place-pages": "עמודי מקום", maps: "מפות", "catalog-apis": "נתוני עסקים", "home-sliders": "סליידרים בדף הבית", pricing: "מחירים", reviews: "חוות דעת", "content-pages": "עמודי תוכן", "public-trust": "עמודי אמון", "seo-legacy": "קידום והפניות", "world-landings": "עמודי עולמות", "editorial-landings": "עמודי מבצעים וחגים", "catalog-media": "תמונות בקטלוג", "discovery-readiness": "זמינות ומוכנות החיפוש", "quality-auth": "הרשאות ניהול" };
const worldLabel: Record<string, string> = { activities: "אטרקציות", rooms: "חדרים לפי שעה", all: "כל האתר", vacations: "נופש", events: "אירועים", hourly: "חדרים לפי שעה", spa: "ספא", attractions: "אטרקציות", trails: "טיולים", providers: "ספקים" };
const runKind = (value: string) => value === "scheduled" ? "מתוזמנת" : value.endsWith("_regular") ? "ידנית רגילה" : value.endsWith("_medium") ? "ידנית בינונית" : "ידנית מלאה";
type RunEvidenceRow = { checkId: string; status: string; statusCode: number | null; observed: string | null; checkedAt: string };

function RunEvidence({ run }: { run: Run }) {
  const [evidence, setEvidence] = useState<RunEvidenceRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(`/api/admin/quality?runId=${encodeURIComponent(run.id)}`, { cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) })
      .then(async response => {
        if (!response.ok) throw Error("quality_run_unavailable");
        const data: { run: Run | null; results: RunEvidenceRow[] } = await response.json();
        if (!data.run || !Array.isArray(data.results)) throw Error("quality_run_missing");
        if (!controller.signal.aborted) setEvidence(data.results);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [open, retry, run.id]);

  const checked = run.passedCount + run.failedCount + run.degradedCount + run.blockedCount;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>פרטי הריצה והראיות</summary>
    <p>גרסה {run.releaseId ? <bdi dir="ltr">{run.releaseId}</bdi> : "לא נרשמה"} · {run.totalChecks > 0 && checked <= run.totalChecks
      ? `כיסוי ${checked} מתוך ${run.totalChecks} בדיקות`
      : "היקף הבדיקה לא נרשם בריצה הזאת"}</p>
    <p>התחלה {dt(run.startedAt)} · סיום {dt(run.finishedAt)}</p>
    {error ? <p role="alert">טעינת הראיות נכשלה. <button type="button" onClick={() => { setError(false); setRetry(value => value + 1); }}>נסו שוב</button></p>
      : !evidence ? <p role="status">טוענים ראיות…</p>
      : evidence.length ? <ul>{evidence.map((row, index) => <li key={`${row.checkId}:${index}`}>
        <bdi>{row.checkId}</bdi> · {statusLabel[row.status] || row.status} · {dt(row.checkedAt)}
        {row.statusCode ? <> · <bdi dir="ltr">HTTP {row.statusCode}</bdi></> : null}
        {row.observed ? <p><bdi>{row.observed}</bdi></p> : null}
      </li>)}</ul> : <p>לריצה הזאת טרם נשמרו תוצאות.</p>}
  </details>;
}
const plainCheckDescription = (check: Check) => {
  if (check.checkId === "global.home.semantic") return "דף הבית נפתח עם החיפוש וכרטיסי התוכן המרכזיים.";
  if (check.checkId.startsWith("global.home.")) return `דף הבית בשפת ${check.checkId.includes(".en.") ? "אנגלית" : check.checkId.includes(".fr.") ? "צרפתית" : "רוסית"} נפתח בכתובת הייחודית שלו ומציג תוכן בשפה הנכונה.`;
  if (check.checkId.startsWith("locale.")) return "עמוד מתורגם נפתח בכתובת השפה שלו ושומר על כל הרכיבים החשובים של העמוד המקורי.";
  if (check.checkId === "search.location.semantic") return "חיפוש במקום שיש בו מעט תוצאות נפתח בלי שגיאה וממשיך להציג את המקומות הקרובים.";
  if (check.checkId.startsWith("place.")) return `עמוד מקום בעולם ${worldLabel[check.world] || check.world} מציג את התמונה, פרטי המקום והפעולות החשובות לגולש.`;
  if (check.checkId.startsWith("world.")) return `עמוד העולם ${worldLabel[check.world] || check.world} נפתח ומציג את החיפוש או כרטיסי התוצאות שלו.`;
  if (check.checkId.startsWith("map.snapshot.")) return `המפה בעולם ${worldLabel[check.world] || check.world} מקבלת מיקום תקין ויכולה להיפתח כמפה פעילה.`;
  if (check.checkId.startsWith("api.catalog.")) return `קטלוג ${worldLabel[check.world] || check.world} מחזיר רשימת עסקים תקינה ולא תשובה ריקה או שבורה.`;
  if (check.checkId === "api.home.presentation") return "הסליידרים בדף הבית מקבלים את כל הרשימות שמערכת הניהול מגדירה להם.";
  if (check.checkId === "api.starting-prices") return "מחירי ההתחלה של מקומות הנופש מתקבלים בפורמט תקין.";
  if (check.checkId === "api.reviews.read") return "חוות הדעת של מקום נקראות לפי החוזה התקין בלי לפרסם חוות דעת חדשה.";
  if (check.checkId.startsWith("content.")) return "עמוד התוכן נפתח ומציג את התוכן המרכזי שלו.";
  if (check.checkId.startsWith("legal.")) return "עמוד המידע המשפטי נפתח ומציג את התוכן הנדרש.";
  if (check.checkId.startsWith("seo.sitemap.")) return "קובץ מפת האתר מחזיר כתובות תקינות למנועי החיפוש.";
  if (check.checkId === "seo.sitemap.xml") return "אינדקס מפות האתר נפתח ומפנה לכל מפות האתר הפעילות.";
  return `${familyLabel[check.family] || check.family}: הבדיקה מאמתת שהעמוד או המידע הדרוש זמינים ותקינים.`;
};
const checksForLevel = (checks: Check[], level: RunLevel) => checks.filter((check) => check.active && (level === "full" || level === "medium" && (check.severity === "critical" || check.severity === "high") || level === "regular" && check.severity === "critical"));

export default function QualityPage() {
  const access = useAdminAccess();
  const canEdit = useAdminCanEdit();
  const [incidentFilter, setIncidentFilter] = useState<"all" | "open" | "acknowledged">("all");
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [level, setLevel] = useState<RunLevel>("full");
  const [error, setError] = useState("");
  const [clock, setClock] = useState(0);
  const [job, setJob] = useState<BackgroundJob | null>(null);
  const [jobPollGeneration, setJobPollGeneration] = useState(0);
  const [jobPollingPaused, setJobPollingPaused] = useState(false);
  const [scopeMetadata, setScopeMetadata] = useState<ScopeMetadata | null>(null);
  const [scopeBox, setScopeBox] = useState("");
  const [restoredBrowserProfileId,setRestoredBrowserProfileId]=useState<string|undefined>();
  const jobKey = useRef<QualityJobIntent | null>(null);
  const jobRunning = job?.status === "queued" || job?.status === "running";
  const legacyActiveRunId = data?.runs.find(run => run.status === "running")?.id ?? null;
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/quality", { cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(response.status === 403 ? "אין הרשאה למסך האיכות." : "נתוני האיכות אינם זמינים כרגע.");
      setData(await response.json() as Dashboard);
      setClock(Date.now());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "שגיאת טעינה"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    const deadline = window.setTimeout(() => controller.abort(), 8_000);
    void fetch("/api/admin/quality?scope=metadata", { cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<ScopeMetadata> : null)
      .then((payload) => { if (payload && !controller.signal.aborted) setScopeMetadata(payload); })
      .catch(() => undefined);
    return () => { window.clearTimeout(deadline); controller.abort(); };
  }, []);
  useEffect(() => {
    if (!legacyActiveRunId) return;
    let stopped = false;
    let controller: AbortController | null = null;
    const poll = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      controller?.abort(); controller = new AbortController();
      try {
        const response = await fetch(`/api/admin/quality?runId=${encodeURIComponent(legacyActiveRunId)}`, { cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal });
        if (!response.ok) throw new Error("מצב הריצה אינו זמין כרגע.");
        const payload = await response.json() as { run: Run | null };
        if (stopped || !payload.run) return;
        setClock(Date.now());
        setData((current) => current ? { ...current, runs: [payload.run!, ...current.runs.filter((run) => run.id !== payload.run!.id)] } : current);
        if (payload.run.status !== "running") await load();
      } catch (cause) {
        if (!stopped && !(cause instanceof DOMException && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "מצב הריצה אינו זמין כרגע.");
      }
    };
    const timer = window.setInterval(() => void poll(), 3_000);
    const onVisibility = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisibility);
    void poll();
    return () => { stopped = true; controller?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [legacyActiveRunId, load]);
  useEffect(() => {
    const controller = new AbortController();
    try {
      const pending=readQualityJobIntent(sessionStorage);
      if(pending) {
        jobKey.current=pending;setLevel(pending.level);setScopeBox(pending.scope?.changedBoxes[0] || "");
        setRestoredBrowserProfileId(pending.browserProfileId);
        void fetch(`/api/admin/quality?intentKey=${encodeURIComponent(pending.key)}`,{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8_000)])})
          .then(async response=>{
            if(controller.signal.aborted)return;
            if(!response.ok){setError("בקשת הבדיקה הקודמת עדיין לא אומתה. הפעלה נוספת תבדוק את אותה בקשה.");return;}
            const payload=await response.json() as {job:BackgroundJob};
            if(controller.signal.aborted)return;
            setJob(current=>current??payload.job);
            try { sessionStorage.setItem("vii-quality-job",payload.job.runId);clearQualityJobIntent(sessionStorage); } catch { /* Keep pending intent until durable identity is retained. */ }
            if(!["queued","running"].includes(payload.job.status))jobKey.current=null;
          }).catch(()=>{if(!controller.signal.aborted)setError("בקשת הבדיקה הקודמת עדיין לא אומתה. הפעלה נוספת תבדוק את אותה בקשה.");});
        return ()=>controller.abort();
      }
      const saved = sessionStorage.getItem("vii-quality-job");
      if (saved && /^[A-Za-z0-9-]{8,120}$/.test(saved)) void fetch(`/api/admin/quality?jobId=${encodeURIComponent(saved)}`, { cache: "no-store", signal: controller.signal })
        .then(async response => { if (response.ok) { const payload = await response.json(); if (!controller.signal.aborted) setJob(current => current ?? payload.job); } })
        .catch(() => undefined);
    } catch { setError("לא ניתן לקרוא את מזהה הבדיקה שנשמר בדפדפן."); }
    return () => controller.abort();
  }, []);
  const activeJobId = jobRunning ? job?.runId : null;
  useEffect(() => {
    if (!activeJobId) return;
    let stopped = false, busy = false, failures = 0;
    setJobPollingPaused(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const poll = async () => {
      if (stopped || busy || document.visibilityState !== "visible") return;
      busy = true; controller = new AbortController();
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        const response = await fetch(`/api/admin/quality?jobId=${encodeURIComponent(activeJobId)}`, { cache: "no-store", signal });
        if (!response.ok) throw new Error("לא ניתן לקרוא את התקדמות הבדיקה.");
        const payload = await response.json() as { job: BackgroundJob };
        if (stopped) return;
        setJob(payload.job);
        if (payload.job.status === "queued") {
          const resumed = await fetch("/api/admin/quality", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "resume-job", jobId: activeJobId }), signal });
          if (!resumed.ok) throw new Error("המשך הבדיקה לא אושר. התוצאות שנשמרו נשארות זמינות.");
        }
        if (!["queued", "running"].includes(payload.job.status)) jobKey.current = null;
        failures = 0;
      } catch (cause) {
        if (!stopped && !controller?.signal.aborted) setError(cause instanceof Error ? cause.message : "מצב הבדיקה לא אומת.");
        failures++;
        if (failures >= 2) { stopped = true; setJobPollingPaused(true); }
      } finally {
        busy = false;
        if (!stopped) timer = setTimeout(() => void poll(), 3000);
      }
    };
    const visibility = () => { if (document.visibilityState === "visible") { if (timer) clearTimeout(timer); void poll(); } };
    document.addEventListener("visibilitychange", visibility); void poll();
    return () => { stopped = true; controller?.abort(); if (timer) clearTimeout(timer); document.removeEventListener("visibilitychange", visibility); };
  }, [activeJobId, jobPollGeneration]);
  const active = useMemo(() => data?.incidents.filter((incident) => incident.status !== "resolved") || [], [data]);
  const activeRun = data?.runs.find((run) => run.status === "running") || null;
  const scopePlan = scopeBox ? scopeMetadata?.scopes[scopeBox]?.[level] : null;
  const selectedChecks = data ? checksForLevel(data.checks, level).filter(check => !scopeBox || scopePlan?.checkIds.includes(check.checkId)) : [];
  const processed = activeRun ? activeRun.passedCount + activeRun.failedCount + activeRun.degradedCount + activeRun.blockedCount : 0;
  const activeCheck = activeRun?.currentCheckId ? data?.checks.find((check) => check.checkId === activeRun.currentCheckId) : null;
  const runNow = async (browserProfileId?:string) => {
    if (running || activeRun || jobRunning) return;
    if (!browserProfileId && scopeBox && !scopePlan?.supported && !jobKey.current) { setError("יש לבחור רמת בדיקה שכוללת את כל הבדיקות הנדרשות לתחום הזה."); return; }
    setRunning(true); setError("");
    try {
      try {
        jobKey.current ??= readQualityJobIntent(sessionStorage) ?? { key: crypto.randomUUID(), level, ...(browserProfileId?{browserProfileId}:scopeBox ? { scope: { changedBoxes: [scopeBox] } } : {}) };
        persistQualityJobIntent(sessionStorage,jobKey.current);
        setRestoredBrowserProfileId(jobKey.current.browserProfileId);
      } catch { throw new Error("לא ניתן לשמור את מזהה הבדיקה בדפדפן. לא נשלחה בקשת הפעלה חדשה."); }
      const scope = jobKey.current.scope;
      const request=jobKey.current.browserProfileId?{action:'enqueue-browser',profileId:jobKey.current.browserProfileId,idempotencyKey:jobKey.current.key}:{ action: "enqueue", level: jobKey.current.level, idempotencyKey: jobKey.current.key, ...(scope ? { scope } : {}) };
      const response = await fetch("/api/admin/quality", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), signal: AbortSignal.timeout(10_000) });
      if (response.status === 400 && !jobKey.current.browserProfileId) { clearQualityJobIntent(sessionStorage);jobKey.current = null; throw new Error("תחום הבדיקה או הרמה אינם נתמכים. בחרו תחום ורמה מחדש."); }
      if (!response.ok) throw new Error("לא ניתן לאמת את תחילת הבדיקה. ניסיון נוסף יבדוק את אותה בקשה.");
      const payload = await response.json() as { job: BackgroundJob };
      setJob(payload.job);
      try { sessionStorage.setItem("vii-quality-job", payload.job.runId);clearQualityJobIntent(sessionStorage); } catch { /* Pending intent remains available for reconciliation. */ }
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "שגיאת הרצה"); }
    finally { setRunning(false); }
  };
  const act = async (incidentId: string, action: "acknowledge" | "resolve" | "reopen") => {
    const response = await fetch("/api/admin/quality", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, incidentId }) });
    if (!response.ok) { setError("העדכון לא נשמר."); return; }
    await load();
  };
  const changeCadence = async (checkId: string, cadenceMinutes: number) => {
    setError("");
    const response = await fetch("/api/admin/quality", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "schedule", checkId, cadenceMinutes }) });
    if (!response.ok) { setError("שינוי לוח הזמנים לא נשמר."); return; }
    await load();
  };
  const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  const resolved = data?.incidents.filter(incident => incident.status === "resolved") || [];
  const openCount = active.filter((incident) => incident.status === "open").length;
  const inProgressCount = active.filter((incident) => incident.status === "acknowledged").length;
  const sortedActive = active.filter((incident) => incidentFilter === "all" || incident.status === incidentFilter)
    .sort((a, b) => (severityOrder[a.severity] ?? 4) - (severityOrder[b.severity] ?? 4) || b.lastSeenAt.localeCompare(a.lastSeenAt));
  const renderIncident = (incident: Incident) => {
    const finding = explainQualityIncident(incident, familyLabel[incident.family] || "האתר");
    const device = incident.viewport === "mobile" ? "נייד" : incident.viewport === "desktop" ? "מחשב" : "שרת";
    return <article key={incident.id} data-status={incident.status} className={styles.actionableIncident}>
      <div className={styles.incidentTop}>
        <span data-severity={incident.severity}>{incident.severity === "critical" ? "קריטי" : incident.severity === "high" ? "גבוה" : incident.severity === "medium" ? "בינוני" : "נמוך"}</span>
        <b>{statusLabel[incident.status] || incident.status}</b>
        <time>{dt(incident.lastSeenAt)}</time>
      </div>
      <h3>{finding.title}</h3>
      <p>{worldLabel[incident.world] || "אתר VII"} · {device}{finding.placeId ? <> · מקום <bdi>{finding.placeId}</bdi></> : null}</p>
      <p><strong>מה נמצא</strong><br />{finding.statusText}</p>
      {finding.missing.length ? <ul className={styles.missingEvidence}>{finding.missing.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
      <p><strong>מה עושים</strong><br />{finding.action}</p>
      {finding.href ? <a href={finding.href} target="_blank" rel="noopener noreferrer">{finding.placeId ? "פתיחת דף המקום" : "פתיחת הכתובת שנבדקה"}</a> : null}
      <details><summary>פרטי הבדיקה לצוות הטכני</summary><code dir="ltr">{incident.checkId}<br />{incident.route}<br />{incident.lastObserved}</code></details>
      <footer><span>{incident.occurrences} זיהויים</span>{canEdit ? <div>
        {incident.status === "open" ? <button type="button" onClick={() => void act(incident.id, "acknowledge")}>סימון בטיפול</button> : null}
        {incident.status !== "resolved" ? <button type="button" onClick={() => void act(incident.id, "resolve")}>סגירת התקלה</button> : <button type="button" onClick={() => void act(incident.id, "reopen")}>פתיחה מחדש</button>}
      </div> : null}</footer>
    </article>;
  };
  return <main className={styles.page} dir="rtl">
    <header className={styles.header}><div><h1>איכות ויציבות</h1><span>תקלות שהמערכת זיהתה וחוסרים שהצוות צריך להשלים.</span></div><div className={styles.actions}><button type="button" onClick={() => void load()} disabled={loading || running} aria-label="רענון"><RefreshCw size={18} className={loading ? styles.spin : ""} /></button></div></header>
    <nav aria-label="חלקי מסך האיכות" className={styles.qualityJumps}>
      <a href="#quality-incidents">תקלות באתר{data ? <b>{active.length}</b> : null}</a>
      <a href="#place-amenity-gaps">מאפייני מתחם חסרים</a>
      <a href="#vacation-unit-gaps">חוסרים בקטלוג</a>
      <a href="#calendar-supplier-issues">לוחות זמינות אצל הספק</a>
      <a href="#event-capacity-gaps">קיבולת מקומות לאירועים</a>
      <a href="#quality-tools" onClick={() => { const tools = document.getElementById("quality-tools"); if (tools instanceof HTMLDetailsElement) tools.open = true; }}>בדיקות והגדרות</a>
      {adminRouteAllowed(access, "/admin/content-queue") ? <a href="/admin/content-queue">תור עמודי חיפוש</a> : null}
    </nav>
    <HomeSliderSync />
    <PlaceAmenityGaps />
    {job ? <section className={styles.section} aria-label="בדיקות ברקע">
      <h2>{jobRunning ? "הבדיקה מתקדמת ברקע" : job.status === "completed" ? "ריצת הבדיקות הסתיימה" : job.status === "cancelled" ? "הבדיקה בוטלה" : "הבדיקה נעצרה לפני השלמה"}</h2>
      <p>{job.executionKind==='browser'?'בדיקת דפדפן':'בדיקות שרת ונתונים'}</p>
      <p role="status">{job.nextIndex} מתוך {job.totalChecks} בדיקות הושלמו. {job.passedCount} עברו, {job.attentionCount} דורשות בדיקה.</p>
      {jobPollingPaused ? <button type="button" onClick={() => setJobPollGeneration(value => value + 1)}>בדיקת התקדמות מחדש</button> : null}
      {job.reason ? <p>הריצה אינה מאושרת כהצלחה. אפשר לעיין בתוצאות שנשמרו ולהתחיל בדיקה חדשה.</p> : null}
      {jobRunning ? <button type="button" onClick={() => {
        void fetch("/api/admin/quality", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel-job", jobId: job.runId }) })
          .then(async response => { if (!response.ok) throw new Error("הביטול לא אושר."); const payload = await response.json(); setJob(payload.job); jobKey.current = null; })
          .catch(cause => setError(cause instanceof Error ? cause.message : "הביטול לא אומת."));
      }}>עצירת הבדיקה</button> : null}
      <details><summary>תוצאות הבדיקות</summary>{job.receipts.map(receipt => <p key={receipt.checkId}><bdi dir="ltr">{receipt.checkId}</bdi>: {statusLabel[receipt.status] || receipt.status} <bdi dir="ltr">{receipt.observed}</bdi>{job.executionKind==='browser'&&receipt.evidenceUrl&&<><br/><a href={`/api/admin/quality?evidence=1&jobId=${encodeURIComponent(job.runId)}`} target="_blank" rel="noopener noreferrer">הצגת צילום הבדיקה</a></>}</p>)}</details>
    </section> : null}
    {data ? <section id="quality-incidents" className={`${styles.section} ${styles.qualityAnchor}`}>
      <div className={styles.sectionHead}><div><h2>תקלות באתר</h2><p>בכל תקלה מופיעים הממצא, זמן הזיהוי האחרון והפעולה להמשך.</p></div></div>
      <div className={styles.incidentFilters} role="group" aria-label="סינון תקלות לפי מצב">
        <button type="button" aria-pressed={incidentFilter === "all"} onClick={() => setIncidentFilter("all")}>כל התקלות הפעילות <b>{active.length}</b></button>
        <button type="button" aria-pressed={incidentFilter === "open"} onClick={() => setIncidentFilter("open")}>ממתינות לטיפול <b>{openCount}</b></button>
        <button type="button" aria-pressed={incidentFilter === "acknowledged"} onClick={() => setIncidentFilter("acknowledged")}>בטיפול <b>{inProgressCount}</b></button>
      </div>
      {sortedActive.length ? <div className={styles.incidents}>{sortedActive.map(renderIncident)}</div>
        : <p role="status">{incidentFilter === "all" ? "אין תקלות פעילות מבדיקות האתר." : "אין תקלות במצב שנבחר."}</p>}
      {resolved.length ? <details className={styles.resolvedIncidents}><summary>תקלות שנסגרו ({resolved.length})</summary><div className={styles.incidents}>{resolved.map(renderIncident)}</div></details> : null}
    </section> : null}
    <VacationUnitGaps />
    <CalendarSupplierIssues />
    <EventCapacityGaps />
      {data?.scheduler?<SchedulerAttention rows={data.scheduler.attention} labels={Object.fromEntries(data.checks.map(check=>[check.checkId,`${familyLabel[check.family]||check.family} · ${worldLabel[check.world]||check.world}`]))} refresh={load}/>:null}
    {data && (Boolean(data.notificationProvider.queued) || Boolean(data.notificationProvider.uncertain)) ? <p role="status">{data.notificationProvider.queued || 0} התראות ממתינות למשלוח. {data.notificationProvider.uncertain || 0} משלוחים דורשים אימות.</p> : null}
    {error ? <div className={styles.error} role="alert"><WifiOff size={18} />{error}</div> : null}
    {loading && !data ? <div className={styles.loading} role="status"><RefreshCw className={styles.spin} />טוענים את מצב האיכות...</div> : null}
    {data ? <details id="quality-tools" className={`${styles.section} ${styles.qualityTools} ${styles.qualityAnchor}`} open={activeRun ? true : undefined}>
      <summary>בדיקות והגדרות</summary>
      <ExperienceMetricsControl />
      {data.browser?<BrowserProfileControl key={restoredBrowserProfileId||'browser-default'} initialProfileId={restoredBrowserProfileId} options={data.browser} disabled={running||Boolean(activeRun)||jobRunning} onRun={profileId=>void runNow(profileId)}/>:null}
      <section className={styles.section} aria-label="בחירת תחום בדיקה">
        <label>עולם או רכיב
          <select value={scopeBox} onChange={(event) => {
            const next = event.target.value;
            setScopeBox(next);
            if (next && !scopeMetadata?.scopes[next]?.[level]?.supported) setLevel("full");
          }} disabled={running || Boolean(activeRun) || jobRunning || Boolean(jobKey.current)}>
            <option value="">כל המערכת</option>
            {scopeMetadata?.boxes.map(box => <option key={box} value={box}>{scopeLabels[box] || box}</option>)}
          </select>
        </label>
        <small>{scopeBox ? `${selectedChecks.length} בדיקות נכללות בתחום ובתלויות שלו.` : "בחירת תחום כוללת גם את הבדיקות של הרכיבים התלויים בו."}</small>
      </section>
      <section className={styles.runPanel} aria-labelledby="run-panel-title"><div><Eye size={22} /><div><h2 id="run-panel-title">איזו בדיקה לבצע?</h2><p>{levelCopy[level].detail}</p></div></div><div className={styles.levels}>{(Object.keys(levelCopy) as RunLevel[]).map((value) => <button key={value} type="button" data-active={level === value} onClick={() => setLevel(value)} disabled={running || Boolean(activeRun) || jobRunning || Boolean(jobKey.current) || Boolean(scopeBox && !scopeMetadata?.scopes[scopeBox]?.[value]?.supported)}><strong>{levelCopy[value].title}</strong><small>{scopeBox ? scopeMetadata?.scopes[scopeBox]?.[value]?.checkIds.length || 0 : checksForLevel(data.checks, value).length} בדיקות</small></button>)}</div><div className={styles.actions}><button type="button" className={styles.run} onClick={() => void runNow()} disabled={running || Boolean(activeRun) || jobRunning} aria-busy={running || Boolean(activeRun) || jobRunning}>{running || activeRun || jobRunning ? <RefreshCw size={18} className={styles.spin} /> : <Play size={18} />} {running || activeRun || jobRunning ? "הבדיקה מתבצעת…" : "הרצת בדיקת איכות"}</button></div>{activeRun ? <div className={styles.progress} role="status"><span><i style={{ width: `${activeRun.totalChecks ? Math.round(processed / activeRun.totalChecks * 100) : 0}%` }} /></span><b>{activeCheck ? `הבדיקה שמתבצעת עכשיו: ${plainCheckDescription(activeCheck)}` : "מכינים את הבדיקה הראשונה..."}</b><small>{processed} הושלמו · {activeRun.passedCount || 0} עברו · {(activeRun.failedCount || 0) + (activeRun.blockedCount || 0)} נכשלו · {Math.max(0, (activeRun.totalChecks || selectedChecks.length) - processed)} נותרו · זמן שעבר: {Math.max(0, Math.round((clock - Date.parse(activeRun.startedAt)) / 1000))} שניות</small></div> : null}</section>
      <section className={styles.summary} aria-label="סיכום איכות"><article data-tone={active.length ? "danger" : "success"}><span>{active.length ? <AlertTriangle /> : <CheckCircle2 />}</span><div><strong>{active.length}</strong><small>אירועים פעילים</small></div></article><article><span><ShieldCheck /></span><div><strong>{data.checks.filter((check) => check.active).length}</strong><small>בדיקות פעילות</small></div></article><article><span><Clock3 /></span><div><strong>{data.runs[0] ? statusLabel[data.runs[0].status] || data.runs[0].status : "טרם רץ"}</strong><small>ריצה אחרונה, {dt(data.runs[0]?.finishedAt || null)}</small></div></article><article data-tone="notice"><span><WifiOff /></span><div><strong>{notificationLabel[data.notificationProvider.email] || data.notificationProvider.email}</strong><small>התראות מייל</small></div></article></section>

      <section className={styles.grid}><div className={styles.section}><div className={styles.sectionHead}><div><h2>ריצות אחרונות</h2><p>רואים איזה סוג בדיקה בוצע, מתי ומה הייתה התוצאה.</p></div></div><div className={styles.table}>{data.runs.map((run) => <div key={run.id}><span data-run={run.status}>{statusLabel[run.status] || run.status}</span><b>{runKind(run.triggerKind)}</b><small>{run.passedCount} עברו, {run.failedCount} נכשלו</small><time>{dt(run.startedAt)}</time><RunEvidence run={run} /></div>)}</div></div><div className={styles.section}><div className={styles.sectionHead}><div><h2>מה נבדק ומתי?</h2><p>הלו״ז האוטומטי נקבע לפי חומרת התקלה האפשרית, ואפשר לשנות אותו לכל בדיקה.</p></div></div><div className={styles.table}>{data.checks.map((check) => <div key={check.checkId}><b>{plainCheckDescription(check)}</b><small>{worldLabel[check.world] || check.world} · {check.viewport === "mobile" ? "נייד" : check.viewport === "desktop" ? "מחשב" : "שרת"}</small><label><span className="sr-only">תדירות הבדיקה</span><select value={check.cadenceMinutes} onChange={(event) => void changeCadence(check.checkId, Number(event.target.value))} disabled={Boolean(activeRun)}>{cadenceOptions.map((minutes) => <option key={minutes} value={minutes}>{cadenceLabel(minutes)}</option>)}</select></label><details><summary>מידע מקצועי</summary><p>{check.expected}</p><bdi dir="ltr">{check.checkId} · {check.route}</bdi></details></div>)}</div></div></section>
      <p className={styles.note}>{data.notificationProvider.email === "configured" ? "התראות פתיחה והתאוששות נשלחות פעם אחת לכל אירוע, עם מזהה משלוח שנשמר לבקרה." : "האירועים נשמרים ומוצגים כאן. מייל אינו מסומן כנשלח עד שספק, שולח ונמענים מאומתים מוגדרים במלואם."}</p>
    </details> : null}
  </main>;
}
