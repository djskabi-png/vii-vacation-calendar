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
      const ids = [Number(supplierId)];
      const [[bundled], [published]] = await Promise.all([
        bundledPublicCatalogSelectedSummaries<Property>("vacations", ids),
        publicCatalogSelectedSummaries<Property>("vacations", ids).catch(() => []),
      ]);
      const property = bundled ?? published;
      if (property) return { ...property, description: supplierDisplayDescription(property),
        // The snapshot supplies mutable contact facts; bundled data supplies the editorial detail.
        ...(published ? { contact: published.contact } : {}),
        onlineAvailability: published?.onlineAvailability ?? property.onlineAvailability,
        onlinePrices: published?.onlinePrices ?? property.onlinePrices,
      };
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
