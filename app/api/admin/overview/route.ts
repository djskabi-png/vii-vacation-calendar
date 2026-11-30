import { authorizedAdminSession } from "../../../lib/admin-session.ts";
import { ensureReviewSchema } from "../../../lib/review-storage.ts";
import { whatsappLeadDatabase } from "../../../lib/whatsapp-lead-storage.ts";
import { readSupplierCatalogDashboard } from "../../../lib/supplier-catalog-store.ts";
import type { D1Database } from "../../../../types/cloudflare-runtime";
import { cachedAdminReport } from "../../../lib/admin-report-cache.ts";
import { loadCachedBizConversions } from "../../../lib/biz-conversion-cache.ts";
import { reportingDatabase } from "../../../lib/runtime-database.ts";
import { bookingBusinessNameSql } from "../../../lib/booking-business-name.ts";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

type Activity = { id: string; type: string; label: string; detail: string; at: string; href: string };

async function count(db: D1Database, table: string) {
  const row = await db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first<{ total: number }>();
  return row?.total ?? 0;
}

async function readActivities(db: D1Database): Promise<Activity[]> {
  const [bookings, reviews, leads, syncs, promotions] = await Promise.allSettled([
    db.prepare(`SELECT b.id, ${bookingBusinessNameSql} AS name, b.created_at AS at FROM vii_booking_audit b ORDER BY b.created_at DESC LIMIT 5`).all<{ id: string; name: string; at: string }>(),
    db.prepare(`SELECT id, place_name AS name, created_at AS at FROM guest_reviews ORDER BY created_at DESC LIMIT 5`).all<{ id: string; name: string; at: string }>(),
    db.prepare(`SELECT submission_id AS id, place_name AS name, created_at AS at FROM whatsapp_leads ORDER BY created_at DESC LIMIT 5`).all<{ id: string; name: string; at: string }>(),
    db.prepare(`SELECT id, world, status, started_at AS at FROM supplier_catalog_runs ORDER BY started_at DESC LIMIT 5`).all<{ id: string; world: string; status: string; at: string }>(),
    db.prepare(`SELECT event_id AS id, place_name AS name, saved_at AS at FROM discovery_promotion_draft_events ORDER BY saved_at DESC LIMIT 5`).all<{ id: string; name: string; at: string }>(),
  ]);
  return [
    ...(bookings.status === "fulfilled" ? bookings.value.results : []).map((entry) => ({ id: entry.id, type: "booking", label: "בקשת הזמנה", detail: entry.name, at: entry.at, href: "/admin/operations" })),
    ...(reviews.status === "fulfilled" ? reviews.value.results : []).map((entry) => ({ id: entry.id, type: "review", label: "חוות דעת", detail: entry.name, at: entry.at, href: "/admin/operations" })),
    ...(leads.status === "fulfilled" ? leads.value.results : []).map((entry) => ({ id: entry.id, type: "whatsapp", label: "פניית וואטסאפ", detail: entry.name, at: entry.at, href: "/admin/whatsapp-leads" })),
    ...(syncs.status === "fulfilled" ? syncs.value.results : []).map((entry) => ({ id: entry.id, type: "sync", label: "משיכת קטלוג", detail: `${entry.world} · ${entry.status}`, at: entry.at, href: "/admin/catalog-sync" })),
    ...(promotions.status === "fulfilled" ? promotions.value.results : []).map((entry) => ({ id: entry.id, type: "promotion", label: "טיוטת קידום", detail: entry.name, at: entry.at, href: "/admin/discovery-promotions" })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
}

async function readSearchSummary(db: D1Database, since: string) {
  const [searches, sessions, pending, published, zeroResults] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS total FROM vii_search_demand_events WHERE created_at >= ? AND internal = 0").bind(since).first<{ total: number }>(),
    db.prepare("SELECT COUNT(DISTINCT session_id) AS total FROM vii_search_demand_events WHERE created_at >= ? AND internal = 0 AND session_id IS NOT NULL").bind(since).first<{ total: number }>(),
    db.prepare("SELECT COUNT(*) AS total FROM vii_search_page_opportunities WHERE status IN ('draft','review','scheduled') OR (status = 'pending' AND search_count > 0)").first<{ total: number }>(),
    db.prepare("SELECT COUNT(*) AS total FROM vii_search_page_opportunities WHERE status = 'published'").first<{ total: number }>(),
    db.prepare("SELECT COUNT(*) AS total FROM vii_search_demand_events WHERE created_at >= ? AND internal = 0 AND zero_result = 1").bind(since).first<{ total: number }>(),
  ]);
  return { searches: searches?.total ?? 0, uniqueSessions: sessions?.total ?? 0, pending: pending?.total ?? 0,
    published: published?.total ?? 0, zeroResults: zeroResults?.total ?? 0 };
}

async function readBusinessSummary(db: D1Database, since: string) {
  const row = await db.prepare(`SELECT
    SUM(CASE WHEN name = 'impression' THEN 1 ELSE 0 END) AS impressions,
    SUM(CASE WHEN name = 'page_view' THEN 1 ELSE 0 END) AS pageViews,
    SUM(CASE WHEN name = 'phone_reveal' THEN 1 ELSE 0 END) AS phoneReveals,
    SUM(CASE WHEN name = 'whatsapp_lead' THEN 1 ELSE 0 END) AS whatsappLeads,
    SUM(CASE WHEN name = 'booking_request' THEN 1 ELSE 0 END) AS bookingRequests,
    COUNT(DISTINCT session_id) AS uniqueBrowsers
    FROM vii_business_events WHERE created_at >= ? AND internal = 0`).bind(since).first<{
      impressions: number | null; pageViews: number | null; phoneReveals: number | null;
      whatsappLeads: number | null; bookingRequests: number | null; uniqueBrowsers: number | null;
    }>();
  return { impressions: row?.impressions ?? 0, pageViews: row?.pageViews ?? 0, phoneReveals: row?.phoneReveals ?? 0,
    whatsappLeads: row?.whatsappLeads ?? 0, bookingRequests: row?.bookingRequests ?? 0, uniqueBrowsers: row?.uniqueBrowsers ?? 0 };
}

export async function GET(request: Request) {
  const session = await authorizedAdminSession(request).catch(() => null);
  if (!session) {
    return Response.json({ error: "forbidden" }, { status: 403, headers });
  }
  try {
    const reporting = await reportingDatabase();
    const db = reporting.database;
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const today = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(`${today}T00:00:00Z`); fromDate.setUTCDate(fromDate.getUTCDate() - 29);
    const bizRange = { from: fromDate.toISOString().slice(0, 10), till: today };
    const report = await cachedAdminReport({ db, family: "admin-overview", parameters: { periodDays: 30 }, freshForMs: 60_000,
      forceRefresh: new URL(request.url).searchParams.get("refresh") === "1", loader: async () => {
    await Promise.allSettled([ensureReviewSchema(), whatsappLeadDatabase()]);
    const [bookings, reviews, whatsappLeads, catalog, activity, search, business, bizRows] = await Promise.all([
      count(db, "vii_booking_audit").catch(() => null),
      count(db, "guest_reviews").catch(() => null),
      count(db, "whatsapp_leads").catch(() => null),
      readSupplierCatalogDashboard(db).catch(() => null), readActivities(db),
      readSearchSummary(db, since).catch(() => null), readBusinessSummary(db, since).catch(() => null),
      loadCachedBizConversions(db, bizRange.from, bizRange.till).catch(() => []),
    ]);
    const biz = bizRows.length ? { calls: bizRows.reduce((sum, row) => sum + row.conversions.summary.maskyoo.contacts, 0),
      whatsapp: bizRows.reduce((sum, row) => sum + row.conversions.summary.whatsapp.contacts, 0),
      orders: bizRows.reduce((sum, row) => sum + row.conversions.summary.all.orders, 0),
      revenue: bizRows.reduce((sum, row) => sum + row.conversions.summary.all.revenue, 0),
      savedAt: bizRows.map((row) => row.cache.savedAt).sort().at(-1) || null, coverage: bizRows.length } : null;
    return {
      totals: { bookings, reviews, whatsappLeads },
      periodDays: 30,
      search,
      business,
      biz,
      catalog: catalog?.states.map((state) => ({ world: state.world, activeCount: state.activeCount, acceptedAt: state.acceptedAt })) ?? null,
      recentActivity: activity,
      generatedAt: new Date().toISOString(),
    };
    }});
    return Response.json({ account: { name: session.name, email: session.email }, ...report.value, reportCache: report.cache,
      databaseOrigin: reporting.origin, degraded: reporting.degraded }, { headers });
  } catch (error) {
    console.error("VII admin overview unavailable", error);
    return Response.json({ error: "overview_unavailable" }, { status: 503, headers });
  }
}
