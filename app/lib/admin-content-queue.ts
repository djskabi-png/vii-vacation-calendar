import { searchEditorialChecks } from "./search-editorial-checks.ts";
import { privateSearchPageEditorPath, publicSearchPagePath, validSearchPageSlug } from "./search-page-url-policy.ts";
import type { SearchOpportunity } from "./search-opportunities.ts";
import { validSearchWorld } from "./search-analytics.ts";
import { isContentLocale } from "./content-studio.ts";

export function contentQueueItem(item: SearchOpportunity) {
  const publicPath = item.existingApprovedPath || item.publishedPath || null;
  const pageKind = publicPath ? "existing_enrichment" : "new_proposal";
  const proposedPath = !publicPath && validSearchWorld(item.world) && isContentLocale(item.locale) && validSearchPageSlug(item.slug)
    ? publicSearchPagePath(item.world, item.slug, item.locale)
    : null;
  const missing = searchEditorialChecks(item, Boolean(item.existingApprovedPath))
    .filter((check) => !check.met)
    .map(({ field, label, hint, tab }) => ({ field, label, hint, tab }));
  const editTab = item.status === "scheduled" ? "publishing" : missing[0]?.tab || "publishing";
  return {
    id: item.id, title: item.title || item.suggestedTitle,
    world: item.world, location: item.location, searches: item.searches, uniqueSessions: item.uniqueSessions,
    results: item.latestResultCount, readiness: item.readiness, priority: item.priority, status: item.status,
    firstSeenAt: item.firstSeenAt, lastSeenAt: item.lastSeenAt, scheduledAt: item.scheduledAt,
    pageKind, publicPath, proposedPath, missing,
    sourcePath: item.sourcePath === publicPath ? null : item.sourcePath,
    editHref: `${privateSearchPageEditorPath(item.id)}&tab=${editTab}`,
  };
}
