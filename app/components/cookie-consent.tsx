"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { X } from "lucide-react";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";

const STORAGE_KEY = "vii-cookie-choice";
const CHOICE_EVENT = "vii-cookie-choice-changed";
const OPEN_EVENT = "vii-open-cookie-settings";
const SETTINGS_HASH = "#privacy-settings";
const noticeCopy = {
  he: {
    first: "מרגע הכניסה נספרות בקשות לדפים במצטבר, ללא זיהוי אישי בספירה.",
    second: "באישורכם נשתמש גם בעוגיות ובכלים של Google למדידה ולפרסום מותאם.",
    third: "אפשר לשנות את ההעדפות בכל עת. מידע נוסף נמצא ב",
    mobile: "בקשות לדפים נספרות במצטבר מרגע הכניסה. עוגיות וכלים של Google למדידה ולפרסום מותאם מופעלים לאחר אישור.",
    accept: "אישור וסגירה", settings: "התאמה אישית", dismiss: "סגירה עם כלים חיוניים בלבד",
  },
  en: {
    first: "From your first visit, we count page requests in aggregate without identifying individual visitors.",
    second: "With your permission, we use Google cookies and tools for measurement and personalised advertising.",
    third: "You can change your choices any time. Read our", mobile: "We count page requests in aggregate from your first visit. Google measurement and advertising tools need your permission.",
    accept: "Accept and close", settings: "Customise", dismiss: "Close with essential tools only",
  },
  ru: {
    first: "С первого посещения мы ведём суммарный подсчёт запросов страниц без идентификации отдельных посетителей.",
    second: "С вашего согласия мы используем файлы cookie и инструменты Google для аналитики и персонализированной рекламы.",
    third: "Настройки можно изменить в любое время. Читайте нашу",
    mobile: "Мы подсчитываем запросы страниц с первого посещения. Аналитика и реклама Google работают с вашего согласия.",
    accept: "Принять и закрыть", settings: "Настроить", dismiss: "Закрыть, оставив только необходимое",
  },
  fr: {
    first: "Dès votre arrivée, nous comptons les requêtes de pages de façon agrégée sans identifier les visiteurs.",
    second: "Avec votre accord, nous utilisons des cookies et des outils de Google pour la mesure et la publicité personnalisée.",
    third: "Vous pouvez modifier vos choix à tout moment. Consultez notre",
    mobile: "Les requêtes de pages sont comptées de façon agrégée dès votre arrivée. La mesure et la publicité de Google nécessitent votre accord.",
    accept: "Accepter et fermer", settings: "Personnaliser", dismiss: "Fermer avec les outils essentiels uniquement",
  },
} as const;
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
  essentialsOnly: string;
  back: string;
}> = {
  he: {
    aria: "העדפות פרטיות", title: "עוגיות והעדפות פרטיות",
    description: "האתר סופר בקשות לדפים במצטבר מרגע הכניסה. כלים נוספים למדידה ולשיווק מופעלים רק לאחר אישור.",
    essentialTitle: "עוגיות חיוניות", essentialDescription: "משמשות לתפעול האתר, לאבטחה ולשמירת העדפות.",
    analyticsTitle: "מדידה ושיווק", analyticsDescription: "כלים אלה מסייעים למדוד שימוש באתר ואת פעילות השיווק.",
    policy: "מדיניות הפרטיות",
    save: "שמירת ההעדפות", essentialsOnly: "חיוניים בלבד", back: "חזרה",
  },
  en: {
    aria: "Privacy preferences", title: "Cookies and privacy preferences",
    description: "We count page requests in aggregate from your first visit. Optional analytics and marketing tools run only with your permission.",
    essentialTitle: "Essential cookies", essentialDescription: "Support site operations, security and saved preferences.",
    analyticsTitle: "Analytics and marketing", analyticsDescription: "These tools help us measure site usage and marketing activity.",
    policy: "Privacy policy",
    save: "Save preferences", essentialsOnly: "Essentials only", back: "Back",
  },
  ru: {
    aria: "Настройки конфиденциальности", title: "Файлы cookie и конфиденциальность",
    description: "Мы ведём суммарный подсчёт запросов страниц с первого посещения. Дополнительные инструменты аналитики и маркетинга включаются только с вашего согласия.",
    essentialTitle: "Необходимые файлы cookie", essentialDescription: "Обеспечивают работу сайта, безопасность и сохранение настроек.",
    analyticsTitle: "Аналитика и маркетинг", analyticsDescription: "Эти инструменты помогают оценивать использование сайта и эффективность маркетинга.",
    policy: "Политика конфиденциальности",
    save: "Сохранить настройки", essentialsOnly: "Только необходимые", back: "Назад",
  },
  fr: {
    aria: "Préférences de confidentialité", title: "Cookies et confidentialité",
    description: "Nous comptabilisons les requêtes de pages de façon agrégée dès votre arrivée. Les outils facultatifs de mesure et de marketing ne sont activés qu’avec votre accord.",
    essentialTitle: "Cookies essentiels", essentialDescription: "Servent au fonctionnement du site, à sa sécurité et à la mémorisation de vos préférences.",
    analyticsTitle: "Mesure et marketing", analyticsDescription: "Ces outils nous aident à mesurer l’utilisation du site et l’activité marketing.",
    policy: "Politique de confidentialité",
    save: "Enregistrer les préférences", essentialsOnly: "Essentiels uniquement", back: "Retour",
  },
};

export function CookieConsent() {
  const { language } = useSiteLanguage();
  const labels = copy[language];
  const notice = noticeCopy[language];
  const noticeRef = useRef<HTMLElement>(null);
  const settingsHeadingRef = useRef<HTMLElement>(null);
  const policyHref = language === "he" ? "/legal/privacy" : `/${language}/legal/privacy`;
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

  useEffect(() => {
    const element = noticeRef.current;
    if (!visible || settings || !element) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--vii-cookie-notice-height", `${element.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--vii-cookie-notice-height");
    };
  }, [visible, settings]);

  useEffect(() => {
    if (settings && visible) settingsHeadingRef.current?.focus();
  }, [visible, settings]);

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

  if (!settings) {
    const essentials = <button type="button" className="cookie-notice__essentials" onClick={() => choose("essential")}>{labels.essentialsOnly}</button>;
    return <aside ref={noticeRef} id="privacy-settings" className="cookie-card cookie-card--notice" aria-label={labels.aria}>
      <div className="cookie-notice__copy">
        <p className="cookie-notice__desktop">{notice.first}<br />{notice.second} {essentials}<br />
          {notice.third}{language !== "he" ? " " : ""}<a href={policyHref}>{labels.policy}</a>.
        </p>
        <p className="cookie-notice__mobile">{notice.mobile} {essentials} · <a href={policyHref}>{labels.policy}</a></p>
      </div>
      <div className="cookie-notice__actions">
        <button type="button" className="button primary" onClick={() => choose("all")}>{notice.accept}</button>
        <button type="button" aria-expanded={false} onClick={() => setSettings(true)}>{notice.settings}</button>
      </div>
      <button type="button" className="cookie-notice__close" aria-label={notice.dismiss} title={notice.dismiss} onClick={() => choose("essential")}>
        <X size={17} aria-hidden="true" />
      </button>
    </aside>;
  }

  return (
    <aside id="privacy-settings" className="cookie-card cookie-card--settings" aria-label={labels.aria}>
      <div><strong ref={settingsHeadingRef} tabIndex={-1}>{labels.title}</strong><p>{labels.description} <a className="cookie-policy-link" href={policyHref}>{labels.policy}</a></p></div>
        <div className="cookie-settings">
          <label><input type="checkbox" checked disabled /> <span><strong>{labels.essentialTitle}</strong><small>{labels.essentialDescription}</small></span></label>
          <label><input type="checkbox" checked={analytics} onChange={(event) => setAnalytics(event.target.checked)} /> <span><strong>{labels.analyticsTitle}</strong><small>{labels.analyticsDescription}</small></span></label>
        </div>
      <div className="cookie-actions">
        <button type="button" className="button primary" onClick={() => choose(analytics ? "all" : "essential")}>{labels.save}</button>
        <button type="button" className="button subtle" onClick={() => choose("essential")}>{labels.essentialsOnly}</button>
        <button type="button" className="text-button" aria-expanded="true" onClick={closeSettings}>{labels.back}</button>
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
