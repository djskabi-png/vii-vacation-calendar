import { worldTopicMedia } from "./world-topic-media.ts";

export type EventHeroPresentation = {
  title: string;
  description: string;
  eyebrow: string;
  proof: string[];
  heroImages: { src: string; alt: string }[];
};

export const defaultEventHero: EventHeroPresentation = {
  title: "מקומות לאירועים בישראל",
  description: "בוחרים אזור, תאריך וכמות משתתפים ומוצאים מקום שמתאים בדיוק לאירוע שלכם.",
  eyebrow: "מוצאים מקום לחגוג בו",
  proof: ["מקומות בכל הארץ", "חיפוש לפי כמות וסוג אירוע", "השוואה במקום אחד"],
  heroImages: [worldTopicMedia.events],
};
