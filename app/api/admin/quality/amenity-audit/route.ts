import { authorizedAdminSession } from "../../../../lib/admin-session.ts";
import { readAmenityParity, startAmenityParity, stepAmenityParity } from "../../../../lib/place-amenity-parity.ts";
import { requiredRuntimeDatabase } from "../../../../lib/runtime-database.ts";
import type { R2Bucket } from "../../../../../types/cloudflare-runtime";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const validId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
const administrator = (request: Request) => authorizedAdminSession(request).catch(() => null);

async function runtime() {
  const runtimeName = "cloudflare:workers";
  const { env } = await import(/* @vite-ignore */ runtimeName);
  const services = env as { UPLOADS?: R2Bucket; SERGEY_VII_API_TOKEN?: string; SPAPLUS_VII_API_KEY?: string };
  if (!services.UPLOADS) throw new Error("audit_storage_unavailable");
  return { db: await requiredRuntimeDatabase("quality_database_unavailable"), bucket: services.UPLOADS, env: services };
}

export async function GET(request: Request) {
  if (!await administrator(request)) return fail("forbidden", 403);
  const parameters = new URL(request.url).searchParams;
  const id = parameters.get("id") || undefined;
  const q = parameters.get("q") || "";
  const offset = parameters.get("offset") || "0";
  const view = parameters.get("view") || "gap";
  if (id && !validId(id) || q.length > 80 || !/^\d{1,5}$/.test(offset) || !["gap", "review", "all"].includes(view)) return fail("invalid_request", 400);
  const all = parameters.get("download") === "1";
  try {
    const { bucket } = await runtime();
    const result = await readAmenityParity(bucket, { id, q, offset: Number(offset), all, view, completed: parameters.get("completed") === "1" });
    if (!all) return Response.json(result, { headers });
    if (!result) return fail("audit_not_found", 404);
    const { rows, ...manifest } = result;
    return new Response([JSON.stringify(manifest), ...rows.map(row => JSON.stringify(row))].join("\n") + "\n", { headers: {
      ...headers, "Content-Type": "application/x-ndjson", "Content-Disposition": `attachment; filename="vii-amenity-audit-${result.id}.ndjson"`,
    } });
  } catch (error) {
    console.error("VII amenity audit report unavailable", error instanceof Error ? error.name : "unknown");
    return fail("audit_unavailable", 503);
  }
}

export async function POST(request: Request) {
  if (!await administrator(request) || request.headers.get("origin") !== new URL(request.url).origin) return fail("forbidden", 403);
  let action: unknown;
  let id: unknown;
  try {
    const text = await request.text();
    if (text.length > 500) return fail("invalid_request", 400);
    ({ action, id } = JSON.parse(text));
  } catch {
    return fail("invalid_request", 400);
  }
  if (action !== "start" && (action !== "step" || typeof id !== "string" || !validId(id))) return fail("invalid_request", 400);
  try {
    const service = await runtime();
    const result = action === "start" ? await startAmenityParity(service, 24 * 60 * 60_000) : await stepAmenityParity(service, id as string);
    return Response.json(result, { headers });
  } catch (error) {
    console.error("VII amenity audit batch unavailable", error instanceof Error ? error.name : "unknown");
    return fail("audit_unavailable", 503);
  }
}
