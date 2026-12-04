import { spaSearchAvailabilityResponse } from "../../../lib/spa-search-availability.ts";

export function GET(request: Request) {
  return spaSearchAvailabilityResponse(new URL(request.url).searchParams.get("date") || "");
}
