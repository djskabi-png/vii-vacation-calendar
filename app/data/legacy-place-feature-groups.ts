import type { ListingFeatureGroup } from "./site-data";
import migrated from "./legacy-place-feature-groups.json" with { type: "json" };

// Verified parity data from the former public place pages. The live supplier
// taxonomy remains authoritative whenever it contains groups; this overlay is
// only used for accepted snapshots that predate grouped shared amenities.
const verifiedOverrides: Record<string, ListingFeatureGroup[]> = {
  "vacation-2210": [
    { title: "מידע", items: ["עד 14 אורחים ללינה", "4 חדרי שינה", "2 חדרי רחצה"] },
    { title: "כללי", items: ["חניה פרטית", "יוקרתית", "מפואר"] },
    { title: "מתחם חיצוני", items: ["בריכת שחייה פרטית", "פינות שיזוף", "ריהוט גן חיצוני", "פינת ישיבה", "פינת מנגל", "חצר 200 מ״ר"] },
    { title: "מתחם פנימי", items: ["מטבח מאובזר", "מזגן", "מסך LCD", "WIFI", "פינת אוכל", "מרפסת נוף", "מכונת כביסה", "מייבש כביסה", "מערכת ישיבה", "סלון מעוצב"] },
    { title: "קהל יעד", items: ["משפחות", "זוגות", "ימי כיף", "ימי הולדת", "ציבור דתי", "שבתות חתן", "קבוצות", "אירועי חברה"] },
    { title: "מטבח מאובזר", items: ["כיריים גז", "מיקרוגל", "תנור אפייה", "מקרר", "מקפיא", "מדיח כלים", "פינת קפה"] },
    { title: "חדרי הרחצה", items: ["מקלחון", "מגבות רחצה", "סבונים"] },
    { title: "לציבור הדתי", items: ["פלטה", "מיחם"] },
    { title: "במיוחד לילדים", items: ["נדנדות"] },
    { title: "ניתן להזמין", items: ["ארוחת בוקר מפנקת", "ארוחות כשרות", "ארוחות צהריים", "ארוחות ערב"] },
  ],
};

export function correctLegacyPlaceFeatureText(slug: string, groups: ListingFeatureGroup[]): ListingFeatureGroup[] {
  if (slug !== "vacation-2402") return groups;
  return groups.map((group) => group.title === "מידע" ? {
    ...group,
    items: group.items.map((item) => item === "סך הכל חדרי שינה במתחם 4" ? "סך הכל חדרי שינה במתחם 5" : item),
  } : group);
}

export function legacyPlaceFeatureGroups(slug: string) {
  const groups = verifiedOverrides[slug] || (migrated.groups as Record<string, ListingFeatureGroup[]>)[slug];
  return groups && correctLegacyPlaceFeatureText(slug, groups.map((group) => ({ ...group, items: [...group.items] })));
}

const cardFacilityTopics = ["מתחם חיצוני", "מתחם ספא", "מתחם פנימי", "במיוחד לילדים", "משחקי שולחן", "מטבח מאובזר"];
const verifiedCardOnlyLabels: Record<string, string[]> = {
  // Shared facilities listed for the whole property on the former VII page.
  "vacation-2755": ["בריכה מחוממת ומקורה", "ג'קוזי ספא", "מדשאות"],
};

export function legacyPlaceCardHighlights(slug: string) {
  const groups = legacyPlaceFeatureGroups(slug) || [];
  const labels = new Set(cardFacilityTopics.flatMap(title => groups
    .filter(group => group.title === title)
    .flatMap(group => group.items.map(item => item.split(" - ")[0].trim()).filter(Boolean))));
  const cardLabels = labels.size > 0 ? [...labels] : verifiedCardOnlyLabels[slug] || [];
  return cardLabels.slice(0, 3).map(label => ({ label, icon: "default" as const }));
}
