import { cache } from "react";
import type { EventPlace } from "../../data/site-data";
import type { SupplierPlaceDetail } from "../../data/supplier-place-detail";
import { eventVenueAmenities, projectEventGallery } from "../../lib/event-place-detail.ts";
import { publicCatalogDetail } from "../../lib/public-catalog-read.ts";

export const eventPlaceWithPublicGallery = cache(async (place: EventPlace) => {
  const supplierId = Number(/^event-(\d+)$/.exec(place.slug)?.[1]);
  const detail = Number.isSafeInteger(supplierId) && supplierId > 0
    ? await publicCatalogDetail<SupplierPlaceDetail>("events", supplierId).catch(() => null)
    : null;
  return { ...projectEventGallery(place, detail), ...eventVenueAmenities(detail) };
});
