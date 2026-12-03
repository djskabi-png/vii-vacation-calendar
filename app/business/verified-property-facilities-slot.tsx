import { Suspense } from "react";
import { runtimeCatalogDatabase } from "../lib/published-supplier-ids";
import { readSupplierCatalogEntry } from "../lib/supplier-catalog-store";
import { supplierToken } from "../lib/vii-supplier-token";
import { approvedFacilitiesPlace, projectVerifiedFacilities } from "./verified-property-facilities";
import { VerifiedPropertyFacilities } from "./verified-property-facilities-view";
import { readVerifiedSupplierFacilities } from "./verified-room-descriptions";

type Site = NonNullable<ReturnType<typeof approvedFacilitiesPlace>>;

async function ApprovedFacilities({ site }: { site: Site }) {
  const db = await runtimeCatalogDatabase();
  if (!db) return <VerifiedPropertyFacilities data={null} />;
  try {
    const [entry, token] = await Promise.all([readSupplierCatalogEntry(db, site.world, site.supplierId), supplierToken()]);
    if (!entry) return <VerifiedPropertyFacilities data={null} />;
    const source = await readVerifiedSupplierFacilities(db, site, token);
    const data = source ? projectVerifiedFacilities(site, source.entry, source.descriptions, source.sharedDescriptions) : null;
    return <VerifiedPropertyFacilities data={data} />;
  } catch {
    return <VerifiedPropertyFacilities data={null} />;
  }
}

export function verifiedFacilitiesSlot(id: string) {
  const site = approvedFacilitiesPlace(id);
  return site ? <Suspense fallback={null}><ApprovedFacilities site={site} /></Suspense> : undefined;
}
