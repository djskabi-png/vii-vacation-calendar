import type { D1Database, R2Bucket } from "../../types/cloudflare-runtime";
import { scheduledCatalogWorld } from "./supplier-catalog-schedule.ts";
import { runCatalogPullWithRetryPlan, runCatalogReadyActivations, runDueCatalogRetries, runSupplierCatalogScheduleTick } from "./supplier-catalog-retry-runner.ts";

const qaCommandSchema = `CREATE TABLE IF NOT EXISTS vii_staging_catalog_commands (
  id TEXT PRIMARY KEY CHECK (id GLOB 'qa_*'),
  world TEXT NOT NULL CHECK (world IN ('vacations', 'events')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'scheduled')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed')),
  requested_at TEXT NOT NULL,
  claimed_at TEXT
)`;

export async function runOwnerStagingCatalogQaTick(db: D1Database, bucket: R2Bucket | undefined, now: Date) {
  if (!bucket) throw new Error("staging_catalog_archive_unavailable");
  const archiveState = await bucket.get("operations/owned-gallery-archive/v1/state.json");
  if (archiveState && archiveState.size <= 50_000) {
    const archive = await archiveState.json<{ cursor?: number; vacationBatches?: number; expiresAt?: string }>();
    if (archive.vacationBatches && (archive.cursor ?? 0) < archive.vacationBatches &&
        Date.parse(archive.expiresAt ?? "") > now.getTime()) return;
  }
  const mediaArchive = { bucket };
  const scheduled = scheduledCatalogWorld(now);
  if (scheduled === "vacations" || scheduled === "events") {
    return runSupplierCatalogScheduleTick(db, { now, mediaArchive });
  }
  const activations = await runCatalogReadyActivations(db, now, undefined, mediaArchive);
  if (activations.some(result => result.status !== "archiving")) return { activations };

  await runDueCatalogRetries(db, { now, mediaArchive, limit: 2 });
  await db.prepare(qaCommandSchema).run();
  const item = await db.prepare(`UPDATE vii_staging_catalog_commands SET status='claimed', claimed_at=?
    WHERE id=(SELECT id FROM vii_staging_catalog_commands WHERE status='pending' ORDER BY source, requested_at, id LIMIT 1)
    AND status='pending' RETURNING id, world, source`).bind(now.toISOString()).first<{ id: string; world: "vacations" | "events"; source: "manual" | "scheduled" }>();
  if (item) {
    if (item.source === "scheduled") {
      return runSupplierCatalogScheduleTick(db, { now, preferredWorld: item.world, mediaArchive });
    }
    return runCatalogPullWithRetryPlan(db, { world: item.world, source: item.source, runId: item.id, now, mediaArchive });
  }
}
