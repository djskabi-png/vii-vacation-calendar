"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Mail, Plus, X } from "lucide-react";
import type { NotificationKind, NotificationRecipients } from "../../lib/operations-notifications";
import styles from "./notification-recipients.module.css";

type Settings = { recipients: NotificationRecipients; version: number; providerConfigured: boolean;
  attempts: { kind: NotificationKind; status: string; createdAt: string }[] };
const categories = [
  { key: "booking", label: "הזמנות", description: "עותק פנימי על הזמנה או בקשת הזמנה חדשה." },
  { key: "review", label: "חוות דעת", description: "הודעה על חוות דעת חדשה שממתינה לבדיקה." },
] as const;
const statusLabels: Record<string, string> = {
  accepted: "ההודעה התקבלה אצל ספק המייל",
  failed: "ספק המייל דחה את השליחה",
  unknown: "תוצאת השליחה אינה ידועה",
  sending: "השליחה טרם אומתה",
  provider_missing: "חסרה הגדרה של ספק המייל",
};
const endpoint = "/api/admin/notification-recipients";

export default function NotificationRecipientsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<NotificationRecipients>({ booking: [], review: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const value: Settings = await response.json();
      setSettings(value);
      setDraft(value.recipients);
      setNotice("");
    } catch { setError("לא הצלחנו לטעון את הגדרות המייל. נסו שוב."); }
  }
  useEffect(() => { void load(); }, []);

  function update(kind: NotificationKind, next: string[]) {
    setDraft((current) => ({ ...current, [kind]: next }));
    setNotice("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: settings.version, recipients: draft }) });
      if (!response.ok) {
        setError(response.status === 409 ? "ההגדרות השתנו בחלון אחר. טענו את הגרסה העדכנית לפני שמירה נוספת."
          : response.status === 400 ? "בדקו שכל כתובות המייל שהוזנו תקינות."
            : "לא הצלחנו לאמת את השמירה. טענו את ההגדרות ובדקו מה נשמר.");
        return;
      }
      const saved = await response.json();
      setSettings({ ...settings, ...saved });
      setDraft(saved.recipients);
      setNotice("רשימות הנמענים נשמרו.");
    } catch { setError("לא הצלחנו לאמת את השמירה. טענו את ההגדרות ובדקו מה נשמר."); }
    finally { setBusy(false); }
  }

  return <section className={styles.page} dir="rtl">
    <header>
      <h1><Mail size={24} aria-hidden="true" /> נמעני מייל</h1>
      <p>בחרו מי יקבל הודעות תפעול מהאתר. אפשר להוסיף, לעדכן ולהסיר כתובות בכל רשימה.</p>
    </header>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!settings && (error ? <button type="button" onClick={load}>טעינה מחדש</button> : <p role="status">טוענים את ההגדרות…</p>)}
    {settings && <form onSubmit={save}>
      {!settings.providerConfigured && <p className={styles.error}>ספק המייל עדיין לא מוגדר. אפשר לשמור נמענים, והשליחה תתאפשר לאחר חיבור ספק המייל.</p>}
      <fieldset disabled={busy} className={styles.categories}>
        {categories.map(({ key, label, description }) => {
          const attempt = settings.attempts.find((item) => item.kind === key);
          return <section className={styles.category} key={key} aria-labelledby={`notification-${key}`}>
            <h2 id={`notification-${key}`}>{label}</h2>
            <p>{description}</p>
            {draft[key].map((email, index) => <div className={styles.row} key={index}>
              <input dir="ltr" type="email" required value={email} placeholder="name@example.com" maxLength={254}
                aria-label={`כתובת מייל ${index + 1} עבור ${label}`}
                onChange={(event) => update(key, draft[key].map((value, position) => position === index ? event.target.value : value))} />
              <button type="button" aria-label={`הסרת כתובת ${index + 1} מרשימת ${label}`}
                onClick={() => update(key, draft[key].filter((_, position) => position !== index))}><X size={16} aria-hidden="true" /></button>
            </div>)}
            {draft[key].length === 0 && <p>טרם הוגדרו נמענים.</p>}
            {draft[key].length < 20 && <button type="button" onClick={() => update(key, [...draft[key], ""])}><Plus size={16} aria-hidden="true" /> הוספת כתובת</button>}
            {attempt && <p className={styles.status}>{statusLabels[attempt.status]} · {new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" }).format(new Date(attempt.createdAt))}</p>}
          </section>;
        })}
      </fieldset>
      <div className={styles.actions}>
        <button className={styles.primary} type="submit" disabled={busy}>{busy ? "שומרים…" : "שמירת נמענים"}</button>
        {error && <button type="button" disabled={busy} onClick={load}>טעינה מחדש</button>}
        {notice && <span role="status">{notice}</span>}
      </div>
    </form>}
  </section>;
}
