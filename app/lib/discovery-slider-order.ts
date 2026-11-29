import { prioritizeOnlineFirst } from "./vacation-online-first.ts";

/** Orders a discovery rail before its visible cap. The caller owns the document
 * seed, so SSR can serialize it and hydration/interactions can reuse it. */
type DiscoveryOrder<T> = {
  id: (item: T) => string | number;
  online?: (item: T) => boolean;
  priority?: (item: T) => number | undefined;
  promotionWeight?: (item:T)=>number|undefined;
  compare?: (left: T, right: T) => number;
  seed: string | number;
};

export function discoverySeedRank(id: string | number, seed: string | number): number {
  const value = `${seed}:${id}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  // FNV alone leaves adjacent numeric supplier IDs correlated. Avalanche the
  // final bits so equal-weight suppliers receive an even independent rotation.
  hash^=hash>>>16;hash=Math.imul(hash,0x85ebca6b);hash^=hash>>>13;hash=Math.imul(hash,0xc2b2ae35);hash^=hash>>>16;
  return hash >>> 0;
}

export function discoverySeedCompare(firstId: string | number, secondId: string | number, seed: string | number): number {
  return discoverySeedRank(firstId, seed) - discoverySeedRank(secondId, seed)
    || String(firstId).localeCompare(String(secondId));
}

/** Shared ordering also serves full result grids, without a rail's visible cap. */
export function orderDiscoveryItems<T>(items: readonly T[], options: DiscoveryOrder<T>): T[] {
  const compare = (left: T, right: T) => (options.compare?.(left, right) ??
    (options.priority?.(left) ?? 1000) - (options.priority?.(right) ?? 1000))
    || (options.promotionWeight?.(right)??0)-(options.promotionWeight?.(left)??0)
    || discoverySeedCompare(options.id(left), options.id(right), options.seed)
    || String(options.id(left)).localeCompare(String(options.id(right)));
  return options.online ? prioritizeOnlineFirst(items, options.online, compare) : [...items].sort(compare);
}

export function orderDiscoveryRail<T>(items: readonly T[], options: DiscoveryOrder<T> & { limit?: number; rotateEligible?: boolean }): T[] {
  const requestedLimit = options.limit ?? 20;
  const limit = Number.isFinite(requestedLimit) ? Math.max(0, Math.min(20, Math.floor(requestedLimit))) : 20;
  if (options.rotateEligible) {
    const ranked = items.map(item => {
      const id = options.id(item);
      const weight = 1 + (options.promotionWeight?.(item) ?? 0);
      const draw = (discoverySeedRank(id, options.seed) + 1) / 4_294_967_297;
      return { item, id, rank: -Math.log(draw) / weight };
    });
    return ranked.sort((left, right) => left.rank - right.rank || String(left.id).localeCompare(String(right.id)))
      .slice(0, limit).map(entry => entry.item);
  }
  const ordered = orderDiscoveryItems(items, options);
  return ordered.slice(0, limit);
}
