import { normalizedAmenityLabel } from "../lib/supplier-amenity-filters.ts";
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

const spaFacilityLabels: Partial<Record<SpaLanding["id"], readonly string[]>> = {
  pool: ["בריכה", "בריכות", "בריכת שחייה", "בריכת ילדים", "בריכה חיצונית", "בריכה חיצונית מחוממת", "בריכה פנימית", "בריכה מקורה", "בריכה מחוממת", "בריכה מחוממת ומקורה"],
  "indoor-pool": ["בריכה פנימית", "בריכה מקורה", "בריכה מחוממת ומקורה"],
  "outdoor-pool": ["בריכה חיצונית", "בריכה חיצונית מחוממת"],
  "heated-pool": ["בריכה מחוממת", "בריכה מחוממת ומקורה", "בריכה חיצונית מחוממת"],
  hammam: ["חמאם טורקי"],
  jacuzzi: ["ג׳קוזי", "ג׳קוזי פרטי", "ג׳קוזי ספא", "חדר פרטי עם ג׳קוזי", "סוויטה פרטית עם ג׳קוזי"],
  sauna: ["סאונה", "סאונות", "סאונה יבשה", "סאונה רטובה"],
  gym: ["חדר כושר"],
};

const facilityLabelSets = Object.fromEntries(Object.entries(spaFacilityLabels).map(([id, labels]) => [
  id, new Set(labels.map(normalizedAmenityLabel)),
]));

export function spaItemMatches(item: DiscoveryItem, landing: SpaLanding) {
  if (landing.id === "day-pass") return Boolean(item.spaPackagePrices?.["day-pass"]?.length);
  if (landing.id === "meal") return Boolean(item.spaMealPrices?.all.length);
  if (landing.id === "couples") return Boolean(item.spaPackagePrices?.couple?.length);
  if (landing.id === "lodging" || landing.id === "hourly-room") return item.spaServiceTerms?.includes(landing.id === "lodging" ? "לינה" : "חדר לפי שעה") === true;
  const facilityLabels = facilityLabelSets[landing.id];
  if (facilityLabels) return item.spaFacilityTerms?.some((label) => facilityLabels.has(normalizedAmenityLabel(label))) === true;
  // This API has no venue-type field. Recognize explicit supplier names only.
  if (landing.id === "hotel") return /(?<![א-ת])(?:מלון|במלון|בית מלון)(?![א-ת])|\bhotel\b/i.test(item.name);
  if (landing.id === "boutique") return /(?<![א-ת])(?:בוטיק|ספא פרטי)(?![א-ת])|\bboutique\b/i.test(item.name);
  return false;
}

export function spaHasLodging(text: string) {
  const positive = text.replace(/(?:ללא|בלי|אין|לא כולל(?:ת|ים|ות)?|אינה כוללת|אינן כוללות|אינם כוללים|ניתן להוסיף|אפשר להוסיף|תוספת)\s+(?:אפשרות\s+)?לינה/g, "").replace(/לינה\s+(?:(?:לא|אינה)\s+כלולה|בתוספת(?:\s+תשלום)?|בתשלום)/g, "");
  return /(?<![א-ת])(?:לינה|ללון)(?![א-ת])/.test(positive);
}
export function spaHasHourlyRoom(text: string) {
  const positive = text.replace(/(?:ללא|בלי|אין|ניתן להוסיף|אפשר להוסיף|תוספת)\s+חדר[^.,;\n]{0,60}/g, "");
  return /(?:חדר(?:ים)?|סוויטה)\s+(?:(?:פרטי|לשימוש יומי|יומי|התרעננות|אירוח)\s+)?(?:למשך\s+|ל[\s־-]*)?(?:[1-9]\d?\s*שעות|שעתיים|לשעה|לפי שעה)/.test(positive);
}
export type SpaPackageService = "lodging" | "hourly-room";

export function spaPackageHasService(pack: { title: string }, service: SpaPackageService) {
  return service === "lodging" ? spaHasLodging(pack.title) : spaHasHourlyRoom(pack.title);
}

export function selectedSpaPackageServices(filters: readonly string[]): SpaPackageService[] {
  return filters.filter((id): id is SpaPackageService => id === "lodging" || id === "hourly-room");
}

export function spaSourceServiceTerms(source: { packages: readonly { title: string }[] }) {
  return [
    ...(source.packages.some((pack) => spaPackageHasService(pack, "lodging")) ? ["לינה"] : []),
    ...(source.packages.some((pack) => spaPackageHasService(pack, "hourly-room")) ? ["חדר לפי שעה"] : []),
  ];
}
