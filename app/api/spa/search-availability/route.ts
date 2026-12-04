import { spaSearchDateMode } from "../../../lib/spa-deal-window.ts";
import { readSpaSearchAvailability } from "../../../lib/spa-search-availability.ts";

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") || "";
  const mode = spaSearchDateMode(date);
  const noStore = { "Cache-Control": "no-store" };
  if (mode === "browse") return Response.json({ mode }, { headers: noStore });
  if (mode === "invalid") return Response.json({ error: "invalid_date" }, { status: 400, headers: noStore });

  try {
    const { seed, cacheStatus } = await readSpaSearchAvailability(date);
    return Response.json({ mode, availableSiteIds: seed.availableSiteIds }, {
      headers: { "Cache-Control": "private, max-age=30", "X-VII-Discovery-Cache": cacheStatus },
    });
  } catch {
    return Response.json({ error: "availability_unavailable" }, { status: 503, headers: noStore });
  }
}
