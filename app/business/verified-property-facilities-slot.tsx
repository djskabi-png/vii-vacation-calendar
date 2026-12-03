import { Suspense } from "react";
import { readCachedBusinessAmenities } from "../lib/business-amenities-cache";
import { runtimeCatalogDatabase } from "../lib/published-supplier-ids";
import { readSupplierCatalogDetailSnapshot, readSupplierCatalogEntry } from "../lib/supplier-catalog-store";
import { supplierToken } from "../lib/vii-supplier-token";
import { approvedFacilitiesPlace, projectVerifiedFacilities } from "./verified-property-facilities";
import { VerifiedPropertyFacilities } from "./verified-property-facilities-view";

type Site = NonNullable<ReturnType<typeof approvedFacilitiesPlace>>;

async function ApprovedFacilities({ site }: { site: Site }) {
  const db = await runtimeCatalogDatabase();
  if (!db) return <VerifiedPropertyFacilities data={null} />;
  try {
    const entry = await readSupplierCatalogEntry(db, site.world, site.supplierId);
    if (!entry) return <VerifiedPropertyFacilities data={null} />;
    let shared;
    if (site.world === "vacations") {
      const [snapshot, token] = await Promise.all([
        readSupplierCatalogDetailSnapshot(db, site.world, site.supplierId), supplierToken(),
      ]);
      if (snapshot?.activeRunId && snapshot.detail && token) {
        const cached = await readCachedBusinessAmenities(db, [site.supplierId], token, snapshot.activeRunId).catch(() => null);
        const item = cached?.get(site.supplierId);
        if (item?.source === "biz-shared-amenities") shared = item.groups;
      }
    }
    return <VerifiedPropertyFacilities data={projectVerifiedFacilities(site, entry, shared)} />;
  } catch {
    return <VerifiedPropertyFacilities data={null} />;
  }
}

export function verifiedFacilitiesSlot(id: string) {
  const site = approvedFacilitiesPlace(id);
  return site ? <Suspense fallback={null}><ApprovedFacilities site={site} /></Suspense> : undefined;
}
