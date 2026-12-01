import type { SpaPlusPackage } from "./spaplus";

export function isSpaDayPassPackage(pack: Pick<SpaPlusPackage, "title" | "durationMinutes">) {
  if (pack.durationMinutes != null && pack.durationMinutes !== 0) return false;
  const title = pack.title.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ");
  // Zero treatment minutes alone can also describe an overnight stay.
  if (/לינה|ללון/.test(title)) return false;
  const noTreatment = /(?:ללא|בלי)\s+(?:עיסויים|עיסוי|טיפולים|טיפול)/g;
  const inclusions = title.replace(noTreatment, "");
  if (/עיסוי|מסאז|טיפול(?:י)?\s+(?:פנים|גוף|ראש|ספא)/.test(inclusions)) return false;
  return /כניסה.{0,32}(?:למתחם|למתקני|למתקנים|לבריכ|לסאונה|לג['׳]?קוזי)|שימוש.{0,24}(?:במתקנים|במתקני)|ספא פרטי לאירוע/.test(title)
    || noTreatment.test(title);
}

export function spaPlusAudience(pack: SpaPlusPackage): "יחיד" | "זוג" | "קבוצה" | "יום כיף" | "לא צוין" {
  if (pack.group || (pack.people !== null && pack.people >= 3)) return "קבוצה";
  if (pack.people === 1) return "יחיד";
  if (pack.people === 2) return "זוג";
  if (/קבוצ|קבוצה/.test(pack.title)) return "קבוצה";
  if (/זוגי|זוגית/.test(pack.title)) return "זוג";
  if (/ליחיד|ליחידה/.test(pack.title)) return "יחיד";
  if (isSpaDayPassPackage(pack)) return "יום כיף";
  return "לא צוין";
}
