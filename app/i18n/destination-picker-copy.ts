import type { SiteLanguage } from "./locale-routing";

type PickerCopy = { quick: string; recent: string; clear: string; city: string; region: string; country: string };

export const destinationPickerCopy: Record<SiteLanguage, PickerCopy> = {
  he: { quick: "בחירה מהירה", recent: "חיפושים אחרונים", clear: "ניקוי החיפוש", city: "עיר / יישוב", region: "אזור", country: "כל הארץ" },
  en: { quick: "Quick choices", recent: "Recent searches", clear: "Clear search", city: "City / town", region: "Region", country: "All Israel" },
  fr: { quick: "Choix rapides", recent: "Recherches récentes", clear: "Effacer la recherche", city: "Ville / localité", region: "Région", country: "Tout Israël" },
  ru: { quick: "Быстрый выбор", recent: "Недавние поиски", clear: "Очистить поиск", city: "Город / посёлок", region: "Регион", country: "Весь Израиль" },
};
