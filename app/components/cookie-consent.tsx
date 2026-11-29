"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";

const STORAGE_KEY = "vii-cookie-choice";
const CHOICE_EVENT = "vii-cookie-choice-changed";
const OPEN_EVENT = "vii-open-cookie-settings";
const SETTINGS_HASH = "#privacy-settings";
type CookieChoice = "all" | "essential";
function readCookieChoice(): CookieChoice | null {
  try { const value = window.localStorage.getItem(STORAGE_KEY); return value === "all" || value === "essential" ? value : null; } catch { return null; }
}
function writeCookieChoice(value: CookieChoice) {
  try { window.localStorage.setItem(STORAGE_KEY, value); } catch { /* Consent UI remains usable when storage is blocked. */ }
}

const copy: Record<SiteLanguage, {
  aria: string;
  title: string;
  description: string;
  essentialTitle: string;
  essentialDescription: string;
  analyticsTitle: string;
  analyticsDescription: string;
  policy: string;
  save: string;
  allowAll: string;
  essentialsOnly: string;
  back: string;
  preferences: string;
}> = {
  he: {
    aria: "העדפות פרטיות", title: "עוגיות והעדפות פרטיות",
    description: "האתר סופר בקשות לדפים במצטבר מרגע הכניסה. כלים נוספים למדידה ולשיווק מופעלים רק לאחר אישור.",
    essentialTitle: "עוגיות חיוניות", essentialDescription: "משמשות לתפעול האתר, לאבטחה ולשמירת העדפות.",
    analyticsTitle: "מדידה ושיווק", analyticsDescription: "כלים אלה מסייעים למדוד שימוש באתר ואת פעילות השיווק.",
    policy: "מדיניות הפרטיות",
    save: "שמירת ההעדפות", allowAll: "אישור כלים נוספים", essentialsOnly: "חיוניים בלבד", back: "חזרה", preferences: "שינוי העדפות",
  },
  en: {
    aria: "Privacy preferences", title: "Cookies and privacy preferences",
    description: "We count page requests in aggregate from your first visit. Optional analytics and marketing tools run only with your permission.",
    essentialTitle: "Essential cookies", essentialDescription: "Support site operations, security and saved preferences.",
    analyticsTitle: "Analytics and marketing", analyticsDescription: "These tools help us measure site usage and marketing activity.",
    policy: "Privacy policy",
    save: "Save preferences", allowAll: "Allow optional tools", essentialsOnly: "Essentials only", back: "Back", preferences: "Change preferences",
  },
  ru: {
    aria: "Настройки конфиденциальности", title: "Файлы cookie и конфиденциальность",
    description: "Мы ведём суммарный подсчёт запросов страниц с первого посещения. Дополнительные инструменты аналитики и маркетинга включаются только с вашего согласия.",
    essentialTitle: "Необходимые файлы cookie", essentialDescription: "Обеспечивают работу сайта, безопасность и сохранение настроек.",
    analyticsTitle: "Аналитика и маркетинг", analyticsDescription: "Эти инструменты помогают оценивать использование сайта и эффективность маркетинга.",
    policy: "Политика конфиденциальности",
    save: "Сохранить настройки", allowAll: "Разрешить дополнительные инструменты", essentialsOnly: "Только необходимые", back: "Назад", preferences: "Изменить настройки",
  },
  fr: {
    aria: "Préférences de confidentialité", title: "Cookies et confidentialité",
    description: "Nous comptabilisons les requêtes de pages de façon agrégée dès votre arrivée. Les outils facultatifs de mesure et de marketing ne sont activés qu’avec votre accord.",
    essentialTitle: "Cookies essentiels", essentialDescription: "Servent au fonctionnement du site, à sa sécurité et à la mémorisation de vos préférences.",
    analyticsTitle: "Mesure et marketing", analyticsDescription: "Ces outils nous aident à mesurer l’utilisation du site et l’activité marketing.",
    policy: "Politique de confidentialité",
    save: "Enregistrer les préférences", allowAll: "Autoriser les outils facultatifs", essentialsOnly: "Essentiels uniquement", back: "Retour", preferences: "Modifier les préférences",
  },
};

export function CookieConsent() {
  const { language } = useSiteLanguage();
  const labels = copy[language];
  // Render the first-visit notice in SSR HTML. A tiny head bootstrap hides it
  // before paint for returning visitors, avoiding a post-hydration layout shift.
  const [visible, setVisible] = useState(true);
  const [settings, setSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const choice = readCookieChoice();
      setAnalytics(choice === "all");
      if (window.location.hash === SETTINGS_HASH) {
        setSettings(true);
        setVisible(true);
      } else {
        setVisible(!choice);
      }
    }, 0);

    const openSettings = () => {
      setAnalytics(readCookieChoice() === "all");
      setSettings(true);
      setVisible(true);
    };

    const openFromHash = () => {
      if (window.location.hash === SETTINGS_HASH) openSettings();
    };

    window.addEventListener(OPEN_EVENT, openSettings);
    window.addEventListener("hashchange", openFromHash);
    openFromHash();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(OPEN_EVENT, openSettings);
      window.removeEventListener("hashchange", openFromHash);
    };
  }, []);

  function choose(value: "all" | "essential") {
    writeCookieChoice(value);
    window.dispatchEvent(new CustomEvent(CHOICE_EVENT, { detail: value }));
    setAnalytics(value === "all");
    setVisible(false);
    if (window.location.hash === SETTINGS_HASH) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }

  function closeSettings() {
    setSettings(false);
    if (readCookieChoice()) setVisible(false);
    if (window.location.hash === SETTINGS_HASH) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }

  if (!visible) return null;

  return (
    <aside id="privacy-settings" className={`cookie-card ${settings ? "cookie-card--settings" : "cookie-card--notice"}`} aria-label={labels.aria}>
      <div><strong>{labels.title}</strong><p>{labels.description} <a className="cookie-policy-link" href={language === "he" ? "/legal/privacy" : `/${language}/legal/privacy`}>{labels.policy}</a></p></div>
      {settings && (
        <div className="cookie-settings">
          <label><input type="checkbox" checked disabled /> <span><strong>{labels.essentialTitle}</strong><small>{labels.essentialDescription}</small></span></label>
          <label><input type="checkbox" checked={analytics} onChange={(event) => setAnalytics(event.target.checked)} /> <span><strong>{labels.analyticsTitle}</strong><small>{labels.analyticsDescription}</small></span></label>
        </div>
      )}
      <div className="cookie-actions">
        {settings ? (
          <button type="button" className="button primary" onClick={() => choose(analytics ? "all" : "essential")}>{labels.save}</button>
        ) : (
          <button type="button" className="button primary" onClick={() => choose("all")}>{labels.allowAll}</button>
        )}
        <button type="button" className="button subtle" onClick={() => choose("essential")}>{labels.essentialsOnly}</button>
        <button type="button" className="text-button" aria-expanded={settings} onClick={settings ? closeSettings : () => setSettings(true)}>{settings ? labels.back : labels.preferences}</button>
      </div>
    </aside>
  );
}

export function CookiePreferencesButton({ pageLanguage }: { pageLanguage?: SiteLanguage } = {}) {
  const { language } = useSiteLanguage();
  function openPreferences(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    window.dispatchEvent(new Event(OPEN_EVENT));
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${SETTINGS_HASH}`);
  }

  return <a href={SETTINGS_HASH} className="footer-privacy-button" onClick={openPreferences}>{copy[pageLanguage ?? language].aria}</a>;
}
