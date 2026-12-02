import type { SiteLanguage } from "./locale-routing";

type PickerCopy = { quick: string; moreDestinations: string; nearby: string; history: string; recent: string; moreHistory: string; backToDestinations: string; clear: string; city: string; region: string; subregion: string; country: string };

export const destinationPickerCopy: Record<SiteLanguage, PickerCopy> = {
  he: { quick: "בחירה מהירה", moreDestinations: "עוד יעדים", nearby: "קרוב אליי", history: "היסטוריה", recent: "חיפושים אחרונים", moreHistory: "עוד חיפושים", backToDestinations: "חזרה ליעדים", clear: "ניקוי החיפוש", city: "עיר / יישוב", region: "אזור", subregion: "אזור משנה", country: "כל הארץ" },
  en: { quick: "Quick choices", moreDestinations: "More destinations", nearby: "Near me", history: "History", recent: "Recent searches", moreHistory: "More searches", backToDestinations: "Back to destinations", clear: "Clear search", city: "City / town", region: "Region", subregion: "Subregion", country: "All Israel" },
  fr: { quick: "Choix rapides", moreDestinations: "Plus de destinations", nearby: "Près de moi", history: "Historique", recent: "Recherches récentes", moreHistory: "Plus de recherches", backToDestinations: "Retour aux destinations", clear: "Effacer la recherche", city: "Ville / localité", region: "Région", subregion: "Sous-région", country: "Tout Israël" },
  ru: { quick: "Быстрый выбор", moreDestinations: "Больше направлений", nearby: "Рядом со мной", history: "История", recent: "Недавние поиски", moreHistory: "Больше поисков", backToDestinations: "Назад к направлениям", clear: "Очистить поиск", city: "Город / посёлок", region: "Регион", subregion: "Часть региона", country: "Весь Израиль" },
};
