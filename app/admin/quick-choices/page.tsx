"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Pause, Pencil, Play, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { QuickChoiceIcon } from "../../components/quick-choice-icon";
import { builtInQuickDestination, parseQuickChoices, quickChoiceIcons, quickChoiceWorlds, type QuickChoice, type QuickChoiceList, type QuickChoiceLists, type QuickChoiceWorld } from "../../lib/quick-choices";
import { useAdminCanEdit } from "../admin-access-context";
import styles from "./quick-choices.module.css";

const worldNames = { vacation: "נופש", spa: "ספא", events: "אירועים", hourly: "חדרים לפי שעה" };
const iconNames = { nearby: "קרוב אליי", country: "ארץ", district: "אזור", area: "אזור משנה", city: "עיר", place: "מתחם", calendar: "יומן", star: "כוכב", link: "קישור" };
const stateNames = { active: "פעיל", paused: "מושהה", archived: "נמחק" };
const endpoint = "/api/admin/quick-choices";

export default function QuickChoicesPage() {
  const canEdit = useAdminCanEdit();
  const [world, setWorld] = useState<QuickChoiceWorld>("vacation");
  const [saved, setSaved] = useState<QuickChoiceLists | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<QuickChoiceWorld, QuickChoiceList>>>({});
  const [editing, setEditing] = useState<QuickChoice | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [request, setRequest] = useState(0);
  const [loadingError, setLoadingError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const labelInput = useRef<HTMLInputElement>(null);
  const rows = drafts[world]?.choices ?? saved?.[world].choices ?? [];
  const shown = rows.filter(row => row.state !== "archived");
  const archived = rows.filter(row => row.state === "archived");
  const controlsLocked = saving || conflict || Boolean(editing);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("load_failed");
      const data: { worlds: QuickChoiceLists } = await response.json();
      setSaved(data.worlds);
      setLoadingError(false);
    }).catch(() => { if (!controller.signal.aborted) setLoadingError(true); });
    return () => controller.abort();
  }, [request]);

  function updateRows(choices: QuickChoice[]) {
    if (!saved) return;
    setDrafts(current => ({ ...current, [world]: { revision: current[world]?.revision ?? saved[world].revision, choices } }));
    setNotice("");
    if (!conflict) setError("");
  }

  function replace(row: QuickChoice) {
    updateRows(rows.some(choice => choice.id === row.id) ? rows.map(choice => choice.id === row.id ? row : choice) : [...rows, row]);
  }

  function openEditor(row: QuickChoice) {
    setEditing(row);
    setRemoved(null);
    if (!conflict) setError("");
    window.requestAnimationFrame(() => labelInput.current?.focus());
  }

  function applyEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = editing && parseQuickChoices([editing]);
    if (!normalized) {
      setError("בדקו את הטקסט ואת הקישור. לבחירה חדשה צריך להזין קישור תקין.");
      return;
    }
    replace(normalized[0]);
    setEditing(null);
  }

  function move(id: string, offset: number) {
    const from = shown.findIndex(row => row.id === id);
    const other = shown[from + offset];
    if (!other) return;
    const next = [...rows];
    const a = rows.findIndex(row => row.id === id);
    const b = rows.findIndex(row => row.id === other.id);
    [next[a], next[b]] = [next[b], next[a]];
    updateRows(next);
  }

  async function save() {
    const draft = drafts[world];
    if (!saved || !draft || saving || !canEdit || conflict) return;
    const currentWorld = world;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ world: currentWorld, ...draft }) });
      if (response.status === 409) {
        setConflict(true);
        setError("הרשימה השתנתה מאז שפתחת אותה. טענו את הרשימה שנשמרה לפני ביצוע השינויים מחדש.");
        return;
      }
      if (!response.ok) throw new Error("save_failed");
      const list: QuickChoiceList = await response.json();
      setSaved(current => current && ({ ...current, [currentWorld]: list }));
      setDrafts(current => ({ ...current, [currentWorld]: undefined }));
      setNotice("הרשימה נשמרה");
    } catch {
      setError("הרשימה לא נשמרה. השינויים נשארו פתוחים, ואפשר לנסות שוב.");
    } finally {
      setSaving(false);
    }
  }

  const selected = editing && (editing.id === "nearby" || builtInQuickDestination(editing.id));
  return <main className={styles.page} dir="rtl">
    <header className={styles.heading}>
      <div><h1>בחירה מהירה</h1><p>ניהול היעדים וקיצורי הדרך שמופיעים בפתיחת החיפוש.</p></div>
      {canEdit && saved && <button className={styles.primary} type="button" onClick={() => openEditor({ id: "choice-" + crypto.randomUUID(), label: "", href: "", icon: "link", state: "active" })} disabled={controlsLocked}>
        <Plus size={18} aria-hidden="true" /> הוספת בחירה
      </button>}
    </header>
    {loadingError ? <div className={styles.message} role="alert">לא הצלחנו לטעון את הרשימות. <button className={styles.button} type="button" onClick={() => { setLoadingError(false); setRequest(value => value + 1); }}>ניסיון חוזר</button></div>
    : !saved ? <p role="status" className={styles.message}>טוענים את הרשימות…</p> : <>
      <div className={styles.worlds} role="group" aria-label="עולם">
        {quickChoiceWorlds.map(value => <button className={styles.world} type="button" key={value} aria-pressed={world === value} disabled={controlsLocked} onClick={() => {
          setWorld(value); setError(""); setNotice(""); setRemoved(null);
        }}>{worldNames[value]}{drafts[value] && <span className={styles.dirtyDot} aria-label="עם שינויים שלא נשמרו" />}</button>)}
      </div>
      <section className={styles.card} aria-label={worldNames[world]}>
        <header className={styles.listHeader}><h2>{worldNames[world]}</h2><span>{shown.filter(row => row.state === "active").length} בחירות פעילות</span></header>
        {editing && <form className={styles.editor} onSubmit={applyEdit}>
          <h3>{rows.some(row => row.id === editing.id) ? "עריכת בחירה" : "בחירה חדשה"}</h3>
          <label>טקסט לתצוגה<input ref={labelInput} required maxLength={80} value={editing.label} onChange={event => setEditing({ ...editing, label: event.target.value })} /></label>
          <label>קישור<input dir="ltr" required={!selected} maxLength={500} placeholder={selected ? "בחירה בחיפוש כברירת מחדל" : "/vacations/north"} value={editing.href} onChange={event => setEditing({ ...editing, href: event.target.value })} /></label>
          <div className={styles.iconField}><label><span id="quick-choice-icon-label">אייקון</span><select aria-labelledby="quick-choice-icon-label" value={editing.icon} onChange={event => setEditing({ ...editing, icon: event.target.value as QuickChoice["icon"] })}>
            {quickChoiceIcons.map(icon => <option key={icon} value={icon}>{iconNames[icon]}</option>)}
          </select></label><span className={styles.glyph}><QuickChoiceIcon name={editing.icon} /></span></div>
          {selected && <p className={styles.help}>{editing.id === "nearby" ? "שדה ריק משאיר את חיפוש המיקום." : "שדה ריק שומר את הבחירה ביעד " + builtInQuickDestination(editing.id) + " וממשיך לשלב הבא בחיפוש."}</p>}
          <div className={styles.actions}><button className={styles.primary} type="submit">עדכון בחירה</button><button className={styles.button} type="button" onClick={() => { setEditing(null); setError(""); }}>ביטול</button></div>
        </form>}
        {!shown.length && <p className={styles.empty}>אין בחירות ברשימה הזאת.</p>}
        <ul className={styles.rows}>{shown.map((row, index) => <li className={styles.row} key={row.id}>
          <span className={styles.glyph}><QuickChoiceIcon name={row.icon} /></span>
          <div className={styles.rowText}><strong>{row.label}</strong>{row.href && <small dir="ltr" title={row.href}>{row.href}</small>}</div>
          <span className={styles.state} data-active={row.state === "active"}>{stateNames[row.state]}</span>
          {canEdit && <div className={styles.rowActions}>
            <button className={styles.iconButton} type="button" aria-label={"הזזה למעלה · " + row.label} title="הזזה למעלה" disabled={controlsLocked || index === 0} onClick={() => move(row.id, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
            <button className={styles.iconButton} type="button" aria-label={"הזזה למטה · " + row.label} title="הזזה למטה" disabled={controlsLocked || index === shown.length - 1} onClick={() => move(row.id, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
            <button className={styles.iconButton} type="button" aria-label={"עריכה · " + row.label} title="עריכה" disabled={controlsLocked} onClick={() => openEditor(row)}><Pencil size={16} aria-hidden="true" /></button>
            <button className={styles.iconButton} type="button" aria-label={(row.state === "active" ? "השהיה" : "הפעלה") + " · " + row.label} title={row.state === "active" ? "השהיה" : "הפעלה"} disabled={controlsLocked} onClick={() => replace({ ...row, state: row.state === "active" ? "paused" : "active" })}>
              {row.state === "active" ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </button>
            <button className={styles.iconButton} type="button" aria-label={"מחיקה · " + row.label} title="מחיקה" disabled={controlsLocked} onClick={() => setRemoved(row.id)}><Trash2 size={16} aria-hidden="true" /></button>
          </div>}
          {removed === row.id && <div className={styles.confirm}><span>להסיר את ״{row.label}״?</span><button className={styles.danger} type="button" onClick={() => { replace({ ...row, state: "archived" }); setRemoved(null); }}>הסרה</button><button className={styles.button} type="button" onClick={() => setRemoved(null)}>ביטול</button></div>}
        </li>)}</ul>
        {archived.length > 0 && <details className={styles.archived}><summary>בחירות שנמחקו ({archived.length})</summary><ul className={styles.rows}>
          {archived.map(row => <li key={row.id}><span>{row.label}</span>{canEdit && <button type="button" className={styles.button} disabled={controlsLocked} onClick={() => replace({ ...row, state: "paused" })}><RotateCcw size={15} aria-hidden="true" /> שחזור</button>}</li>)}
        </ul></details>}
        {canEdit && <footer className={styles.footer}>
          {notice && <span role="status">{notice}</span>}
          {drafts[world] && !notice && <span>יש שינויים שלא נשמרו</span>}
          <button type="button" className={styles.primary} disabled={controlsLocked || !drafts[world] || Boolean(removed)} onClick={() => void save()}><Save size={17} aria-hidden="true" /> {saving ? "שומרים…" : "שמירת הרשימה"}</button>
        </footer>}
      </section>
    </>}
    {error && <div role="alert" className={styles.error}>{error}{conflict && <button type="button" className={styles.button} onClick={() => {
      setDrafts(current => ({ ...current, [world]: undefined })); setEditing(null); setRemoved(null); setConflict(false); setError(""); setRequest(value => value + 1);
    }}>טעינת הרשימה שנשמרה</button>}</div>}
  </main>;
}
