import { useEffect, useState, type FormEvent } from "react";
import type { UnitGapWorld, VacationUnitGap } from "../../lib/vacation-unit-gaps.ts";
import styles from "./quality.module.css";

type Result = { rows: VacationUnitGap[]; nextOffset: number | null };
type CatalogSelection = { supplierId: string; offset: number; world: UnitGapWorld };

const worlds = { vacations: "נופש", rooms: "חדרים לפי שעה", events: "אירועים" } as const;

export default function VacationUnitGaps() {
  const [draft, setDraft] = useState("");
  const [request, setRequest] = useState<CatalogSelection | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [failure, setFailure] = useState(false);

  useEffect(() => {
    function readSelection() {
      const query = new URLSearchParams(window.location.search);
      const supplierId = query.get("supplierId") || "";
      const selection = /^[1-9]\d{0,9}$/.test(supplierId) ? supplierId : "";
      const requestedWorld = query.get("world");
      const world = requestedWorld === "rooms" || requestedWorld === "events" ? requestedWorld : "vacations";
      setDraft(selection);
      setRequest(current => current?.supplierId === selection && current.world === world ? current : { supplierId: selection, world, offset: 0 });
    }
    readSelection();
    window.addEventListener("popstate", readSelection);
    return () => window.removeEventListener("popstate", readSelection);
  }, []);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ unitGaps: "1", offset: String(request.offset), world: request.world });
    if (request.supplierId) query.set("supplierId", request.supplierId);
    setResult(null);
    setFailure(false);
    void (async () => {
      try {
        const response = await fetch(`/api/admin/quality?${query}`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok) throw new Error("unit_gaps_unavailable");
        const data: Result = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setFailure(true);
      }
    })();
    return () => controller.abort();
  }, [request]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    selectCatalog(draft.trim(), request?.world ?? "vacations");
  }

  function selectCatalog(supplierId: string, world: UnitGapWorld) {
    const url = new URL(window.location.href);
    if (supplierId) url.searchParams.set("supplierId", supplierId);
    else url.searchParams.delete("supplierId");
    if (world !== "vacations") url.searchParams.set("world", world);
    else url.searchParams.delete("world");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
    setDraft(supplierId);
    setRequest({ supplierId, offset: 0, world });
  }

  const world = request?.world ?? "vacations";

  return <section id="vacation-unit-gaps" className={`${styles.section} ${styles.unitGaps}`} aria-labelledby="vacation-unit-gaps-title">
    <h2 id="vacation-unit-gaps-title">חוסרים בקטלוג</h2>
    <p>הצוות משלים את הפרטים בכרטיס היחידה אצל הספק. אחרי שהקטלוג מסתנכרן, פריטים שהושלמו יורדים מהרשימה.</p>
    <div className={styles.gapWorlds} role="group" aria-label="קטלוג לבדיקה">
      {(Object.keys(worlds) as UnitGapWorld[]).map(key =>
        <button key={key} type="button" aria-pressed={key === world} onClick={() => selectCatalog("", key)}>{worlds[key]}</button>)}
    </div>
    <form onSubmit={search}>
      <label htmlFor="unit-gap-supplier">מספר מקום אצל הספק</label>
      <input id="unit-gap-supplier" type="text" inputMode="numeric" pattern="[1-9][0-9]{0,9}" maxLength={10}
        value={draft} onChange={(event) => setDraft(event.target.value)} />
      <button type="submit">סינון לפי מקום</button>
      {request?.supplierId ? <button type="button" onClick={() => selectCatalog("", request.world)}>הצגת כל המקומות</button> : null}
    </form>
    {failure ? <p role="alert">לא הצלחנו לטעון את חוסרי הקטלוג. <button type="button" onClick={() => request && setRequest({ ...request })}>ניסיון חוזר</button></p> : null}
    {!result && !failure ? <p role="status">טוענים את חוסרי הקטלוג…</p> : null}
    {result?.rows.length ? <ul className={styles.unitGapList}>
      {result.rows.map((gap) => <li key={`${gap.supplierId}-${gap.unitId}`}>
        <h3>{gap.unitName} · {gap.placeName}</h3>
        <p>מספר מקום <bdi>{gap.supplierId}</bdi> · מספר יחידה <bdi>{gap.unitId}</bdi></p>
        <ul>
          {gap.missingPhotos ? <li><strong>תמונות היחידה חסרות.</strong> לשייך גלריה לכרטיס היחידה אצל הספק.</li> : null}
          {gap.missingSleeping ? <li><strong>סידור השינה חסר.</strong> להזין בכרטיס היחידה את מספר חדרי השינה וסוגי המיטות.</li> : null}
          {gap.missingAmenities ? <li><strong>מאפייני היחידה חסרים בקטלוג.</strong> לבדוק את כרטיס היחידה אצל הספק ואת הסנכרון שלו.</li> : null}
        </ul>
        <div className={styles.gapLinks}>
          <a href={world === "rooms" ? `/discover/place/hourly-${gap.supplierId}?roomID=${gap.unitId}`
            : world === "events" ? `/events/place/event-${gap.supplierId}`
              : `/business?id=vacation-${gap.supplierId}&roomID=${gap.unitId}`}>פתיחת דף המקום באתר</a>
          <a href="/admin/catalog-sync">ניהול קטלוגים וספקים</a>
        </div>
      </li>)}
    </ul> : result ? <p role="status">{request?.offset || result.nextOffset !== null ? "אין חוסרים בתוצאות בעמוד זה." : "לא נמצאו חוסרים ברשימה שבחרתם."}</p> : null}
    {result && request && (request.offset > 0 || result.nextOffset !== null) ? <div className={styles.unitGapPagination}>
      {request.offset > 0 ? <button type="button" onClick={() => setRequest({ ...request, offset: Math.max(0, request.offset - 20) })}>הקודם</button> : null}
      {result.nextOffset !== null ? <button type="button" onClick={() => setRequest({ ...request, offset: result.nextOffset! })}>הבא</button> : null}
    </div> : null}
  </section>;
}
