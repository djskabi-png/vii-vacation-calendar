import { PublicRouteLoading } from "./public-route-loading";

export function PlacePageLoading({ world }: { world?: "vacation" | "events" }) {
  return <PublicRouteLoading kind="place" world={world} />;
}
