import { readWorldAvailability } from "../../../lib/world-availability.ts";
import { readCurrentContactVisibility } from "../../../lib/contact-visibility-store.ts";

export async function GET() {
  const [worlds, contacts] = await Promise.all([readWorldAvailability(), readCurrentContactVisibility()]);
  return Response.json({ worlds, contacts, contactsVerified: contacts !== null }, {
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}
