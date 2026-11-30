"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ControllableWorld, WorldAvailability } from "../lib/world-availability";
import { emptyContactVisibility, isContactVisible, type ContactVisibility } from "../lib/contact-visibility";

const Context = createContext<WorldAvailability | null>(null);
const ContactsContext = createContext<ContactVisibility>(emptyContactVisibility);

export function WorldAvailabilityProvider({ initial, initialContacts = emptyContactVisibility, children }: { initial: WorldAvailability; initialContacts?: ContactVisibility; children: React.ReactNode }) {
  const [state, setState] = useState(initial);
  const [contacts, setContacts] = useState(initialContacts);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/content/world-availability", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return;
      const next = await response.json() as { worlds?: WorldAvailability; contacts?: ContactVisibility };
      if (next.worlds) setState(next.worlds);
      if (next.contacts) setContacts(next.contacts);
    } catch { /* Keep the current settings on an interrupted network read. */ }
  }, []);
  useEffect(() => {
    const update = (event: Event) => {
      const next = (event as CustomEvent<WorldAvailability>).detail;
      if (next) setState(next);
    };
    const storage = (event: StorageEvent) => {
      if (event.key === "vii-world-availability") void refresh();
    };
    const focus = () => void refresh();
    window.addEventListener("vii-world-availability", update);
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    void refresh();
    return () => {
      window.removeEventListener("vii-world-availability", update);
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  return <Context.Provider value={state}><ContactsContext.Provider value={contacts}>{children}</ContactsContext.Provider></Context.Provider>;
}

export function useContactVisibility(world: string, placeId: string) {
  const policy = useContext(ContactsContext);
  return {
    phone: isContactVisible(policy, world, placeId, "phone"),
    whatsapp: isContactVisible(policy, world, placeId, "whatsapp"),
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
