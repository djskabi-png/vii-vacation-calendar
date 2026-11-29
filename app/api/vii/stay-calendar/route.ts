import { publishedSupplierIds } from "../../../lib/published-supplier-ids.ts";
import { enrichStayCalendarPrices, stayCalendarContractVariants, SupplierCalendarError, supplierStayCalendar, STAY_CALENDAR_STREAM_TYPE, streamStayCalendar } from "../../../lib/vii-stay-calendar.ts";
import { supplierToken } from "../../../lib/vii-supplier-token";

const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("mode");
  if ((mode !== null && mode !== "progressive") || [...params.keys()].some((key) => !["siteID", "from", "till", "guests", "mode"].includes(key) || params.getAll(key).length !== 1)) return Response.json({ error: "invalid_calendar" }, { status: 400, headers });
  const started = performance.now();
  let admissionMs: number | undefined;
  const timing = () => admissionMs === undefined
    ? `vii-calendar-admission;dur=${Math.round(performance.now() - started)}`
    : `vii-calendar-admission;dur=${admissionMs}, vii-calendar-supplier;dur=${Math.max(0, Math.round(performance.now() - started) - admissionMs)}`;
  try {
    const guests = Number(params.get("guests") || 2);
    if (!Number.isSafeInteger(guests) || guests < 1 || guests > 50) return Response.json({ error: "invalid_calendar" }, { status: 400, headers });
    const [token, publishedIds] = await Promise.all([supplierToken(), publishedSupplierIds("vacations")]);
    admissionMs = Math.round(performance.now() - started);
    const calendar = await supplierStayCalendar({ siteID: Number(params.get("siteID")), from: params.get("from") || "", till: params.get("till") || "", token, publishedIds });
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
