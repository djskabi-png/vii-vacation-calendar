import catalog from "../data/sergey-public-catalog.json" with { type: "json" };

const idsByWorld = {
  vacations: new Set(catalog.places.filter((place) => place.world === "vacations").map((place) => place.supplierId)),
  events: new Set(catalog.places.filter((place) => place.world === "events").map((place) => place.supplierId)),
};

export function bundledPublishedSupplierIds(world: keyof typeof idsByWorld): ReadonlySet<number> {
  return idsByWorld[world];
}
