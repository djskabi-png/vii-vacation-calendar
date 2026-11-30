import type { SiteLanguage } from "./locale-routing";

type PickerCopy = { quick: string; nearby: string; recent: string; clear: string; city: string; region: string; country: string };

export const destinationPickerCopy: Record<SiteLanguage, PickerCopy> = {
  he: { quick: "בחירה מהירה", nearby: "קרוב אליי", recent: "חיפושים אחרונים", clear: "ניקוי החיפוש", city: "עיר / יישוב", region: "אזור", country: "כל הארץ" },
  en: { quick: "Quick choices", nearby: "Near me", recent: "Recent searches", clear: "Clear search", city: "City / town", region: "Region", country: "All Israel" },
  fr: { quick: "Choix rapides", nearby: "Près de moi", recent: "Recherches récentes", clear: "Effacer la recherche", city: "Ville / localité", region: "Région", country: "Tout Israël" },
  ru: { quick: "Быстрый выбор", nearby: "Рядом со мной", recent: "Недавние поиски", clear: "Очистить поиск", city: "Город / посёлок", region: "Регион", country: "Весь Израиль" },
};
