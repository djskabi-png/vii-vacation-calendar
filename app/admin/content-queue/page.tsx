"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpLeft, CalendarDays, CheckCircle2, Filter, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import { ModernDateInput } from "../../components/modern-date-input";
import { contentQueueRangeError, filterContentQueue, type ContentQueueStatus } from "../../lib/admin-content-queue-filters";
import type { contentQueueItem } from "../../lib/admin-content-queue";
import { useAdminAccess, useAdminCanEdit } from "../admin-access-context";
import { adminRouteAllowed } from "../access-policy";
import styles from "./content-queue.module.css";

type Item = ReturnType<typeof contentQueueItem> & { status: ContentQueueStatus };
type PageKind = Item["pageKind"];
const names: Record<string, string> = { vacation: "נופש", events: "אירועים", hourly: "חדרים לפי שעה", spa: "ספא" };
const statuses = { pending: "ממתין לעריכה", draft: "טיוטה", review: "ממתין לאישור", scheduled: "מתוזמן" };
const validStatuses = new Set(["all", "pending", "draft", "review", "scheduled"]);
const validWorlds = new Set(["all", ...Object.keys(names)]);
const kindLabels: Record<PageKind, string> = { existing_enrichment: "עדכון עמוד קיים", new_proposal: "הקמת עמוד חדש" };
const validKinds = new Set(["all", ...Object.keys(kindLabels)]);
const israelDate = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", year: "numeric" });
const israelTime = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function WorkItem({ item, canEdit }: { item: Item; canEdit: boolean }) {
  const scheduledAt = item.status === "scheduled" && item.scheduledAt ? new Date(item.scheduledAt) : null;
  const hasSchedule = scheduledAt && Number.isFinite(scheduledAt.getTime());
  const action = item.status === "scheduled" ? "בדיקת תזמון" : item.missing.length ? "השלמת השדות" : "בדיקת הטיוטה";
  return <article className={styles.workItem}>
    <div className={styles.itemMain}>
      <div className={styles.itemMeta}><span data-status={item.status}>{statuses[item.status]}</span><small>{[kindLabels[item.pageKind], names[item.world] || item.world, item.location].filter(Boolean).join(" · ")}</small></div>
      <h3>{item.title}</h3>
      {item.publicPath ? <div className={styles.publicRoute}>
        <span>העמוד הציבורי הפעיל</span>
        <a href={item.publicPath} target="_blank" rel="noreferrer"><bdi dir="ltr">{item.publicPath}</bdi><ArrowUpLeft size={15} aria-hidden="true" /></a>
      </div> : <div className={styles.publicRoute}>
        <span>{hasSchedule ? "עמוד חדש מתוזמן לפרסום" : "עמוד חדש שטרם פורסם"}</span>
        {item.proposedPath ? <span>כתובת מתוכננת <bdi dir="ltr">{item.proposedPath}</bdi></span> : null}
      </div>}
      <details className={styles.demand}>
        <summary>{item.searches.toLocaleString("he-IL")} חיפושים ב־30 יום</summary>
        <p>{item.uniqueSessions.toLocaleString("he-IL")} מבקרים ייחודיים · {item.results.toLocaleString("he-IL")} תוצאות בחיפוש האחרון</p>
        {item.lastSeenAt ? <p>חיפוש אחרון <bdi>{israelDate.format(new Date(item.lastSeenAt))}</bdi></p> : null}
        {item.sourcePath ? <a href={item.sourcePath} target="_blank" rel="noreferrer">פתיחת החיפוש המקורי <ArrowUpLeft size={14} aria-hidden="true" /></a> : null}
      </details>
    </div>
    <div className={styles.todo}>
      {hasSchedule ? <><h4>מועד הפרסום</h4><p><bdi>{israelDate.format(scheduledAt)}</bdi> בשעה <bdi>{israelTime.format(scheduledAt)}</bdi> לפי שעון ישראל</p></> : null}
      {item.missing.length ? <><h4>מה חסר בטיוטה</h4><ul>{item.missing.map((check) => <li key={check.field}>{check.label} <small>{check.hint}</small></li>)}</ul></> : null}
      {!hasSchedule && !item.missing.length ? <><h4>הצעד הבא</h4><p>לבדוק את תוכן הטיוטה ואת הכתובת בלשונית הפרסום.</p></> : null}
      <a className={styles.editLink} href={item.editHref}>{canEdit ? action : "פתיחת פרטי הטיוטה"} <ArrowLeft size={16} aria-hidden="true" /></a>
    </div>
  </article>;
}

export default function ContentQueuePage() {
  const access = useAdminAccess();
  const canEdit = useAdminCanEdit();
  const params = useSearchParams();
  const [items, setItems] = useState<Item[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [forbidden, setForbidden] = useState(false);
  const [query, setQuery] = useState(() => params.get("q") || "");
  const [status, setStatus] = useState<"all" | ContentQueueStatus>(() => validStatuses.has(params.get("status") || "") ? params.get("status") as "all" | ContentQueueStatus : "all");
  const [world, setWorld] = useState(() => validWorlds.has(params.get("world") || "") ? params.get("world") || "all" : "all");
  const [kind, setKind] = useState<"all" | PageKind>(() => validKinds.has(params.get("kind") || "") ? params.get("kind") as "all" | PageKind : "all");
  const [from, setFrom] = useState(() => params.get("from") || ""); const [to, setTo] = useState(() => params.get("to") || "");
  const [minSearches, setMinSearches] = useState(() => params.get("minSearches") || ""); const [maxSearches, setMaxSearches] = useState(() => params.get("maxSearches") || "");
  const [sort, setSort] = useState(() => params.get("sort") || "priority");
  const load = useCallback(async () => { setLoading(true); setError(""); try { const response = await fetch("/api/admin/content-queue", { cache: "no-store" }); if (response.status === 403) { setForbidden(true); return; } if (!response.ok) throw new Error("תור התוכן אינו זמין כרגע."); setForbidden(false); setItems((await response.json() as { queue: Item[] }).queue); } catch (cause) { setError(cause instanceof Error ? cause.message : "שגיאת טעינה"); } finally { setLoading(false); } }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim()); if (status !== "all") next.set("status", status); if (world !== "all") next.set("world", world); if (kind !== "all") next.set("kind", kind);
    if (from) next.set("from", from); if (to) next.set("to", to); if (minSearches) next.set("minSearches", minSearches); if (maxSearches) next.set("maxSearches", maxSearches); if (sort !== "priority") next.set("sort", sort);
    window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next.toString()}` : ""}`);
  }, [query, status, world, kind, from, to, minSearches, maxSearches, sort]);
  const rangeError = contentQueueRangeError({ minSearches, maxSearches, from, to });
  const filtered = useMemo(() => {
    const result = filterContentQueue(items, { query, status, world, from, to, minSearches, maxSearches }, names).filter((item) => kind === "all" || item.pageKind === kind);
    return [...result].sort((a, b) => sort === "searches" ? b.searches - a.searches : sort === "recent" ? Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) : sort === "readiness" ? a.readiness - b.readiness : b.priority - a.priority);
  }, [items, status, world, kind, query, from, to, minSearches, maxSearches, sort]);
  const statusCounts = items.reduce<Partial<Record<ContentQueueStatus, number>>>((counts, item) => {
    counts[item.status] = (counts[item.status] || 0) + 1;
    return counts;
  }, {});
  const activeFilters = [query.trim(), status !== "all", world !== "all", kind !== "all", from, to, minSearches, maxSearches].filter(Boolean).length;
  const advancedFilterCount = [world !== "all", kind !== "all", from, to, minSearches, maxSearches, sort !== "priority"].filter(Boolean).length;
  const resetFilters = () => { setQuery(""); setStatus("all"); setWorld("all"); setKind("all"); setFrom(""); setTo(""); setMinSearches(""); setMaxSearches(""); setSort("priority"); };
  return <main className={styles.page} dir="rtl">
    <header className={styles.header}><div><h1>תור עמודי חיפוש</h1><p>טיוטות לעדכון עמודים קיימים והצעות לעמודים חדשים בעקבות חיפושי גולשים.</p></div><button type="button" onClick={() => void load()} disabled={loading} aria-label="רענון התור"><RefreshCw size={18} className={loading ? styles.spin : ""} /></button></header>
    <nav className={styles.workLinks} aria-label="כלי העבודה בניהול">
      <a href="/admin/search-pages?status=existing">עמודי חיפוש פעילים <ArrowLeft size={15} aria-hidden="true" /></a>
      {adminRouteAllowed(access, "/admin/quality") ? <a href="/admin/quality#quality-incidents">תקלות באתר <ArrowLeft size={15} aria-hidden="true" /></a> : null}
      {adminRouteAllowed(access, "/admin/redirects") ? <a href="/admin/redirects">כתובות והפניות <ArrowLeft size={15} aria-hidden="true" /></a> : null}
    </nav>
    <section className={styles.toolbar}><label><Search size={16} aria-hidden="true" /><input aria-label="חיפוש בתור לפי עמוד, כתובת, אזור או תחום" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="חיפוש לפי שם עמוד, כתובת או אזור" /></label><div><Filter size={15} aria-hidden="true" />{(["all", "pending", "draft", "review", "scheduled"] as const).map((value) => <button type="button" key={value} onClick={() => setStatus(value)} aria-pressed={status === value}>{value === "all" ? "הכול" : statuses[value]} <b>{value === "all" ? items.length : statusCounts[value] || 0}</b></button>)}</div></section>
    <details className={styles.advancedFilters} open={Boolean(advancedFilterCount) || undefined}>
      <summary><SlidersHorizontal size={17} aria-hidden="true" /><strong>סינון מתקדם</strong>{advancedFilterCount ? <span>{advancedFilterCount} פעילים</span> : null}</summary>
      {activeFilters ? <div className={styles.filterReset}><button type="button" onClick={resetFilters}><X size={14} aria-hidden="true" /> ניקוי הכול</button></div> : null}
      <div className={styles.filterGrid}><ModernDateInput label={<>חיפוש אחרון מתאריך</>} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /><ModernDateInput label={<>עד תאריך</>} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /><label><span>מינימום חיפושים</span><input type="number" inputMode="numeric" min="0" value={minSearches} onChange={(event) => setMinSearches(event.target.value)} placeholder="למשל 5" /></label><label><span>מקסימום חיפושים</span><input type="number" inputMode="numeric" min="0" value={maxSearches} onChange={(event) => setMaxSearches(event.target.value)} placeholder="ללא הגבלה" /></label><label><span>תחום</span><select value={world} onChange={(event) => setWorld(event.target.value)}><option value="all">כל התחומים</option>{Object.entries(names).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><span>סוג טיפול</span><select value={kind} onChange={(event) => setKind(event.target.value as "all" | PageKind)}><option value="all">כל סוגי הטיפול</option>{Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label><span>מיון</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">עדיפות לטיפול</option><option value="searches">הכי הרבה חיפושים</option><option value="recent">נראה לאחרונה</option><option value="readiness">הכי רחוק מפרסום</option></select></label></div>{rangeError ? <p className={styles.filterError} role="alert">{rangeError} המסנן הזה לא יופעל עד לתיקון הטווח.</p> : <p className={styles.filterHint}><CalendarDays size={14} /> התאריך מתייחס לפעם האחרונה שבה החיפוש נמדד, לפי שעון ישראל.</p>}
    </details>
    {forbidden ? <section className={styles.state}><h2>נדרשת הרשאת מנהל</h2><a href="/api/auth/google?returnTo=%2Fadmin%2Fcontent-queue">כניסה עם Google</a></section> : null}{error ? <section className={styles.state} role="alert"><h2>התור אינו זמין</h2><p>{error}</p><button type="button" onClick={() => void load()}>ניסיון חוזר</button></section> : null}{loading && !items.length ? <section className={styles.state} role="status"><RefreshCw className={styles.spin} /><p>טוענים אותות חיפוש...</p></section> : null}
    {!loading && !forbidden && !error ? <section className={styles.queue}>
      <header><h2>עמודים בתור</h2><p role="status">{filtered.length} מתוך {items.length}</p></header>
      {filtered.length ? <div className={styles.list}>{filtered.map((item) => <WorkItem key={item.id} item={item} canEdit={canEdit} />)}</div> : <div className={styles.empty}><CheckCircle2 size={34} aria-hidden="true" /><h3>{items.length ? "אין עמודים שמתאימים לסינון" : "אין עמודים שממתינים לטיפול"}</h3>{items.length ? <button type="button" onClick={resetFilters}>איפוס מסננים</button> : null}</div>}
    </section> : null}
  </main>;
}
