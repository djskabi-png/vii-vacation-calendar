import sergey from "../../data/sergey-public-catalog.json" with { type: "json" };
import { acceptedSergeySummaries, acceptedSergeyDetail } from "../../lib/accepted-bundled-catalog.ts";
import hourly from "../../data/sergey-hourly-catalog.json" with { type: "json" };
import spa from "../../data/spaplus-catalog.json" with { type: "json" };
import { readSupplierCatalogEntry, readSupplierCatalogPlaceSummaries, readSupplierCatalogState, readSupplierCatalogSummaries, type SupplierCatalogWorld } from "../../lib/supplier-catalog-store.ts";
import type { D1Database } from "../../../types/cloudflare-runtime";
import { searchPlaceInventory } from "../../data/search-place-inventory.ts";
import { projectSpaCatalogEntries } from "../../lib/spa-editorial-policy.ts";
import type { SupplierCatalogEntry } from "../../lib/supplier-catalog-store.ts";
import { publicVacationSearchProperties } from "../../lib/public-vacation-search.ts";
import { publicEventSearchPlaces } from "../../lib/public-event-search.ts";
import type { EventPlace, Property } from "../../data/site-data.ts";
import { safeHourlyDescription } from "../../lib/hourly-description.ts";
import { readPublishedItems } from "../../lib/content-studio.ts";
import { managedVacationPriority } from "../../lib/vacation-priority.ts";
import { publicCatalogDatabase, type ReportingDatabase } from "../../lib/runtime-database.ts";
import { publicCatalogEntryAllowed } from "../../lib/public-catalog-policy.ts";
import { projectSergeyPublicCatalogValue } from "../../lib/sergey-public-catalog-projection.ts";
import { bundledPublicSearchCatalogSummaries, mergeBundledDetail, projectPublicSearchCatalogEntries } from "../../lib/public-catalog-read.ts";
import { readPublicSearchCatalogSnapshot } from "../../lib/public-search-catalog-snapshot.ts";
import { spaSearchCardsFromSites } from "../../lib/spa-discovery-card.ts";
import type { SpaPlusSite } from "../../data/spaplus.ts";

const noStore = { "Cache-Control": "no-store" };
const publicCatalogCache = { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=300" };

function worldFrom(value: string | null): SupplierCatalogWorld | null {
  return value === "vacations" || value === "events" || value === "rooms" || value === "spa" ? value : null;
}

async function bundledEntries(world: SupplierCatalogWorld) {
  if (world === "spa") return spa.sites.map((site) => ({ supplierId: site.id, summary: site }));
  if (world === "rooms") return hourly.places.map((place) => ({ supplierId: place.supplierId, summary: place }));
  return (acceptedSergeySummaries(world) as Array<{ supplierId: number }>).map(summary => ({ supplierId: summary.supplierId, summary }));
}

async function bundledDetail(world: SupplierCatalogWorld, supplierId: number) {
  if (world !== "vacations" && world !== "events") return null;
  return await acceptedSergeyDetail(world, supplierId);
}

function publicEntryAllowed(world: SupplierCatalogWorld, entry: { summary: unknown }) {
  // Spa has its own strict public projection below. It must see malformed rows
  // so the complete response fails closed instead of silently hiding them.
  return world === "spa" || publicCatalogEntryAllowed(entry.summary);
}

function projectHourlyEntry<T extends { supplierId: number; summary: { id?: string; description?: string | null } }>(entry: T): T {
  if (entry.summary.id !== "hourly-1181") return entry;
  return { ...entry, summary: { ...entry.summary, description: safeHourlyDescription({ id: entry.summary.id, description: entry.summary.description }) } };
}

async function vacationSearchPriority(db: D1Database | null) {
  if (!db) return new Map<number, number>();
  try {
    const items = await readPublishedItems(db, "vacation", "he");
    return new Map(items.flatMap(item => {
      const rank = managedVacationPriority(item.content.attributes.homeDealOrder);
      const id = Number(item.key);
      return rank !== undefined && Number.isSafeInteger(id) && id > 0 ? [[id, rank] as [number, number]] : [];
    }));
  } catch { return new Map<number, number>(); }
}

function withVacationSearchPriority<T extends { supplierId: number; summary: Property }>(entries: T[], priorities: ReadonlyMap<number, number>) {
  return entries.map(entry => {
    const rank = priorities.get(entry.supplierId);
    return { ...entry, summary: { ...entry.summary, curatedRank: rank } };
  });
}

async function database(): Promise<ReportingDatabase | null> {
  try {
    return await publicCatalogDatabase();
  } catch {
    return null;
  }
}

function withDatabaseOrigin(response: Response, source: ReportingDatabase | null) {
  if (!source) return response;
  const headers = new Headers(response.headers);
  headers.set("X-VII-Data-Origin", source.origin);
  headers.set("X-VII-Degraded", String(source.degraded));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function catalogResponse(request: Request, db: D1Database | null): Promise<Response> {
  const url = new URL(request.url);
  const world = worldFrom(url.searchParams.get("world"));
  if (!world) return Response.json({ error: "invalid_world" }, { status: 400, headers: noStore });
  const view = url.searchParams.get("view");
  if (view !== null && view !== "lookup" && view !== "search" && view !== "cards") return Response.json({ error: "invalid_view" }, { status: 400, headers: noStore });
  if (view === "cards" && world !== "spa") return Response.json({ error: "invalid_view" }, { status: 400, headers: noStore });
  if (view === "cards") {
    if (url.searchParams.has("id")) return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
    url.searchParams.delete("view");
    const accepted = await catalogResponse(new Request(url, request), db);
    if (!accepted.ok) return accepted;
    const body = await accepted.json();
    const entries = body.entries.map((entry: { supplierId: number; summary: SpaPlusSite }) => ({
      supplierId: entry.supplierId, summary: spaSearchCardsFromSites([entry.summary])[0],
    }));
    const headers = new Headers(accepted.headers); headers.delete("Content-Length");
    return Response.json({ ...body, entries }, { status: accepted.status, headers });
  }
  const rawId = url.searchParams.get("id");
  if ((view === "lookup" || view === "search") && rawId !== null) return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  if (view === "search" && world !== "vacations" && world !== "events") return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  const supplierId = rawId === null ? null : Number(rawId);
  if (rawId !== null && (!Number.isSafeInteger(supplierId) || supplierId! < 1)) {
    return Response.json({ error: "invalid_id" }, { status: 400, headers: noStore });
  }

  // Search/list consumers and SSR must see one publication/editorial
  // projection. The snapshot reader uses the atomic accepted-generation
  // bootstrap; if it cannot prove completeness, continue into the existing
  // bundled/runtime fallback below rather than returning a false empty list.
  if (db && view === "search" && (world === "vacations" || world === "events")) {
    const snapshot = await readPublicSearchCatalogSnapshot(db, world);
    if (snapshot) return Response.json(snapshot, { headers: publicCatalogCache });
  }

  if (db && view === "lookup" && world !== "spa") {
    try {
      // The picker needs labels and canonical links, never full summaries or room details.
      const catalog = await readSupplierCatalogPlaceSummaries(db, world);
      if (catalog) return Response.json({ world, source: "runtime", fetchedAt: catalog.acceptedAt,
        places: searchPlaceInventory(world === "vacations" ? "vacation" : world === "rooms" ? "hourly" : world,
          catalog.places.filter(publicCatalogEntryAllowed)) }, { headers: publicCatalogCache });
    } catch {
      console.error("VII runtime catalog lookup unavailable", world);
    }
  } else if (db) {
    try {
      const state = await readSupplierCatalogState(db, world);
      if (state?.activeRunId) {
        if (supplierId !== null) {
          const entry = await readSupplierCatalogEntry(db, world, supplierId);
          if (!entry || !publicEntryAllowed(world, entry)) return Response.json({ error: "not_found" }, { status: 404, headers: noStore });
          const canonicalEntry = world === "vacations" || world === "events"
            ? { ...entry, detail: mergeBundledDetail(entry.detail, await bundledDetail(world, supplierId)) }
            : entry;
          const publicEntry = world === "spa" ? (await projectSpaCatalogEntries([canonicalEntry]))[0] : world === "rooms" ? projectHourlyEntry(canonicalEntry) : projectSergeyPublicCatalogValue(canonicalEntry);
          return Response.json({ world, source: "runtime", fetchedAt: entry.acceptedAt, entry: publicEntry }, { headers: publicCatalogCache });
        }
        const catalog = await readSupplierCatalogSummaries(db, world);
        if (!catalog) throw new Error("catalog_active_generation_missing");
        const publicEntries = catalog.entries.filter((entry) => publicEntryAllowed(world, entry));
        const entries = world === "spa" ? await projectSpaCatalogEntries(publicEntries) : world === "rooms" ? publicEntries.map((entry) => projectHourlyEntry(entry as { supplierId: number; summary: { id?: string; description?: string | null } })) : publicEntries.map(projectSergeyPublicCatalogValue);
        if (view === "lookup") return Response.json({ world, source: "runtime", fetchedAt: catalog.acceptedAt,
          places: searchPlaceInventory("spa", entries.map((entry) => entry.summary)) }, { headers: publicCatalogCache });
        if (view === "search") {
          const searchWorld = world as "vacations" | "events";
          const projected = await projectPublicSearchCatalogEntries(searchWorld, publicEntries.map((entry) => entry.summary), await readPublishedItems(db, world === "vacations" ? "vacation" : "events").catch(() => []));
          if (world === "events") return Response.json({ world, source: "runtime", fetchedAt: catalog.acceptedAt,
       entries: publicEventSearchPlaces(projected as EventPlace[]).map((summary, index) => ({ ...publicEntries[index], summary })) }, { headers: publicCatalogCache });
     const prioritized = withVacationSearchPriority(publicVacationSearchProperties(projected as Property[]).map((summary, index) => ({ ...publicEntries[index], summary })) as unknown as { supplierId: number; summary: Property }[], await vacationSearchPriority(db));
          return Response.json({ world, source: "runtime", fetchedAt: catalog.acceptedAt,
            entries: prioritized }, { headers: publicCatalogCache });
        }
        return Response.json({ world, source: "runtime", fetchedAt: catalog.acceptedAt, entries }, { headers: publicCatalogCache });
      }
    } catch (error) {
      console.error("VII runtime catalog unavailable", world);
      // Every bundled catalog is an immutable accepted snapshot. Keep public
      // discovery alive when the runtime generation is temporarily unreadable.
      // Spa still passes through its strict projection below, so malformed
      // bundled data continues to fail closed instead of leaking publicly.
    }
  }

  const fetchedAt = world === "spa" ? spa.generatedAt : world === "rooms" ? hourly.fetchedAt : sergey.fetchedAt;
  const rawEntries = (await bundledEntries(world)).filter((entry) => publicEntryAllowed(world, entry));
  let entries: typeof rawEntries;
  try { entries = world === "spa" ? await projectSpaCatalogEntries(rawEntries as SupplierCatalogEntry[]) as typeof rawEntries : world === "rooms" ? rawEntries.map((entry) => projectHourlyEntry(entry as { supplierId: number; summary: { id?: string; description?: string | null } })) as typeof rawEntries : rawEntries.map(projectSergeyPublicCatalogValue); }
  catch { return Response.json({ error: "catalog_unavailable" }, { status: 503, headers: noStore }); }
  if (view === "lookup") return Response.json({ world, source: "bundled-fallback", fetchedAt,
    places: searchPlaceInventory(world === "vacations" ? "vacation" : world === "rooms" ? "hourly" : world,
      entries.map((entry) => entry.summary)) }, { headers: publicCatalogCache });
  if (view === "search") {
    const searchSummaries = await bundledPublicSearchCatalogSummaries<EventPlace | Property>(world as "vacations" | "events");
    if (world === "events") return Response.json({ world, source: "bundled-fallback", fetchedAt,
       entries: searchSummaries.map((summary, index) => ({ ...rawEntries[index], summary })) }, { headers: publicCatalogCache });
     const prioritized = withVacationSearchPriority(searchSummaries.map((summary, index) => ({ ...rawEntries[index], summary })) as unknown as { supplierId: number; summary: Property }[], await vacationSearchPriority(db));
    return Response.json({ world, source: "bundled-fallback", fetchedAt,
      entries: prioritized }, { headers: publicCatalogCache });
  }
  if (supplierId !== null) {
    const entry = entries.find((item) => item.supplierId === supplierId);
    if (!entry) return Response.json({ error: "not_found" }, { status: 404, headers: noStore });
    return Response.json({ world, source: "bundled-fallback", fetchedAt,
      entry: projectSergeyPublicCatalogValue({ ...entry, detail: await bundledDetail(world, supplierId) }) }, { headers: publicCatalogCache });
  }
  return Response.json({ world, source: "bundled-fallback", fetchedAt, entries }, { headers: publicCatalogCache });
}

export async function GET(request: Request) {
  const source = await database();
  return withDatabaseOrigin(await catalogResponse(request, source?.database || null), source);
}
