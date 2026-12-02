import type { SiteLanguage } from "./locale-routing";

type PickerCopy = { quick: string; nearby: string; history: string; recent: string; moreHistory: string; backToDestinations: string; clear: string; city: string; region: string; country: string };

export const destinationPickerCopy: Record<SiteLanguage, PickerCopy> = {
  he: { quick: "בחירה מהירה", nearby: "קרוב אליי", history: "היסטוריה", recent: "חיפושים אחרונים", moreHistory: "עוד חיפושים", backToDestinations: "חזרה ליעדים", clear: "ניקוי החיפוש", city: "עיר / יישוב", region: "אזור", country: "כל הארץ" },
  en: { quick: "Quick choices", nearby: "Near me", history: "History", recent: "Recent searches", moreHistory: "More searches", backToDestinations: "Back to destinations", clear: "Clear search", city: "City / town", region: "Region", country: "All Israel" },
  fr: { quick: "Choix rapides", nearby: "Près de moi", history: "Historique", recent: "Recherches récentes", moreHistory: "Plus de recherches", backToDestinations: "Retour aux destinations", clear: "Effacer la recherche", city: "Ville / localité", region: "Région", country: "Tout Israël" },
  ru: { quick: "Быстрый выбор", nearby: "Рядом со мной", history: "История", recent: "Недавние поиски", moreHistory: "Больше поисков", backToDestinations: "Назад к направлениям", clear: "Очистить поиск", city: "Город / посёлок", region: "Регион", country: "Весь Израиль" },
};
