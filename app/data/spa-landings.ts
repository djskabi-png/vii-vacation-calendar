import type { DiscoveryItem } from "./world-data";

type SpaLandingDefinition = {
  id: string;
  slug: string;
  label: string;
  title: string;
  description: string;
  terms: readonly string[];
};

export const spaLandings = [
  { id: "hotel", slug: "hotel-spa", label: "ספא בבית מלון", title: "ספא בבתי מלון בישראל", description: "מתחמי ספא בבתי מלון עם טיפולים, מתקנים וחבילות שאפשר להשוות לפי אזור.", terms: ["מלון"] },
  { id: "lodging", slug: "spa-with-lodging", label: "ספא עם לינה", title: "ספא עם לינה", description: "בתי ספא עם אפשרות לשלב לינה בחופשה.", terms: ["חבילת לינה", "חבילות לינה", "לינה", "ללון"] },
  { id: "hourly-room", slug: "spa-hourly-room", label: "ספא עם חדר לכמה שעות", title: "ספא עם חדר לפי שעה", description: "בתי ספא המציעים חבילה עם חדר פרטי למספר שעות.", terms: ["חדר לפי שעה", "ספא לפי שעה", "אירוח לפי שעה", "סוויטה לפי שעה"] },
  { id: "boutique", slug: "boutique-spa", label: "ספא בוטיק או פרטי", title: "ספא בוטיק וספא פרטי", description: "בתי ספא בוטיק ומתחמים פרטיים לחוויה שקטה, אישית וזוגית.", terms: ["בוטיק", "פרטי", "סוויטה פרטית"] },
  { id: "pool", slug: "spa-with-pool", label: "בריכה", title: "ספא עם בריכה", description: "מתחמי ספא עם בריכה וחבילות טיפול שאפשר להשוות במקום אחד.", terms: ["בריכה", "בריכות"] },
  { id: "indoor-pool", slug: "spa-with-indoor-pool", label: "בריכה מקורה", title: "ספא עם בריכה מקורה", description: "בתי ספא עם בריכה מקורה וחבילות טיפול לפי אזור.", terms: ["בריכה פנימית", "בריכה מקורה"] },
  { id: "outdoor-pool", slug: "spa-with-outdoor-pool", label: "בריכה חיצונית", title: "ספא עם בריכה חיצונית", description: "בתי ספא עם בריכה חיצונית וחבילות טיפול לפי אזור.", terms: ["בריכה חיצונית"] },
  { id: "heated-pool", slug: "spa-with-heated-pool", label: "בריכה מחוממת", title: "ספא עם בריכה מחוממת", description: "בתי ספא עם בריכה מחוממת וחבילות טיפול לפי אזור.", terms: ["בריכה מחוממת"] },
  { id: "hammam", slug: "spa-with-hammam", label: "חמאם טורקי", title: "ספא עם חמאם טורקי", description: "בתי ספא עם חמאם טורקי וחבילות טיפול לפי אזור.", terms: ["חמאם טורקי"] },
  { id: "jacuzzi", slug: "spa-with-jacuzzi", label: "ג׳קוזי", title: "ספא עם ג׳קוזי", description: "בתי ספא וחבילות פינוק הכוללים ג׳קוזי כחלק מהחוויה.", terms: ["ג׳קוזי", "ג'קוזי"] },
  { id: "sauna", slug: "spa-with-sauna", label: "סאונה", title: "ספא עם סאונה", description: "מתחמי ספא עם סאונה יבשה, רטובה או מתקני חום מאומתים.", terms: ["סאונה", "סאונות"] },
  { id: "gym", slug: "spa-with-gym", label: "חדר כושר", title: "ספא עם חדר כושר", description: "מתחמי ספא המשלבים טיפולים וגישה לחדר כושר.", terms: ["חדר כושר"] },
  { id: "couples", slug: "couples-spa", label: "חבילה זוגית", title: "חבילות ספא זוגיות", description: "חבילות ספא לזוגות עם טיפולים ומתקנים שמתאימים ליום משותף.", terms: ["זוג", "זוגי", "זוגיות"] },
  { id: "day-pass", slug: "spa-day", label: "יום כיף", title: "יום כיף בספא", description: "חבילות יום כיף עם כניסה למתקני הספא. בחלק מהחבילות כלולה גם ארוחה.", terms: ["יום כיף"] },
  { id: "meal", slug: "spa-with-meal", label: "חבילה עם ארוחה", title: "חבילות ספא עם ארוחה", description: "חבילות ספא המשלבות טיפול עם ארוחה או ארוחת בוקר.", terms: ["ארוחה", "ארוחת בוקר"] },
] as const satisfies readonly SpaLandingDefinition[];

export type SpaLanding = (typeof spaLandings)[number];

export function getSpaLanding(slug: string | undefined) {
  return spaLandings.find((landing) => landing.slug === slug);
}

export function spaLandingHref(landing: SpaLanding) {
  return `/spas/${landing.slug}`;
}

export function spaItemMatches(item: DiscoveryItem, landing: SpaLanding) {
  if (landing.id === "day-pass") return Boolean(item.spaPackagePrices?.["day-pass"]?.length);
  if (landing.id === "meal") return Boolean(item.spaMealPrices?.all.length);
  if (["indoor-pool", "outdoor-pool", "heated-pool", "hammam"].includes(landing.id) && !Array.isArray(item.spaFacilityTerms)) return false;
  if (["pool", "indoor-pool", "outdoor-pool", "heated-pool", "hammam", "jacuzzi", "sauna", "gym"].includes(landing.id) && Array.isArray(item.spaFacilityTerms)) {
    return item.spaFacilityTerms.some(label => landing.terms.some(term => label.includes(term)));
  }
  const text = `${item.name} ${item.filterText ?? item.description} ${item.features.join(" ")} ${(item.searchTerms || []).join(" ")}`;
  if (landing.id === "lodging") return spaHasLodging(text);
  if (landing.id === "hourly-room") return spaHasHourlyRoom(text);
  return landing.terms.some((term) => text.includes(term));
}

export function spaHasLodging(text: string) {
  const positive = text.replace(/(?:ללא|בלי|אין|לא כולל(?:ת|ים|ות)?|אינה כוללת|אינן כוללות|אינם כוללים)\s+(?:אפשרות\s+)?לינה/g, "").replace(/לינה\s+(?:לא|אינה)\s+כלולה/g, "");
  return /(?<![א-ת])(?:לינה|ללון)(?![א-ת])/.test(positive);
}
export function spaHasHourlyRoom(text: string) {
  const positive = text.replace(/(?:ללא|בלי|אין)\s+חדר[^.,;\n]{0,60}/g, "");
  return /(?:חדר(?:ים)?|סוויטה)\s+(?:(?:פרטי|לשימוש יומי|אירוח)\s+)?(?:למשך\s+)?(?:[1-9]\d?\s*שעות|שעתיים|לשעה|לפי שעה)/.test(positive);
}
export function spaSourceServiceTerms(source: { shortDescription?: string; about?: unknown; packages: { title: string }[] }) {
  const text = [source.shortDescription, typeof source.about === "string" ? source.about : Array.isArray(source.about) ? source.about.filter(part => typeof part === "string").join(" ") : "", ...source.packages.map(pack => pack.title)].join(" ");
  return [...(spaHasLodging(text) ? ["לינה"] : []), ...(spaHasHourlyRoom(text) ? ["חדר לפי שעה"] : [])];
}
