import type { Metadata, Viewport } from "next";
import { PublicStyleResources } from './components/public-style-resources';
import { hasQuickChoicesDocumentSeed, QUICK_CHOICES_DOCUMENT_SEED } from "./lib/header-search-visibility";
import { LocaleProvider } from "./i18n/locale-provider";
import { getAuxiliarySeed } from "./i18n/server-auxiliary-seed";
import { StructuredData } from "./components/structured-data";
import { organizationSchema, websiteSchema } from "./lib/seo";
import { headers } from "next/headers";
import { AccountAccessProvider } from "./components/account-access";
import { WorldAvailabilityProvider } from "./components/world-availability-provider";
import { readWorldAvailability, worldForPath } from "./lib/world-availability";
import { readContactVisibility } from "./lib/contact-visibility-store";
import { hasCatalogNavigationHint } from "../shared/public-catalog-navigation.ts";
import { initialResultsCatalogBootstrap, preloadRegionalVacationCatalog } from "./lib/regional-catalog-preload";
import { earlyEventVenueQuoteBootstrap } from "./lib/event-venue-quote-preload";
import { redirect } from "next/navigation";
import { GoogleTagManager } from "./components/google-tag-manager";
import { NavigationProgress } from "./components/navigation-progress";
import { navigationProgressCriticalCss } from "./components/navigation-progress-style";
import { ExperienceCollector } from './components/experience-collector';
import { preparedRailIntentBootstrap } from "./lib/prepared-rail-intent";
import { homeEntryIntentBootstrap } from "./lib/home-entry-intent";

const baseMetadata: Metadata = {
  metadataBase: new URL("https://vii.spaplus.co/"),
  title: { default: "וי פור ויקיישן | מוצאים את החופשה שמתאימה לכם", template: "%s | וי פור ויקיישן" },
  description: "חיפוש נופש, וילות, סוויטות ומקומות לאירועים ברחבי הארץ, עם מידע ברור ותהליך בחירה נוח.",
  applicationName: "וי פור ויקיישן",
  authors: [{ name: "וי פור ויקיישן", url: "https://vii.spaplus.co/" }],
  creator: "וי פור ויקיישן",
  publisher: "וי פור ויקיישן",
  category: "travel",
  keywords: ["נופש בישראל", "וילות נופש", "סוויטות", "מקומות לאירועים", "ספא", "מסלולי טיול"],
  openGraph: {
    type: "website",
    locale: "he_IL",
    siteName: "וי פור ויקיישן",
    title: "וי פור ויקיישן",
    description: "מוצאים את החופשה שמתאימה לכם",
    images: [{ url: "/og-v3.png", width: 1200, height: 630, alt: "וי פור ויקיישן, כל החופשה במקום אחד" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "וי פור ויקיישן",
    description: "נופש, אירועים, ספא וחוויות בישראל במקום אחד.",
    images: ["/og-v3.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/vii-logo.png", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/vii-logo.png",
  },
  formatDetection: { email: false, address: false, telephone: false },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "V",
  },
  alternates: {
    types: { "application/rss+xml": "/feed.xml" },
  },
};

const localizedRootTitles = {
  he: "וי פור ויקיישן | מוצאים את החופשה שמתאימה לכם",
  en: "V Vacation | Find the vacation that suits you",
  ru: "V Vacation | Найдите отдых, который подходит именно вам",
  fr: "V Vacation | Trouvez les vacances qui vous conviennent",
} as const;

const localizedTitleTemplates = {
  he: "%s | וי פור ויקיישן",
  en: "%s | V Vacation",
  ru: "%s | V Vacation",
  fr: "%s | V Vacation",
} as const;

const adminFontCriticalCss = `
@font-face {
  font-family: "VII Heebo";
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url("/fonts/heebo/heebo-hebrew-v28.woff2") format("woff2");
  unicode-range: U+0307-0308, U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F;
}
@font-face {
  font-family: "VII Heebo";
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url("/fonts/heebo/heebo-latin-v28.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
body[data-vii-surface="admin"],
body[data-vii-surface="admin"] :where(*:not(code):not(pre):not(kbd)) {
  font-family: "VII Heebo", Arial, sans-serif !important;
}
`;

function stripLocale(pathname: string) {
  const stripped = pathname.replace(/^\/(en|ru|fr)(?=\/|$)/, "");
  return stripped || "/";
}

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const locale = (requestHeaders.get("x-vii-locale") || "he") as keyof typeof localizedRootTitles;
  const pathname = requestHeaders.get("x-vii-pathname") || "/";
  const basePath = stripLocale(pathname);
  const openGraphLocale = locale === "he" ? "he_IL" : locale === "en" ? "en_US" : locale === "ru" ? "ru_RU" : "fr_FR";
  return {
    ...baseMetadata,
    // The production worker localizes metadata for SEO. Rendering the root
    // title in the same locale before hydration keeps React's title text node
    // identical to the delivered HTML instead of collapsing the localized
    // document after a hydration mismatch.
    title: {
      default: localizedRootTitles[locale],
      template: localizedTitleTemplates[locale],
    },
    openGraph: {
      ...baseMetadata.openGraph,
      url: pathname,
      locale: openGraphLocale,
    },
    alternates: {
      ...baseMetadata.alternates,
      canonical: pathname,
      languages: {
        "he-IL": basePath,
        en: `/en${basePath === "/" ? "" : basePath}`,
        ru: `/ru${basePath === "/" ? "" : basePath}`,
        fr: `/fr${basePath === "/" ? "" : basePath}`,
        "x-default": basePath,
      },
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light",
  themeColor: "#087e8b",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const requestHeaders = await headers();
  const locale = (requestHeaders.get("x-vii-locale") || "he") as "he" | "en" | "ru" | "fr";
  const pathname = requestHeaders.get("x-vii-pathname") || "/";
  const normalizedPathname = stripLocale(pathname);
  const isAdmin = normalizedPathname === "/admin" || normalizedPathname.startsWith("/admin/");
  const isFlight = requestHeaders.get('rsc') === '1' || (requestHeaders.get('accept') || '').includes('text/x-component');
  preloadRegionalVacationCatalog(normalizedPathname, isAdmin, hasCatalogNavigationHint(requestHeaders));
  const [worldAvailability, contactVisibility] = await Promise.all([
    readWorldAvailability(),
    readContactVisibility(),
  ]);
  const requestedWorld = isAdmin ? null : worldForPath(normalizedPathname);
  if (requestedWorld && !worldAvailability[requestedWorld]) {
    const fallback = ([["vacation", "/"], ["events", "/events"], ["corporate", "/corporate"], ["spa", "/spas"], ["hourly", "/hourly"], ["providers", "/providers"], ["trails", "/trails"], ["attractions", "/attractions"], ["gift-card", "/gift-card"]] as const)
      .find(([world]) => worldAvailability[world])?.[1] || "/account";
    if (normalizedPathname !== fallback) redirect(fallback);
  }
  const direction = locale === "he" ? "rtl" : "ltr";
  const initialAuxiliarySeed = locale === "he" ? undefined : getAuxiliarySeed(locale);
  const localeBootstrap = `(function(){var d=document.documentElement;try{var p=location.pathname.match(/^\\/(en|ru|fr)(?:\\/|$)/);var l=p?p[1]:'he';d.lang=l;d.dir=l==='he'?'rtl':'ltr';d.dataset.locale=l;if(l==='he')d.removeAttribute('data-locale-pending');try{localStorage.setItem('vii-site-language',l);}catch(_){}}catch(e){d.removeAttribute('data-locale-pending');}})();`;
  const earlyCatalog = !isAdmin && !isFlight ? initialResultsCatalogBootstrap(normalizedPathname) : "";
  const earlyVenueQuote = !isAdmin && !isFlight && worldAvailability.events ? earlyEventVenueQuoteBootstrap() : "";
  const apiHydrationGate = `${earlyCatalog}(function(){try{var original=window.fetch;var release;var opened=false;var ready=new Promise(function(resolve){release=resolve});var finish=function(){if(opened)return;opened=true;if(window.fetch===gate)window.fetch=original;release()};var open=function(){var fallback=setTimeout(finish,100);requestAnimationFrame(function(){requestAnimationFrame(function(){clearTimeout(fallback);finish()})})};var gate=function(input,init){try{var raw=typeof input==='string'?input:input&&input.url;var target=new URL(raw,location.href);if(target.origin===location.origin&&target.pathname.indexOf('/api/')===0)return ready.then(function(){var signal=init&&init.signal||input&&input.signal;if(signal&&signal.aborted)throw signal.reason||new DOMException('Aborted','AbortError');return original.call(window,input,init)});}catch(_){}return original.call(window,input,init)};window.fetch=gate;if(document.readyState!=='loading')open();else document.addEventListener('DOMContentLoaded',open,{once:true})}catch(_){}})();`;
  // Remember the actual button if a visitor taps before React attaches its handlers.
  const searchFilterIntentBootstrap = !isAdmin
    ? '(function(){document.addEventListener("click",function(event){if(!event.isTrusted)return;var target=event.target;if(!(target instanceof Element))return;var header=target.closest("button[data-vii-header-search]");if(header&&!header.disabled)window.__viiEarlyHeaderSearch={url:location.pathname+location.search,at:Date.now()};var button=target.closest("button[data-vii-search-filters]");if(button&&!button.disabled)window.__viiEarlySearchFilter={button:button,url:location.pathname+location.search,at:Date.now()};var field=target.closest("[data-vii-search-location]");if(field&&!field.disabled)window.__viiEarlySearchLocation={button:field,url:location.pathname+location.search,at:Date.now(),event:event};var price=target.closest("button[data-vii-hourly-price]");if(price&&!price.disabled){var intent={id:price.id,url:location.pathname+location.search,at:Date.now(),event:event};window.__viiEarlyHourlyPrice=intent;setTimeout(function(){if(window.__viiEarlyHourlyPrice===intent)window.dispatchEvent(new Event("vii:hourly-price-intent"))},0)}},true)})();'
    : "";
  const publicIntents = searchFilterIntentBootstrap + (isAdmin ? "" : preparedRailIntentBootstrap)
    + (!isAdmin && worldAvailability.vacation && !isFlight ? homeEntryIntentBootstrap : "");
  const calendarIntentBootstrap = normalizedPathname === "/business"
    ? '(function(){document.addEventListener("click",function(event){var target=event.target;var trigger=target instanceof Element && target.closest("[data-vii-calendar-launch]");if(trigger&&!trigger.disabled)window.__viiEarlyCalendarIntent={url:location.pathname+location.search,at:Date.now()}},true)})();'
    : null;
  const cookieChoiceBootstrap = `(function(){try{var c=localStorage.getItem('vii-cookie-choice');if(c==='all'||c==='essential')document.documentElement.dataset.viiCookieChoice='saved';}catch(_){}})();`;
  const worldTree = <WorldAvailabilityProvider initial={worldAvailability} initialContacts={contactVisibility} enableHomeEntry={!isAdmin}>
    {!isAdmin ? <NavigationProgress /> : null}{children}
  </WorldAvailabilityProvider>;
  return <html lang={locale} dir={direction} data-locale-pending={locale === "he" ? undefined : ""} suppressHydrationWarning><head>{earlyVenueQuote ? <script dangerouslySetInnerHTML={{ __html: earlyVenueQuote }} /> : null}<PublicStyleResources initialPath={pathname} isFlight={isFlight} sourcePath={requestHeaders.get("x-vinext-interception-context")} />{!isFlight && hasQuickChoicesDocumentSeed(pathname) ? <script id={QUICK_CHOICES_DOCUMENT_SEED} type="application/json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} /> : null}{!isAdmin ? <><style id="vii-navigation-progress-critical">{navigationProgressCriticalCss}</style>{locale === "he" ? <link rel="preload" href="/fonts/rubik/rubik-hebrew-v31.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /> : null}{locale === "ru" ? <link rel="preload" href="/fonts/rubik/rubik-cyrillic-v31.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /> : null}<link rel="preload" href="/fonts/rubik/rubik-latin-v31.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /></> : null}<link rel="preconnect" href="https://www.vii.co.il" /><link rel="preload" href="/vii-logo.png" as="image" type="image/png" fetchPriority="high" />{isAdmin ? <><link rel="preload" href="/fonts/heebo/heebo-hebrew-v28.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /><link rel="preload" href="/fonts/heebo/heebo-latin-v28.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /><style id="vii-admin-font-critical" dangerouslySetInnerHTML={{ __html: adminFontCriticalCss }} /></> : null}<script dangerouslySetInnerHTML={{ __html: localeBootstrap }} /><script dangerouslySetInnerHTML={{ __html: cookieChoiceBootstrap }} /><script dangerouslySetInnerHTML={{ __html: apiHydrationGate }} />{calendarIntentBootstrap ? <script dangerouslySetInnerHTML={{ __html: calendarIntentBootstrap }} /> : null}{publicIntents ? <script dangerouslySetInnerHTML={{ __html: publicIntents }} /> : null}</head><body data-vii-surface={isAdmin ? "admin" : "public"}>
    <GoogleTagManager enabled={!isAdmin} />
    {isAdmin ? null : <><StructuredData data={organizationSchema()} /><StructuredData data={websiteSchema()} /></>}
    <LocaleProvider initialLanguage={locale} initialAuxiliarySeed={initialAuxiliarySeed}>{isAdmin ? worldTree : <AccountAccessProvider><ExperienceCollector />{worldTree}</AccountAccessProvider>}</LocaleProvider>
  </body></html>;
}
