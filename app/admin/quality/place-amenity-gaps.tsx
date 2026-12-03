import { useEffect, useState } from "react";
import type { PlaceAmenityGap, PlaceAmenityGapView, PlaceAmenityWorld, readPlaceAmenityGaps } from "../../lib/place-amenity-gaps";
import styles from "./quality.module.css";
import PlaceAmenityParity from "./place-amenity-parity";

const worldLabels: Record<PlaceAmenityWorld, string> = {
  vacations: "נופש",
  events: "אירועים",
  rooms: "חדרים לפי שעה",
  spa: "ספא",
};
const placePaths: Record<PlaceAmenityWorld, (id: number) => string> = {
  vacations: id => `/business?id=vacation-${id}#features`,
  events: id => `/events/place/event-${id}`,
  rooms: id => `/discover/place/hourly-${id}`,
  spa: id => `/discover/place/spa-${id}`,
};

type Result = Awaited<ReturnType<typeof readPlaceAmenityGaps>>;
type Filters = { world: string; term: string; offset: number; view: PlaceAmenityGapView };

function Gap({ place }: { place: PlaceAmenityGap }) {
  return <li>
    <h3>{place.name || "מקום ללא שם"}</h3>
    <p>{worldLabels[place.world]} · מספר מקום <bdi>{place.supplierId}</bdi></p>
    {place.evidence ? <p>מתקן המתחם שמופיע במקור: {place.evidence.facility}. <a href={place.evidence.href}>פתיחת המקור</a></p> : null}
    <a href={placePaths[place.world](place.supplierId)}>פתיחת דף המקום</a>
  </li>;
}

export default function PlaceAmenityGaps() {
  const [draft, setDraft] = useState("");
  const [world, setWorld] = useState("");
  const [filters, setFilters] = useState<Filters | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const nextOffset = result?.nextOffset ?? null;
  const view = filters?.view ?? "confirmed";

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const initialTerm = (query.get("supplierId") || "").slice(0, 80);
    const queryWorld = query.get("world") || "";
    const initialWorld = Object.hasOwn(worldLabels, queryWorld) ? queryWorld : "";
    setDraft(initialTerm);
    setWorld(initialWorld);
    setFilters({ world: initialWorld, term: initialTerm, offset: 0, view: query.get("view") === "unverified" ? "unverified" : "confirmed" });
  }, []);

  useEffect(() => {
    if (!filters) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ placeAmenityGaps: "1", view: filters.view, offset: String(filters.offset) });
    if (filters.world) query.set("world", filters.world);
    if (filters.term) query.set("q", filters.term);
    setResult(null);
    setFailed(false);
    void fetch(`/api/admin/quality?${query}`, {
      cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    }).then(async response => {
      if (!response.ok) throw new Error("place_amenity_gaps_unavailable");
      const data: Result = await response.json();
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [filters]);

  return <section id="place-amenity-gaps" className={`${styles.section} ${styles.unitGaps}`} aria-labelledby="place-amenity-gaps-title">
    <h2 id="place-amenity-gaps-title">מאפייני מתחם</h2>
    <PlaceAmenityParity />
    <h3>בדיקה מול אתרי המקור</h3>
    <p>פער מאומת מופיע כשיש תיעוד של מתקן משותף, אבל רשימת מתקני המתחם בדף ריקה.</p>
    <form onSubmit={event => {
      event.preventDefault();
      setFilters({ world, term: draft.trim(), offset: 0, view });
    }}>
      <label htmlFor="place-gap-world">תחום</label>
      <select id="place-gap-world" value={world} onChange={event => setWorld(event.target.value)}>
        <option value="">כל התחומים</option>
        {Object.entries(worldLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <label htmlFor="place-gap-term">שם או מספר מקום</label>
      <input id="place-gap-term" className={styles.placeGapSearch} dir="auto" value={draft} maxLength={80}
        onChange={event => setDraft(event.target.value)} />
      <button type="submit">סינון רשימה</button>
    </form>
    {failed ? <p role="alert">לא הצלחנו לטעון את רשימת החוסרים. <button type="button"
      onClick={() => setFilters(current => current && { ...current })}>ניסיון חוזר</button></p> : null}
    {!result && !failed ? <p role="status">טוענים את רשימת החוסרים…</p> : null}
    {result?.unavailableWorlds.length ? <p role="status">לא ניתן לבדוק כרגע: {result.unavailableWorlds.map(key => worldLabels[key]).join(", ")}.</p> : null}
    {result ? <>
      <p className={result.confirmed ? styles.placeGapNotice : undefined} role="status">
        פערים מאומתים: {result.confirmed.toLocaleString("he-IL")} · מקומות שנסרקו: {result.checked.toLocaleString("he-IL")}
      </p>
      {result.unverified || view === "unverified" ? <p><button type="button"
        onClick={() => setFilters(current => current && { ...current, offset: 0, view: view === "confirmed" ? "unverified" : "confirmed" })}>
        {view === "confirmed" ? `הצגת מקומות בלי מספיק מידע (${result.unverified.toLocaleString("he-IL")})` : "חזרה לפערים המאומתים"}
      </button></p> : null}
      {view === "unverified" ? <p>אין מידע שמאשר כי אמורה להופיע בדף רשימת מתקנים משותפים. ייתכן שיש מאפיינים ליחידות או לחבילות.</p> : null}
    </> : null}
    {result?.rows.length ? <>
      <ul className={styles.unitGapList}>{result.rows.map(place => <Gap key={`${place.world}-${place.supplierId}`} place={place} />)}</ul>
    </> : result && !result.unavailableWorlds.length ? <p role="status">
      {view === "confirmed" ? "אין פערים מאומתים להצגה לפי הסינון הזה." : "אין מקומות להצגה לפי הסינון הזה."}
    </p> : null}
    {result && filters && (filters.offset > 0 || nextOffset !== null) ? <div className={styles.unitGapPagination}>
      {filters.offset > 0 ? <button type="button" onClick={() => setFilters({ ...filters, offset: Math.max(0, filters.offset - 20) })}>הקודם</button> : null}
      {nextOffset !== null ? <button type="button" onClick={() => setFilters({ ...filters, offset: nextOffset })}>מקומות נוספים</button> : null}
    </div> : null}
  </section>;
}
