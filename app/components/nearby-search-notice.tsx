"use client";
import { useSiteLanguage } from "../i18n/locale-provider";

export function NearbySearchNotice({ dated = false }: { dated?: boolean }) {
  const { language } = useSiteLanguage();
  const labels = {
    he: { title: "מוצגים מקומות נוספים באזור", date: "במקומות שלא אושרו כפנויים יש לבדוק את הזמינות לתאריכים שבחרתם." },
    en: { title: "More places nearby", date: "Check your selected dates with any place whose availability has not been confirmed." },
    ru: { title: "Другие места поблизости", date: "Уточните выбранные даты у мест, доступность которых ещё не подтверждена." },
    fr: { title: "D’autres lieux à proximité", date: "Vérifiez les dates choisies auprès des lieux dont la disponibilité n'a pas été confirmée." },
  }[language];
  return <div className="nearby-search-notice" role="status">
    <span>{labels.title}</span>
    {dated && <small>{labels.date}</small>}
  </div>;
}
