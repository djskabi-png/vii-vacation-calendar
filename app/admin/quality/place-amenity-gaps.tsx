import { useEffect, useState } from "react";
import type { PlaceAmenityGap, PlaceAmenityWorld, readPlaceAmenityGaps } from "../../lib/place-amenity-gaps";
import styles from "./quality.module.css";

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
type Filters = { world: string; term: string; offset: number };

function Gap({ place }: { place: PlaceAmenityGap }) {
  return <li>
    <h3>{place.name || "מקום ללא שם"}</h3>
    <p>{worldLabels[place.world]} · מספר מקום <bdi>{place.supplierId}</bdi></p>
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

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const initialTerm = (query.get("supplierId") || "").slice(0, 80);
    const queryWorld = query.get("world") || "";
    const initialWorld = Object.hasOwn(worldLabels, queryWorld) ? queryWorld : "";
    setDraft(initialTerm);
    setWorld(initialWorld);
    setFilters({ world: initialWorld, term: initialTerm, offset: 0 });
  }, []);

  useEffect(() => {
    if (!filters) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ placeAmenityGaps: "1", offset: String(filters.offset) });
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
    <h2 id="place-amenity-gaps-title">מקומות בלי מאפייני מתחם</h2>
    <p>המקומות שברשימה דורשים בדיקה. לא נמצאה עבורם רשימת מתקני מתחם בנתונים הזמינים לתצוגה. פתחו את דף המקום כדי לראות מה מוצג לגולשים.</p>
    <form onSubmit={event => {
      event.preventDefault();
      setFilters({ world, term: draft.trim(), offset: 0 });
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
    {result && result.total > 0 ? <p className={styles.placeGapNotice} role="status">
      {result.total.toLocaleString("he-IL")} מתוך {result.checked.toLocaleString("he-IL")} מקומות דורשים בדיקה.
    </p> : null}
    {result?.rows.length ? <>
      <ul className={styles.unitGapList}>{result.rows.map(place => <Gap key={`${place.world}-${place.supplierId}`} place={place} />)}</ul>
    </> : result && !result.unavailableWorlds.length ? <p role="status">
      {result.total ? "לא נמצאו חוסרים בעמוד זה." : "לא נמצאו חוסרים לפי הסינון הזה."}
    </p> : null}
    {result && filters && (filters.offset > 0 || nextOffset !== null) ? <div className={styles.unitGapPagination}>
      {filters.offset > 0 ? <button type="button" onClick={() => setFilters({ ...filters, offset: Math.max(0, filters.offset - 20) })}>הקודם</button> : null}
      {nextOffset !== null ? <button type="button" onClick={() => setFilters({ ...filters, offset: nextOffset })}>מקומות נוספים</button> : null}
    </div> : null}
  </section>;
}
