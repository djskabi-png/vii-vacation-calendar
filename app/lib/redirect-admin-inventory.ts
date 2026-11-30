import inventory from "../data/legacy-redirect-inventory.json" with { type: "json" };
import { normalizeRedirectSource, type RedirectRecord } from "./admin-redirects.ts";
import { canonicalLocationDestination } from "./canonical-location-redirect.ts";
import { legacyDisposition, legacyRedirectSources, normalizedLegacySource } from "./legacy-route-map.ts";

export type RedirectOrigin = "legacy" | "managed";
export type AdminRedirectRow = RedirectRecord & { origin: RedirectOrigin; bundled: boolean };
export type RedirectInventoryFilters = {
  query?: string;
  status?: "all" | "301" | "410";
  state?: "all" | "active" | "draft";
  origin?: "all" | RedirectOrigin;
  page?: number;
  pageSize?: number;
};

const bundledSources = new Set(legacyRedirectSources.map(normalizeRedirectSource));

export function bundledRedirectRecord(sourcePath: string): RedirectRecord | null {
  const source = normalizeRedirectSource(sourcePath);
  const disposition = legacyDisposition(source);
  if (disposition) return { source_path: source, target_path: disposition.status === 301 ? disposition.target : null,
    status: disposition.status, active: 1, deleted: 0,
    updated_at: inventory.generatedAt, updated_by: "legacy-inventory" };
  return null;
}

const bundledRows = [...bundledSources].flatMap((source) => {
  const record = bundledRedirectRecord(source);
  return record ? [{ ...record, origin: "legacy" as const, bundled: true }] : [];
});

export function mergedRedirectInventory(managedRows: RedirectRecord[], filters: RedirectInventoryFilters = {}) {
  const rows = new Map<string, AdminRedirectRow>();
  const managedBySource = new Map(managedRows.map((row) => [normalizedLegacySource(row.source_path), row]));
  const deleted = managedRows.filter((row) => row.deleted).length;
  for (const row of bundledRows) {
    const key = normalizedLegacySource(row.source_path);
    const base = normalizedLegacySource(row.source_path.split("?")[0]);
    const managed = managedBySource.get(key) || managedBySource.get(base);
    if (!managed) rows.set(row.source_path, row);
    else if (!managed.deleted) {
      rows.set(row.source_path, { ...managed, source_path: row.source_path, target_path: managedTarget(managed.target_path), origin: "managed", bundled: true });
    }
  }
  for (const managed of managedRows) {
    const source = normalizeRedirectSource(managed.source_path);
    if (!managed.deleted && !rows.has(source)) {
      rows.set(source, { ...managed, target_path: managedTarget(managed.target_path), source_path: source, origin: "managed", bundled: false });
    }
  }
  const all = [...rows.values()].sort((a, b) => a.source_path.localeCompare(b.source_path, "en"));
  const query = (filters.query || "").trim().toLowerCase();
  const status = filters.status || "all";
  const state = filters.state || "all";
  const origin = filters.origin || "all";
  const filtered = all.filter((row) => (!query || `${row.source_path} ${row.target_path || "410 gone"}`.toLowerCase().includes(query))
    && (status === "all" || row.status === Number(status))
    && (state === "all" || (state === "active") === Boolean(row.active))
    && (origin === "all" || row.origin === origin));
  const pageSize = Math.max(20, Math.min(200, Math.floor(filters.pageSize || 100)));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.max(1, Math.min(pages, Math.floor(filters.page || 1)));
  const start = (page - 1) * pageSize;
  return {
    rows: filtered.slice(start, start + pageSize),
    page,
    pageSize,
    pages,
    total: filtered.length,
    allTotal: all.length,
    baselineTotal: bundledRows.length,
    deleted,
    counts: {
      redirects: all.filter((row) => row.status === 301).length,
      gone: all.filter((row) => row.status === 410).length,
      active: all.filter((row) => row.active).length,
      draft: all.filter((row) => !row.active).length,
      legacy: all.filter((row) => row.origin === "legacy").length,
      managed: all.filter((row) => row.origin === "managed").length,
    },
  };
}

function managedTarget(target: string | null) {
  if (!target) return target;
  const canonical = canonicalLocationDestination(new URL(target, "https://vii.spaplus.co"));
  return canonical ? canonical.pathname + canonical.search + canonical.hash : target;
}
