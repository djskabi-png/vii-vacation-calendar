import { acceptedBusinessAmenities, fetchLiveBusinessAmenities, type LiveBusinessAmenities } from "../../../lib/live-business-amenities.ts";
import { supplierToken } from "../../../lib/vii-supplier-token.ts";

const publicCache = {
  // The accepted-generation-aware D1 cache owns weekly freshness. An outer
  // URL-only cache could revive an amenity after its source revision changed,
  // or extend the source hard expiry without checking catalog membership.
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function businessAmenitiesResponse(request: Request, dependencies: {
  token: () => Promise<string>;
  load: (supplierId: number, token: string) => Promise<LiveBusinessAmenities>;
  accepted?: (supplierId: number) => Promise<LiveBusinessAmenities | null>;
}) {
  const url = new URL(request.url);
  const supplierId = Number(url.searchParams.get("id"));
  if ([...url.searchParams.keys()].some((key) => !["id", "v"].includes(key))
      || (url.searchParams.has("v") && url.searchParams.get("v") !== "3")
      || !Number.isSafeInteger(supplierId) || supplierId <= 0) {
    return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  }
  try {
    const token = await dependencies.token();
    if (!token) throw new Error("supplier_token_unavailable");
    const result = await dependencies.load(supplierId, token);
    return Response.json({ supplierId, ...result }, { headers: publicCache });
  } catch {
    const accepted = await dependencies.accepted?.(supplierId).catch(() => null);
    if (accepted) return Response.json({ supplierId, ...accepted }, { headers: publicCache });
    return Response.json({ error: "amenities_temporarily_unavailable" }, { status: 503, headers: noStore });
  }
}

export async function GET(request: Request) {
  return businessAmenitiesResponse(request, {
    token: supplierToken,
    load: (supplierId, token) => fetchLiveBusinessAmenities({ supplierId, token }),
    accepted: acceptedBusinessAmenities,
  });
}
