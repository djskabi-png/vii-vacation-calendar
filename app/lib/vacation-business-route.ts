import type { Property } from "../data/site-data";
import { supplierLegacySlug, unavailableLegacySearchHref } from "../data/supplier-legacy-links";
import { readOnceInServerRequest } from "./server-request-reads.ts";

export function resolveVacationProperty(id?: string) {
  return readOnceInServerRequest(`vacation-property:${id || ""}`, async () => {
    const slug = supplierLegacySlug(id, "vacations") || id;
    const supplierId = /^vacation-(\d+)$/.exec(slug || "")?.[1];
    if (supplierId) {
      const [{ bundledPublicCatalogSelectedSummaries, publicCatalogSelectedSummaries }, { supplierDisplayDescription }] =
        await Promise.all([import("./public-catalog-read.ts"), import("../data/supplier-display-text")]);
      const [property] = await bundledPublicCatalogSelectedSummaries<Property>("vacations", [Number(supplierId)]);
      if (property) return { ...property, description: supplierDisplayDescription(property) };
      // A missing bundled identity may have been reactivated since this release
      // was built. Read only that one accepted runtime row before considering
      // the historical inactive archive; normal place loads stay bundle-first.
      const [reactivated] = await publicCatalogSelectedSummaries<Property>("vacations", [Number(supplierId)]);
      if (reactivated) return { ...reactivated, description: supplierDisplayDescription(reactivated) };
      return undefined;
    }
    const { properties: bundledProperties } = await import("../data/site-data");
    return id ? bundledProperties.find((item) => item.slug === slug) : bundledProperties[0];
  });
}

export function resolveInactiveVacationProperty(id?: string) {
  const supplierId = Number(/^vacation-(\d+)$/.exec(id || "")?.[1]);
  return readOnceInServerRequest(`inactive-vacation-property:${supplierId}`, async () => {
    if (!Number.isSafeInteger(supplierId) || supplierId < 1) return null;
    const { inactiveBusiness } = await import("./inactive-business-archive.ts");
    return inactiveBusiness("vacations", supplierId);
  });
}

export async function vacationBusinessIsMissing(id: string) {
  if (supplierLegacySlug(id, "vacations") || unavailableLegacySearchHref(id, "vacations")) return false;
  return !await resolveVacationProperty(id) && !await resolveInactiveVacationProperty(id);
}
