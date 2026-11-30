import { validSearchPageSlug } from "./search-page-url-policy.ts";

type EditorialFields = {
  title: string;
  h1: string;
  summary: string;
  body: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
};

export type EditorialTab = "content" | "seo" | "publishing";

const textFields = [
  ["title", "שם העמוד בניהול", 8, "content"],
  ["h1", "כותרת ראשית בעמוד", 8, "content"],
  ["summary", "תקציר בעמוד", 30, "content"],
  ["body", "תוכן העמוד", 120, "content"],
  ["metaTitle", "כותרת לתוצאות חיפוש", 8, "seo"],
  ["metaDescription", "תיאור לתוצאות חיפוש", 40, "seo"],
] as const;

export function searchEditorialChecks(fields: EditorialFields, existing = false) {
  const checks: { field: keyof EditorialFields; label: string; hint: string; tab: EditorialTab; met: boolean }[] =
    textFields.map(([field, label, minimum, tab]) => ({
      field, label, tab, hint: `לפחות ${minimum} תווים`,
      met: (existing && field === "body") || fields[field].trim().length >= minimum,
    }));
  checks.push({
    field: "slug", label: "כתובת העמוד", tab: "seo",
    hint: "אותיות קטנות באנגלית, מספרים ומקפים", met: validSearchPageSlug(fields.slug),
  });
  return checks;
}

export function searchEditorialReadiness(fields: EditorialFields, existing = false) {
  const checks = searchEditorialChecks(fields, existing);
  return Math.round(100 * checks.filter((check) => check.met).length / checks.length);
}
