"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { HomeEntryNavigation } from "./home-entry-navigation";
import type { HomeEntryDeals } from "../lib/home-deals-snapshot";
import type { ControllableWorld, WorldAvailability } from "../lib/world-availability";
import { contactVisibilityChangedEvent, emptyContactVisibility, isContactVisible, worldAvailabilityStorageKey, type ContactVisibility } from "../lib/contact-visibility";

const Context = createContext<WorldAvailability | null>(null);
const ContactsContext = createContext({ policy: emptyContactVisibility, whatsappVerified: false });

export function WorldAvailabilityProvider({ initial, initialContacts = emptyContactVisibility, enableHomeEntry = false, homeEntryDeals, children }: { initial: WorldAvailability; initialContacts?: ContactVisibility; enableHomeEntry?: boolean; homeEntryDeals?: HomeEntryDeals | null; children: React.ReactNode }) {
  const [state, setState] = useState(initial);
  const [contacts, setContacts] = useState(initialContacts);
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const pathname = usePathname();
  const activeRequest = useRef<AbortController>(null);
  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setVerifiedPath(null);
    try {
      const response = await fetch("/api/content/world-availability", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      if (!response.ok) return;
      const next = await response.json() as { worlds?: WorldAvailability; contacts?: ContactVisibility | null; contactsVerified?: boolean };
      if (controller.signal.aborted) return;
      if (next.worlds) setState(next.worlds);
      if (next.contactsVerified && next.contacts) {
        setContacts(next.contacts);
        setVerifiedPath(pathname);
      }
    } catch { /* Keep phone visibility and withhold WhatsApp until a current read succeeds. */ }
  }, [pathname]);
  useEffect(() => {
    void refresh();
    return () => activeRequest.current?.abort();
  }, [refresh]);
  useEffect(() => {
    const update = (event: Event) => {
      const next = (event as CustomEvent<WorldAvailability>).detail;
      if (next) setState(next);
    };
    const storage = (event: StorageEvent) => {
      if (event.key === worldAvailabilityStorageKey) void refresh();
    };
    const focus = () => void refresh();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) void refresh(); };
    window.addEventListener("vii-world-availability", update);
    window.addEventListener(contactVisibilityChangedEvent, focus);
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("vii-world-availability", update);
      window.removeEventListener(contactVisibilityChangedEvent, focus);
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pageshow", restore);
    };
  }, [refresh]);
  const whatsappVerified = verifiedPath !== null && verifiedPath === pathname;
  // Keep the home experience behind this existing client reference for open tabs across releases.
  return <Context.Provider value={state}><ContactsContext.Provider value={{ policy: contacts, whatsappVerified }}>
    {enableHomeEntry ? <HomeEntryNavigation vacationEnabled={state.vacation} deals={homeEntryDeals}>{children}</HomeEntryNavigation> : children}
  </ContactsContext.Provider></Context.Provider>;
}

export function useContactVisibility(world: string, placeId: string) {
  const { policy, whatsappVerified } = useContext(ContactsContext);
  return {
    phone: isContactVisible(policy, world, placeId, "phone"),
    whatsapp: whatsappVerified && isContactVisible(policy, world, placeId, "whatsapp"),
  };
}

export function useWorldAvailability() {
  const state = useContext(Context);
  const enabled = (world: string) => state?.[world as ControllableWorld] !== false;
  const allowsWorldLink = (href: string) => {
    const path = href.replace(/^\/(en|fr|ru)(?=\/|$)/, "");
    if (/^\/gift-card(?:[/?#]|$)/.test(path)) return enabled("gift-card");
    if (/^\/(?:attractions|activities)(?:[/?#]|$)/.test(path)) return enabled("attractions");
    return true;
  };
  return { state, enabled, allowsWorldLink };
}
