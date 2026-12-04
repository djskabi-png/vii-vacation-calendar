import { worldTopicMedia } from "./world-topic-media.ts";
import type { WorldLandingFaq } from "./world-landing-faq.ts";

export const managedWorldLandingTypes = ["hourly", "providers", "attractions", "trails", "spa"] as const;
export type ManagedWorldLandingType = typeof managedWorldLandingTypes[number];
type HeroImage = { src: string; alt: string };

export type WorldLandingPresentation = {
  title: string;
  description: string;
  eyebrow: string;
  proof: [string, string, string];
  heroImages: [HeroImage];
  faqs?: WorldLandingFaq[];
};

export const defaultWorldLandingPresentations: Record<ManagedWorldLandingType, WorldLandingPresentation> = {
  spa: {
    title: "בתי ספא בישראל", description: "בוחרים אזור, תאריך וסוג חוויה ומוצאים את הספא שמתאים לכם.",
    eyebrow: "הפסקה טובה מתחילה כאן", proof: ["מחירים וחבילות במקום אחד", "חיפוש לפי אזור וחוויה", "הכל במקום אחד"],
    heroImages: [worldTopicMedia.spa]
  },
  hourly: {
    title: "חדרים לפי שעה בישראל",
    description: "בוחרים אזור ומוצאים מקום פרטי ונעים לשהייה קצרה, בלי להזמין לילה שלם.",
    eyebrow: "כמה שעות שהן רק שלכם",
    proof: ["מקומות מאומתים", "חיפוש לפי אזור ומחיר", "יצירת קשר ישירה"],
    heroImages: [worldTopicMedia.hourly]
  },
  providers: {
    title: "ספקים לאירוח ולאירועים",
    description: "שפים, מוזיקה, צילום, עיצוב ופעילויות שמגיעים אל המקום והופכים רעיון לחוויה שלמה.",
    eyebrow: "האנשים שעושים את החוויה",
    proof: ["ספקים שנבדקו", "שירותים בכל הארץ", "הכל במקום אחד"],
    heroImages: [worldTopicMedia.providers]
  },
  attractions: {
    title: "אטרקציות בישראל",
    description: "בוחרים אזור וסוג פעילות ומוצאים חוויה שמתאימה בדיוק להרכב ולקצב שלכם.",
    eyebrow: "יוצאים לעשות משהו שזוכרים",
    proof: ["פעילויות בכל הארץ", "התאמה לפי הרכב", "פרטים ברורים מראש"],
    heroImages: [worldTopicMedia.attractions]
  },
  trails: {
    title: "מסלולי טיול בישראל למטייל העצמאי",
    description: "מפלים, מעיינות, חופים, יערות ומדבר. בוחרים לפי אזור, זמן ודרגת קושי ויוצאים עם תוכנית ברורה.",
    eyebrow: "יוצאים מהצימר. נכנסים לישראל היפה.",
    proof: ["מידע ממקורות רשמיים", "בחירה לפי קושי וזמן", "דגשי בטיחות בכל מסלול"],
    heroImages: [worldTopicMedia.trails]
  }
};
