import type { EventPlace } from "../../data/site-data";
import type { SupplierPlaceDetail } from "../../data/supplier-place-detail";
import { eventGalleryCover } from "../../lib/event-place-detail.ts";
import { publicCatalogDetail } from "../../lib/public-catalog-read.ts";

export async function eventShareCover(place: EventPlace) {
  const supplierId = Number(/^event-(\d+)$/.exec(place.slug)?.[1]);
  const detail = Number.isSafeInteger(supplierId) && supplierId > 0
    ? await publicCatalogDetail<SupplierPlaceDetail>("events", supplierId).catch(() => null)
    : null;
  return eventGalleryCover(place, detail);
}
