/**
 * Availability is a rolling supplier snapshot, not a snapshot for one
 * calendar day. A date-scoped key created a cold cache every afternoon even
 * though the accepted payload already contains the following dates.
 */
export const spaDiscoveryAvailabilityCacheKey = ["spa-discovery-availability", "rolling"] as const;
export const SPA_DISCOVERY_POLICY = { freshMs: 5 * 60_000, staleMs: 30 * 60_000 } as const;
