import { Children, isValidElement, type ReactNode } from "react";
import { orderDiscoveryRail } from "./discovery-slider-order";

// Opt-in for static place/trail recommendations only. They have no verified
// dated booking badge. Quote-bearing rails order their real data/proof directly.
export function orderPlaceRailChildren(children: ReactNode, seed: string, limit?: number) {
  return orderDiscoveryRail(Children.toArray(children), {
    id: item => isValidElement(item) ? String(item.key) : String(item),
    seed, limit, rotateEligible: true,
  });
}
