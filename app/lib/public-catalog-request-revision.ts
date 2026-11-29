import type { D1Database } from "../../types/cloudflare-runtime";
import type { EditableCatalogWorld } from "../../shared/catalog-place-fresh-read.ts";
import { readCatalogPlaceRevision } from "../../shared/catalog-place-revision.ts";
import { readOnceInServerRequest } from "./server-request-reads.ts";

export function publicCatalogRequestRevision(db: Pick<D1Database, "prepare">, world: EditableCatalogWorld) {
  return readOnceInServerRequest(`public-catalog-revision:${world}`, () => readCatalogPlaceRevision(db, world));
}
