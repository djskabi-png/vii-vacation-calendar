import { publishedSupplierIds, runtimeCatalogDatabase } from "../../../lib/published-supplier-ids.ts";
import { enrichStayCalendarPrices, stayCalendarContractVariants, SupplierCalendarError, supplierStayCalendar, STAY_CALENDAR_STREAM_TYPE, streamStayCalendar, verifiedShortStayMinimum, type StayCalendar } from "../../../lib/vii-stay-calendar.ts";
import { supplierToken } from "../../../lib/vii-supplier-token";
import { cachedDiscovery } from "../../../lib/discovery-offer-cache.ts";
import { daysBetween, validDate } from "../../../lib/vii-live-search.ts";
import { getRequestExecutionContext } from "vinext/shims/request-context";
import { readSupplierCatalogSelectedSummaries } from "../../../lib/supplier-catalog-store.ts";
import { clearCalendarObservation, recordCalendarObservation, stayCalendarPhoneOnly } from "../../../lib/stay-calendar-operations.ts";

const headers = { "Cache-Control": "no-store" };
type CalendarFailure = { diagnostic: string; phoneOnly: boolean };
type CalendarResult = { calendar: StayCalendar } | CalendarFailure;
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("mode");
  if ((mode !== null && mode !== "progressive" && mode !== "minimum") || [...params.keys()].some((key) => !["siteID", "from", "till", "guests", "mode"].includes(key) || params.getAll(key).length !== 1)) return Response.json({ error: "invalid_calendar" }, { status: 400, headers });
  const started = performance.now();
  let admissionMs: number | undefined;
  const timing = () => admissionMs === undefined
    ? `vii-calendar-admission;dur=${Math.round(performance.now() - started)}`
    : `vii-calendar-admission;dur=${admissionMs}, vii-calendar-supplier;dur=${Math.max(0, Math.round(performance.now() - started) - admissionMs)}`;
  try {
    const guests = Number(params.get("guests") || 2);
    if (!Number.isSafeInteger(guests) || guests < 1 || guests > 50) return Response.json({ error: "invalid_calendar" }, { status: 400, headers });
    const siteID = Number(params.get("siteID"));
    const from = params.get("from");
    const till = params.get("till");
    if (!Number.isSafeInteger(siteID) || siteID < 1 || !validDate(from) || !validDate(till)
      || daysBetween(from, till) < (mode === "minimum" ? 1 : 0) || daysBetween(from, till) > (mode === "minimum" ? 30 : 365)) throw Error("invalid_calendar");
    const db = await runtimeCatalogDatabase();
    const [token, publishedIds] = await Promise.all([supplierToken(), publishedSupplierIds("vacations", db)]);
    if (!publishedIds.has(siteID)) throw Error("invalid_calendar");
    admissionMs = Math.round(performance.now() - started);
    function background(action: Promise<unknown>) {
      const safe = action.catch(() => undefined);
      getRequestExecutionContext()?.waitUntil(safe);
    }
    async function loadCalendar(start: string, end: string, timeoutMs?: number): Promise<CalendarResult> {
      try {
        const calendar = await supplierStayCalendar({ siteID, from: start, till: end, token, publishedIds, timeoutMs });
        return { calendar };
      } catch (error) {
        if (!(error instanceof SupplierCalendarError)) throw error;
        const diagnostic = error.diagnostic;
        const summaries = db && error.upstreamStatus === 404
          ? await readSupplierCatalogSelectedSummaries(db, "vacations", [siteID]).catch(() => null) : null;
        const catalogHasCalendar = summaries?.[0]?.onlineAvailability;
        const phoneOnly = stayCalendarPhoneOnly(diagnostic, typeof catalogHasCalendar === "boolean" ? catalogHasCalendar : null);
        return { diagnostic, phoneOnly };
      }
    }
    if (mode === "minimum") {
      const checkedAfter = new Date().toISOString();
      // These small two-minute probes share work in memory. A durable cache
      // lease may be unavailable and does not hold authority over calendar data.
      const { value, cache } = await cachedDiscovery({
        key: ["vacation-search-minimum", 2, siteID, from, till],
        policy: { freshMs: 120_000, staleMs: 120_000 },
        load: async () => {
          const end = new Date(Date.parse(from + "T00:00:00Z") + 30 * 86_400_000).toISOString().slice(0, 10);
          const result = await loadCalendar(from, end, 5000);
          return "calendar" in result ? { minimumNights: verifiedShortStayMinimum(result.calendar, from, till) } : result;
        },
      });
      if (db && cache.status === "refreshed") {
        if ("diagnostic" in value) await recordCalendarObservation(db, siteID, value.diagnostic, value.phoneOnly).catch(() => undefined);
        else background(clearCalendarObservation(db, siteID, checkedAfter));
      }
      if ("diagnostic" in value) {
        if (value.phoneOnly) return Response.json({ minimumNights: null, availability: "phone_only" }, { headers });
        throw new SupplierCalendarError(value.diagnostic);
      }
      return Response.json({ minimumNights: value.minimumNights ?? null }, { headers });
    }
    const checkedAfter = new Date().toISOString();
    const result = await loadCalendar(from, till, 7500);
    if ("diagnostic" in result) {
      if (db) await recordCalendarObservation(db, siteID, result.diagnostic, result.phoneOnly).catch(() => undefined);
      if (result.phoneOnly) return Response.json({ availability: "phone_only" }, { headers: { ...headers, "X-VII-Calendar-Availability": "phone_only" } });
      throw new SupplierCalendarError(result.diagnostic);
    }
    if (db) background(clearCalendarObservation(db, siteID, checkedAfter));
    const calendar = result.calendar;
    const variants = stayCalendarContractVariants(calendar);
    const responseHeaders = { ...headers, "Server-Timing": timing(), ...(variants.length ? { "X-VII-Calendar-Contract-Variants": variants.join(",") } : {}) };
    if (mode === "progressive") {
      const stream = streamStayCalendar(calendar, async (signal) => (await enrichStayCalendarPrices({ calendar, guests, token, signal })).prices);
      return new Response(stream, { headers: { ...responseHeaders, "Content-Type": `${STAY_CALENDAR_STREAM_TYPE}; charset=utf-8` } });
    }
    return Response.json(await enrichStayCalendarPrices({ calendar, guests, token }), { headers: responseHeaders });
  } catch (error) {
    const invalid = error instanceof Error && error.message === "invalid_calendar";
    const diagnostic = error instanceof SupplierCalendarError ? error.diagnostic : invalid ? "invalid_calendar" : "unexpected_calendar_error";
    return Response.json({ error: invalid ? "invalid_calendar" : "supplier_unavailable", diagnostic }, { status: invalid ? 400 : 503, headers: { ...headers, "X-VII-Calendar-Diagnostic": diagnostic, "Server-Timing": timing() } });
  }
}
