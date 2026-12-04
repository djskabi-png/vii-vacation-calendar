import { headers } from "next/headers";
import { SiteHeader } from "../site-header";
import { worldForPath } from "../lib/world-availability";
import { worldSurfaceAttributes } from "../lib/world-surface-contract";
import { languageFromPathname, stripLanguagePrefix } from "../i18n/locale-routing";
import { SiteLoadingMark } from "./site-loading-mark";
import { Suspense } from "react";
import { PlaceEntryHeading } from "./place-entry-heading";

const loadingLabels = {
  he: { page: "טוענים את העמוד", results: "טוענים תוצאות", place: "טוענים את פרטי המקום", booking: "טוענים את פרטי ההזמנה" },
  en: { page: "Loading the page", results: "Loading results", place: "Loading place details", booking: "Loading booking details" },
  fr: { page: "Chargement de la page", results: "Chargement des résultats", place: "Chargement de la fiche", booking: "Chargement de la réservation" },
  ru: { page: "Загрузка страницы", results: "Загрузка результатов", place: "Загрузка информации об объекте", booking: "Загрузка данных бронирования" },
};

export async function PublicRouteLoading({ kind, world }: {
  kind?: "place" | "results";
  world?: "vacation" | "events";
}) {
  const request = await headers();
  const pathname = request.get("x-vii-pathname") || "/";
  const path = stripLanguagePrefix(pathname);
  const locale = request.get("x-vii-locale");
  const language = locale === "en" || locale === "fr" || locale === "ru" ? locale : languageFromPathname(pathname);
  const profile = kind || (path === "/booking" ? "booking" : path === "/search" || path.includes("/search/") || path.endsWith("/near-me") ? "results" : "page");
  const label = loadingLabels[language][profile];
  if (/^\/admin(?:\/|$)/.test(path)) {
    return <main id="main-content" className="global-route-loading" aria-busy="true"><p role="status">{label}</p></main>;
  }
  const destinationWorld = path.startsWith("/discover/place/spa-") ? "spa" : path.startsWith("/discover/place/hourly-") ? "hourly" : worldForPath(path);
  const variant = world || (destinationWorld === "attractions" || destinationWorld === "trails" ? "activities" : destinationWorld === "gift-card" ? "vacation" : destinationWorld) || "vacation";

  return <div {...worldSurfaceAttributes(variant)}>
    <SiteHeader variant={variant} />
    <main id="main-content" className="global-route-loading" data-vii-route-loading={profile} aria-busy="true">
      {profile === "place" && language === "he" ? <Suspense fallback={null}><PlaceEntryHeading path={path} vacationId={request.get("x-vii-entry-place")} /></Suspense> : null}
      <SiteLoadingMark />
      <span className="sr-only" role="status">{label}</span>
    </main>
  </div>;
}
