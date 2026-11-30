import { readWorldAvailability } from "../../../lib/world-availability.ts";
import { readContactVisibility } from "../../../lib/contact-visibility-store.ts";

export async function GET() {
  const [worlds, contacts] = await Promise.all([readWorldAvailability(), readContactVisibility({ fresh: true })]);
  return Response.json({ worlds, contacts }, {
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}
