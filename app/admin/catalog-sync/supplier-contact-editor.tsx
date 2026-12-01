"use client";

import { useState, type FormEvent } from "react";
import { announceContactVisibilityChange, contactChannels, type ContactChannel, type ContactOverride } from "../../lib/contact-visibility";
import { controllableWorlds, type ControllableWorld } from "../../lib/world-availability";
import { contactChannelLabels, contactWorldLabels } from "../contact-visibility-labels";

type Target = { world: ControllableWorld; placeId: string };
type Settings = { defaults: ContactOverride; override: ContactOverride };

export function SupplierContactEditor({ canEdit }: { canEdit: boolean }) {
  const [world, setWorld] = useState<ControllableWorld>("hourly");
  const [placeId, setPlaceId] = useState("");
  const [record, setRecord] = useState<{ target: Target; settings: Settings }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = { world, placeId: placeId.trim() };
    setRecord(undefined); setError(""); setNotice(""); setBusy(true);
    try {
      const response = await fetch(`/api/admin/contact-overrides?${new URLSearchParams(target)}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setRecord({ target, settings: await response.json() as Settings });
    } catch { setError("לא ניתן לטעון את הגדרות הקשר. בדקו את המזהה ונסו שוב."); }
    finally { setBusy(false); }
  }

  async function update(channel: ContactChannel, selection: string) {
    if (!record || !canEdit || busy) return;
    const { target } = record;
    const visible = selection === "inherit" ? null : selection === "show";
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/contact-overrides", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, channel, visible }),
      });
      if (!response.ok) throw new Error();
      setRecord({ target, settings: await response.json() as Settings });
      announceContactVisibilityChange();
      setNotice("השינוי נשמר");
    } catch { setError("השינוי לא נשמר. נסו שוב."); }
    finally { setBusy(false); }
  }

  return <section id="supplier-contact-visibility" style={{ padding: 18, marginBlock: 20, border: "1px solid #d4e4e6", borderRadius: 16, background: "#fff" }}>
    <h2>תצוגת פרטי קשר של ספק</h2>
    <p>בחרו עולם והזינו את מזהה הספק. תוכלו לקבוע בנפרד אם להציג טלפון ווואטסאפ.</p>
    <form onSubmit={load}>
      <fieldset disabled={busy} style={{ display: "flex", alignItems: "end", flexWrap: "wrap", gap: 12, padding: 0, border: 0 }}>
        <label style={{ display: "grid", gap: 4 }}>עולם
          <select value={world} onChange={event => { setWorld(event.target.value as ControllableWorld); setRecord(undefined); setNotice(""); }}>
            {controllableWorlds.map(value => <option key={value} value={value}>{contactWorldLabels[value]}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4 }}>מזהה ספק
          <input required dir="ltr" value={placeId} maxLength={96} pattern="[a-zA-Z0-9][a-zA-Z0-9\-]*" placeholder="2712" onChange={event => { setPlaceId(event.target.value); setRecord(undefined); setNotice(""); }} />
        </label>
        <button type="submit">טעינת הגדרות</button>
      </fieldset>
    </form>
    {error ? <p role="alert">{error}</p> : null}
    {busy ? <p role="status">טוענים את ההגדרות...</p> : notice ? <p role="status">{notice}</p> : null}
    {record ? <div role="group" aria-label="חריגי ספק" style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 12 }}>
      {contactChannels.map(channel => {
        const current = record.settings.override[channel];
        const inherited = record.settings.defaults[channel] === false ? "מוסתר" : "מוצג";
        return <label key={channel} style={{ display: "grid", gap: 4 }}>{contactChannelLabels[channel]}
          <select disabled={!canEdit || busy} value={current === undefined ? "inherit" : current ? "show" : "hide"} onChange={event => void update(channel, event.target.value)}>
            <option value="inherit">לפי הגדרת העולם ({inherited})</option>
            <option value="show">להציג תמיד</option>
            <option value="hide">להסתיר תמיד</option>
          </select>
        </label>;
      })}
    </div> : null}
  </section>;
}
