"use client";
import { Children, type ReactNode } from "react";
import { HomeSliderControls } from "./home-slider-controls";
import { orderPlaceRailChildren, placeRailKey } from "../lib/place-rail-children";
import { useDocumentSeed } from "./use-document-seed";
import { useRailRefreshOrder } from "./use-rail-refresh-order";

// Keep the established desktop grid. Mobile uses the same bounded controls
// Semantic rails keep their order. Static place rails opt into refresh rotation.
export function HomeMobileRail({ id, label, className, children, shufflePlaces = false, placeLimit }: {
  id: string; label: string; className: string; children: ReactNode; shufflePlaces?: boolean; placeLimit?: number;
}) {
  const seed = useDocumentSeed(false);
  const rendered = !shufflePlaces ? children : seed === "0"
    ? Children.toArray(children).slice(0, placeLimit ?? 20)
    : orderPlaceRailChildren(children, `${seed}:${id}`, placeLimit);
  const rotated = useRailRefreshOrder(shufflePlaces && seed !== "0" ? id : null, Array.isArray(rendered) ? rendered : [], placeRailKey);
  return <>
    <div className="home-mobile-rail-controls"><HomeSliderControls railId={id} label={label} /></div>
    <div id={id} className={`${className} home-mobile-rail`} data-horizontal-rail aria-label={label}>{shufflePlaces ? rotated : rendered}</div>
  </>;
}
