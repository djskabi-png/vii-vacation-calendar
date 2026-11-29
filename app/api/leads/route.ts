import { saveWhatsAppLead } from "../../lib/whatsapp-lead-storage";
import { recordBookingAudit } from "../../lib/operations-audit";
import { deliverJoinReceipt } from "../../lib/join-receipt-email";

import { notifyOperations } from "../../lib/operations-notifications.ts";

const upstream = "https://app.spaplus.co/api/integrations/vii-leads";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = await request.json() as Record<string, unknown>;
  } catch {
    return json({ success: false, error: "invalid_request" }, 400);
  }

  if (payload.honey) return json({ success: true });
  if (!payload.submissionId || !payload.name || !payload.phone || payload.privacyAccepted !== true) {
    return json({ success: false, error: "missing_required_fields" }, 400);
  }

  const isJoinRequest = payload.purpose === "join";
  if (isJoinRequest && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(payload.email || ""))) {
    return json({ success: false, error: "valid_email_required" }, 400);
  }

  const isWhatsAppEnquiry = payload.purpose === "whatsapp_enquiry";
  if (
    isWhatsAppEnquiry &&
    (!payload.placeId ||
      !payload.placeName ||
      (payload.requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(payload.requestedDate))) ||
      (payload.requestedTill && !/^\d{4}-\d{2}-\d{2}$/.test(String(payload.requestedTill))))
  ) {
    return json({ success: false, error: "missing_whatsapp_enquiry_context" }, 400);
  }

  const localReference = String(payload.submissionId);
  const isBookingRequest = payload.purpose === "booking" || payload.purpose === "booking-management";
  if (isWhatsAppEnquiry) {
    try {
      await saveWhatsAppLead(payload, localReference);
    } catch {
      return json({ success: false, error: "lead_storage_unavailable" }, 503);
    }
  }

  const secret = process.env.VII_LEADS_SECRET?.trim();
  if (!secret || secret.length < 32) {
    if (isWhatsAppEnquiry) return json({ success: true, reference: localReference, upstreamDelivered: false });
    return json({ success: false, error: "lead_service_not_configured" }, 503);
  }

  if (isBookingRequest) {
    try {
      await recordBookingAudit({ id: localReference, world: String(payload.world || "unknown"),
        placeId: String(payload.placeId || payload.organization || "unknown"),
        placeName: String(payload.organization || payload.placeName || ""), destination: "vii_leads",
        status: "submission_started", arrivalDate: typeof payload.requestedDate === "string" ? payload.requestedDate : null,
        departureDate: typeof payload.requestedTill === "string" ? payload.requestedTill : null,
        amount: Number.isFinite(Number(payload.expectedTotal)) ? Number(payload.expectedTotal) : null, currency: "ILS" });
    } catch (error) {
      console.error("VII booking audit unavailable before lead submission", error);
      return json({ success: false, error: "booking_audit_unavailable" }, 503);
    }
  }

  try {
    const forwardedPayload = { ...payload };
    delete forwardedPayload.notificationRequest;
    const response = await fetch(upstream, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-VII-Leads-Secret": secret,
      },
      body: JSON.stringify({
        ...forwardedPayload,
        sourceSite: "vii.co.il",
        sourceHost: "vii.spaplus.co",
        sourceBrand: "VII",
        ...(isWhatsAppEnquiry
          ? {
              notificationRequest: {
                channel: "sms",
                recipientSource: "verified_place_contact",
                template: "vii_whatsapp_lead",
              },
            }
          : {}),
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const result = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !result?.success) {
      if (isBookingRequest) {
        try { await recordBookingAudit({ id: localReference, world: String(payload.world || "unknown"),
          placeId: String(payload.placeId || payload.organization || "unknown"), placeName: String(payload.organization || payload.placeName || ""),
          destination: "vii_leads", status: "lead_service_rejected" }); } catch (auditError) { console.error("VII rejected booking audit update unavailable", auditError); }
      }
      if (isWhatsAppEnquiry) return json({ success: true, reference: localReference, upstreamDelivered: false });
      return json({ success: false, error: "upstream_rejected" }, 502);
    }
    const reference = isWhatsAppEnquiry ? localReference : String(result.reference || payload.submissionId);
    if (isBookingRequest) {
      try {
        await recordBookingAudit({ id: reference, world: String(payload.world || "unknown"),
          placeId: String(payload.placeId || payload.organization || "unknown"),
          placeName: String(payload.organization || ""), destination: "vii_leads", status: "lead_service_accepted",
          arrivalDate: typeof payload.requestedDate === "string" ? payload.requestedDate : null,
          departureDate: typeof payload.requestedTill === "string" ? payload.requestedTill : null,
          amount: Number.isFinite(Number(payload.expectedTotal)) ? Number(payload.expectedTotal) : null, currency: "ILS" });
      } catch (error) { console.error("VII lead booking audit unavailable after acceptance", error); }
    }
    if (payload.purpose === "booking") await notifyOperations("booking", reference);
    const upstreamEmailDelivered = result.emailDelivered === true;
    const localReceipt = isJoinRequest && !upstreamEmailDelivered
      ? await deliverJoinReceipt({
          submissionId: localReference,
          email: String(payload.email || ""),
          name: String(payload.name || ""),
          organization: String(payload.organization || ""),
          world: String(payload.world || ""),
          reference,
        })
      : null;
    const emailDelivered = upstreamEmailDelivered || localReceipt?.status === "sent";
    if (isJoinRequest && !emailDelivered) {
      console.error("VII join receipt not confirmed", { reference, status: localReceipt?.status || "upstream_unconfirmed", reason: localReceipt && "reason" in localReceipt ? localReceipt.reason : null });
    }
    return json({
      success: true,
      reference,
      upstreamDelivered: true,
      emailDelivered,
      emailDeliveryStatus: upstreamEmailDelivered ? "upstream_confirmed" : localReceipt?.status || "not_requested",
    });
  } catch {
    if (isBookingRequest) {
      try { await recordBookingAudit({ id: localReference, world: String(payload.world || "unknown"),
        placeId: String(payload.placeId || payload.organization || "unknown"), placeName: String(payload.organization || payload.placeName || ""),
        destination: "vii_leads", status: "status_unknown" }); } catch (auditError) { console.error("VII uncertain lead booking audit update unavailable", auditError); }
    }
    if (isWhatsAppEnquiry) return json({ success: true, reference: localReference, upstreamDelivered: false });
    return json({ success: false, error: "upstream_unavailable" }, 502);
  }
}
