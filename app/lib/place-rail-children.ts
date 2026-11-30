import { Children, isValidElement, type ReactNode } from "react";
import { orderDiscoveryRail } from "./discovery-slider-order";

export function placeRailKey(item: ReactNode) {
  return isValidElement(item) ? String(item.key) : String(item);
}

// Opt-in for static place/trail recommendations only. They have no verified
// dated booking badge. Quote-bearing rails order their real data/proof directly.
export function orderPlaceRailChildren(children: ReactNode, seed: string, limit?: number) {
  return orderDiscoveryRail(Children.toArray(children), {
    id: placeRailKey,
    seed, limit, rotateEligible: true,
  });
}
