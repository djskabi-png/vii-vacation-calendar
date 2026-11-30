import type { ContactChannel } from "../lib/contact-visibility";
import type { ControllableWorld } from "../lib/world-availability";

export const contactWorldLabels: Record<ControllableWorld, string> = {
  vacation: "נופש", events: "אירועים", corporate: "אירועי חברה", spa: "ספא",
  hourly: "חדרים לפי שעה", providers: "ספקים", trails: "מסלולים", attractions: "אטרקציות", "gift-card": "גיפט קארד",
};

export const contactChannelLabels: Record<ContactChannel, string> = { phone: "טלפון", whatsapp: "וואטסאפ" };
