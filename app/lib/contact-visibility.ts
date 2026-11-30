import type { ControllableWorld } from "./world-availability";

export const contactChannels = ["phone", "whatsapp"] as const;
export type ContactChannel = typeof contactChannels[number];
export type ContactOverride = Partial<Record<ContactChannel, boolean>>;
export type ContactVisibility = {
  worlds: Partial<Record<ControllableWorld, ContactOverride>>;
  suppliers: Record<string, ContactOverride>;
};

export const emptyContactVisibility: ContactVisibility = { worlds: {}, suppliers: {} };

export function supplierContactKey(world: string, placeId: string) {
  const id = placeId.trim().toLowerCase();
  const match = /^(?:vacation|event|events|hourly|rooms|spa|provider|providers|activity|activities|attraction|attractions|trail|trails)-(\d+)$/.exec(id);
  return `${world}:${match?.[1] ?? id}`;
}

export function contactWorld(world: string) {
  switch (world) {
    case "vacations": return "vacation";
    case "rooms": return "hourly";
    case "event": return "events";
    case "activities": return "attractions";
    default: return world;
  }
}

export function isContactVisible(policy: ContactVisibility, world: string, placeId: string, channel: ContactChannel) {
  const normalizedWorld = contactWorld(world);
  return policy.suppliers[supplierContactKey(normalizedWorld, placeId)]?.[channel]
    ?? (Object.hasOwn(policy.worlds, normalizedWorld) ? policy.worlds[normalizedWorld as ControllableWorld]?.[channel] : undefined)
    ?? true;
}
