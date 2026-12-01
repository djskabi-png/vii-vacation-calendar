"use client";

import { useEffect, useState } from "react";
import { controllableWorlds, type ControllableWorld, type WorldAvailability } from "../../lib/world-availability";
import { announceContactVisibilityChange, contactChannels, type ContactChannel, emptyContactVisibility, type ContactVisibility, worldAvailabilityStorageKey } from "../../lib/contact-visibility";
import { contactChannelLabels, contactWorldLabels as labels } from "../contact-visibility-labels";
import { useAdminCanEdit } from "../admin-access-context";
import Link from "next/link";

export default function WorldsControlPage() {
  const [worlds, setWorlds] = useState<WorldAvailability | null>(null);
  const [contacts, setContacts] = useState(emptyContactVisibility);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState("");
  const canEdit = useAdminCanEdit();
  useEffect(() => { void fetch("/api/admin/worlds", { cache: "no-store" }).then(async (response) => {
    if (!response.ok) throw new Error("לא ניתן לטעון את מצב העולמות");
    const result = await response.json() as { worlds: WorldAvailability; contacts: ContactVisibility };
    setWorlds(result.worlds);
    setContacts(result.contacts);
  }).catch((cause) => setError(cause instanceof Error ? cause.message : "שגיאת טעינה")); }, []);
  async function toggle(world: ControllableWorld, channel?: ContactChannel) {
    if (!worlds) return;
    setSaving(world); setError(""); setNotice("");
    try {
      const update = channel ? { channel, visible: contacts.worlds[world]?.[channel] === false } : { enabled: !worlds[world] };
      const response = await fetch("/api/admin/worlds", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ world, ...update }) });
      if (!response.ok) throw new Error("השינוי לא נשמר");
      const next = await response.json() as { worlds?: WorldAvailability; contacts?: ContactVisibility };
      if (next.worlds) {
        setWorlds(next.worlds);
        window.dispatchEvent(new CustomEvent("vii-world-availability", { detail: next.worlds }));
        localStorage.setItem(worldAvailabilityStorageKey, String(Date.now()));
      }
      if (next.contacts) {
        setContacts(next.contacts);
        announceContactVisibilityChange();
      }
      setNotice("השינוי נשמר");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "השינוי לא נשמר"); }
    finally { setSaving(""); }
  }
  return <main dir="rtl" style={{ maxWidth: 1050, margin: "0 auto", padding: "34px 22px" }}><header><span>בקרת השקה</span><h1>הפעלת עולמות באתר</h1><p>כיבוי עולם מסיר אותו מהניווט, מהפוטר ומבורר העולמות, וחוסם כניסה לעמודי העולם. הפעלה מחזירה אותו לאותם מוקדים.</p></header>
    {error ? <p role="alert">{error}</p> : null}
    <p>ברירת המחדל לכל ערוץ חלה על הספקים בעולם. חריג ידני גובר עליה. <Link href="/admin/catalog-sync#supplier-contact-visibility">עריכת חריגים לספקים</Link></p>
    {notice ? <p role="status">{notice}</p> : null}
    {!worlds ? error ? null : <p role="status">טוענים...</p> : <section style={{ display: "grid", gap: 12, marginTop: 24 }}>
      {controllableWorlds.map((world) => <article key={world} style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "space-between", alignItems: "center", padding: 18, border: "1px solid #d4e4e6", borderRadius: 16, background: "#fff" }}>
        <div><strong>{labels[world]}</strong><p style={{ margin: "4px 0 0" }}>{worlds[world] ? "פעיל ומוצג באתר" : "כבוי ומוסתר מהאתר"}</p></div>
        <div role="group" aria-label={`ערוצי קשר בעולם ${labels[world]}`} style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {contactChannels.map(channel => <label key={channel}>
            <input type="checkbox" checked={contacts.worlds[world]?.[channel] !== false} onChange={() => void toggle(world, channel)} disabled={!canEdit || Boolean(saving)} />
            {contactChannelLabels[channel]}
          </label>)}
        </div>
        <button type="button" onClick={() => void toggle(world)} disabled={!canEdit || Boolean(saving)} aria-pressed={worlds[world]}>{saving === world ? "שומר..." : worlds[world] ? "כיבוי העולם" : "הפעלת העולם"}</button>
      </article>)}
    </section>}
  </main>;
}
