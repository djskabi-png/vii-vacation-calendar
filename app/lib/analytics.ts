type PhoneRevealDetails = {
  placeId: string;
  placeName: string;
  world: string;
  placement: "property_card" | "discovery_card" | "event_card" | "event_detail" | "floating_detail";
};

export type PhoneClickDetails = {
  placeId: string;
  placeName: string;
  world: string;
  placement: string;
};

export type MapInteractionDetails = {
  action: "open" | "close" | "marker_select" | "search_area";
  world: "vacation" | "events" | "spa" | "hourly" | "activities";
  resultCount: number;
  placeId?: string;
};

// Map measurement is deliberately anonymous. It records only the product
// action and result context, never coordinates, typed locations or contact
// details. The internal event helps QA; analytics receives it only after the
// visitor has granted the full cookie choice.
export function trackMapInteraction(details: MapInteractionDetails) {
  if (typeof window === "undefined") return;
  const eventDetails = {
    event: "vii_map_interaction",
    map_action: details.action,
    world: details.world,
    result_count: details.resultCount,
    ...(details.placeId ? { place_id: details.placeId } : {}),
    page_path: `${window.location.pathname}${window.location.search}`,
  };
  window.dispatchEvent(new CustomEvent("vii:map-interaction", { detail: eventDetails }));
  if (window.localStorage.getItem("vii-cookie-choice") === "all") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(eventDetails);
  }
}

// A tel-link click is intent, not a completed call or a phone reveal. Keep the
// supplier's virtual-number routing intact and emit nothing merely on render.
export function trackPhoneClick(details: PhoneClickDetails) {
  if (typeof window === "undefined") return;
  try {
    if (window.localStorage.getItem("vii-cookie-choice") !== "all") return;
    const event = { event: "vii_phone_click", place_id: details.placeId, place_name: details.placeName, world: details.world, placement: details.placement, page_path: window.location.pathname };
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(event);
    window.dispatchEvent(new CustomEvent("vii:phone-click", { detail: event }));
    trackBusinessEvent("phone_click", details);
  } catch { /* Optional measurement must never interrupt a native tel link. */ }
}

type WhatsAppLeadDetails = {
  placeId: string;
  placeName: string;
  world: string;
  reference: string;
};

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

const businessSession = () => { const key = "vii-business-session"; let id = sessionStorage.getItem(key); if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(key, id); } return id; };
export function trackBusinessEvent(name: "impression" | "page_view" | "phone_reveal" | "phone_click" | "whatsapp_lead" | "whatsapp_handoff" | "booking_request", details: { placeId: string; placeName: string; world: string }) {
  if (typeof window === "undefined" || window.localStorage.getItem("vii-cookie-choice") !== "all") return;
  const event = { eventId: crypto.randomUUID(), name, ...details, pagePath: `${window.location.pathname}${window.location.search}`, sessionId: businessSession() };
  void fetch("/api/analytics/business", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(event), keepalive: true, credentials: "same-origin" }).catch(() => undefined);
}

export function trackBookingReceipt(details: { reference: string; status: "confirmed" | "pending_approval" | "lead_accepted";
  placeId: string; placeName: string; world: string; value?: number | null; currency?: string }) {
  if (typeof window === "undefined" || !details.reference) return;
  const dedupeKey = `vii-booking-receipt:${details.reference}:${details.status}`;
  if (window.sessionStorage.getItem(dedupeKey)) return;
  window.sessionStorage.setItem(dedupeKey, new Date().toISOString());
  const eventDetails = {
    event: details.status === "confirmed" ? "vii_booking_confirmed" : "vii_booking_request_accepted",
    transaction_id: details.reference,
    booking_status: details.status,
    place_id: details.placeId,
    place_name: details.placeName,
    world: details.world,
    value: Number.isFinite(details.value) ? details.value : undefined,
    currency: details.currency || "ILS",
    page_path: `${window.location.pathname}${window.location.search}`,
  };
  window.dispatchEvent(new CustomEvent("vii:booking-receipt", { detail: eventDetails }));
  if (window.localStorage.getItem("vii-cookie-choice") === "all") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(eventDetails);
  }
}

export function trackPhoneReveal(details: PhoneRevealDetails) {
  if (typeof window === "undefined") return;

  const eventDetails = {
    event: "vii_phone_reveal",
    place_id: details.placeId,
    place_name: details.placeName,
    world: details.world,
    placement: details.placement,
    page_path: `${window.location.pathname}${window.location.search}`,
  };

  window.dispatchEvent(new CustomEvent("vii:phone-reveal", { detail: eventDetails }));

  if (window.localStorage.getItem("vii-cookie-choice") === "all") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(eventDetails);
    trackBusinessEvent("phone_reveal", details);
  }
}

export function trackWhatsAppLeadSaved(details: WhatsAppLeadDetails) {
  if (typeof window === "undefined") return;

  const eventDetails = {
    event: "vii_whatsapp_lead_saved",
    place_id: details.placeId,
    place_name: details.placeName,
    world: details.world,
    lead_reference: details.reference,
    page_path: `${window.location.pathname}${window.location.search}`,
  };

  window.dispatchEvent(new CustomEvent("vii:whatsapp-lead-saved", { detail: eventDetails }));

  if (window.localStorage.getItem("vii-cookie-choice") === "all") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(eventDetails);
    trackBusinessEvent("whatsapp_lead", details);
  }
}

export function trackWhatsAppHandoff(details: Omit<WhatsAppLeadDetails, "reference"> & { reference?: string }) {
  if (typeof window === "undefined") return;
  const eventDetails = {
    event: "vii_whatsapp_handoff",
    place_id: details.placeId,
    place_name: details.placeName,
    world: details.world,
    lead_reference: details.reference,
    page_path: `${window.location.pathname}${window.location.search}`,
  };
  window.dispatchEvent(new CustomEvent("vii:whatsapp-handoff", { detail: eventDetails }));
  if (window.localStorage.getItem("vii-cookie-choice") === "all") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(eventDetails);
    trackBusinessEvent("whatsapp_handoff", details);
  }
}

let adminSearchCaptureCheck: Promise<boolean> | null = null;

async function searchCapturePrivacy() {
  try {
    if (window.localStorage.getItem("vii-cookie-choice") === "all") {
      return { consentState: "granted" as const, adminTestOnly: false };
    }
  } catch { return null; }
  adminSearchCaptureCheck ||= fetch("/api/analytics/search", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  }).then((response) => response.status === 204).catch(() => false);
  return await adminSearchCaptureCheck
    ? { consentState: "denied_or_unset" as const, adminTestOnly: true }
    : null;
}

async function captureSearchEvent(makeEvent: () => Record<string, unknown> | null) {
  const privacy = await searchCapturePrivacy();
  if (!privacy) return;
  const event = makeEvent();
  if (!event) return;
  await fetch("/api/analytics/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...event, ...privacy }),
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => undefined);
}

export function trackSearchSubmitted(details: { world: "vacation" | "events" | "spa" | "hourly"; location: string; hasDate: boolean }) {
  if (typeof window === "undefined") return;
  void captureSearchEvent(() => ({ eventId: crypto.randomUUID(), world: details.world, location: details.location.slice(0, 80), hasDate: details.hasDate }));
}

const trackedSearchResults = new Set<string>();

export function trackSearchResults(details: {
  world: "vacation" | "events" | "spa" | "hourly";
  location: string;
  hasDate: boolean;
  resultCount: number;
  filters: Record<string, string | number | boolean>;
}) {
  if (typeof window === "undefined") return;
  const pagePath = `${window.location.pathname}${window.location.search}`;
  void captureSearchEvent(() => {
    try {
      const signature = JSON.stringify({ pagePath, resultCount: details.resultCount, filters: details.filters, consent: window.localStorage.getItem("vii-cookie-choice") });
      if (trackedSearchResults.has(signature)) return null;
      const key = "vii-search-session";
      let sessionId = window.sessionStorage.getItem(key);
      if (!sessionId) {
        sessionId = crypto.randomUUID();
        window.sessionStorage.setItem(key, sessionId);
      }
      trackedSearchResults.add(signature);
      return { eventId: crypto.randomUUID(), sessionId, pagePath, ...details };
    } catch { return null; }
  });
}
