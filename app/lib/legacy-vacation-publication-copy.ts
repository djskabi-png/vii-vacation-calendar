import publications from "../data/legacy-search-page-publications.json" with { type: "json" };

const automaticDescription = /שנבדקו\s+ואושר(?:ו)?\s+ע["״]י\s+מיזם\s+V\b/i;

export function legacyFaqText(value: string) {
  return value.replace(/<[^>]*>/g, "").trim();
}

function repairLegacyWording(text: string) {
  return text.replace(/\s+ב\s+עם\s+/g, " עם ")
    .replace(/\s+עם\s+מתאים\s+ל/g, " שמתאים ל")
    .replace(/בר\/\s*ת מצווה/g, "בר או בת מצווה");
}

export function legacyVacationDescription(text: string, heading: string) {
  if (!automaticDescription.test(text)) return repairLegacyWording(text);
  return `${heading.replace(/[.!?]+$/, "")}. השוו מקומות לפי תמונות, מתקנים והתאמה להרכב האורחים.`;
}

export const legacyVacationSearchPages = publications.pages.map(page => {
  const h1 = repairLegacyWording(page.h1);
  const metaDescription = legacyVacationDescription(page.metaDescription, h1);
  return {
    ...page,
    title: repairLegacyWording(page.title),
    metaTitle: repairLegacyWording(page.metaTitle),
    h1,
    metaDescription,
    summary: legacyVacationDescription(page.summary, h1),
    body: page.body.trim() === page.metaDescription.trim() ? metaDescription : repairLegacyWording(page.body),
  };
});

export const legacyVacationHeadings = new Map(legacyVacationSearchPages.map(page => [page.canonicalPath, page.h1]));
