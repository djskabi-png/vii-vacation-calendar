"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { localizedPath } from "../i18n/locale-routing";
import type { DiscoveryItem } from "../data/world-data";
import { useSiteLanguage, type SiteLanguage } from "../i18n/locale-provider";
import { CurrencyText } from "./currency-text";
import { PinIcon } from "../site-header";
import { FavoriteButton } from "./favorite-button";
import { resolvePublicSliderMedia } from "../lib/public-media-policy";
import { latinBusinessAlias, localizedBusinessList, localizedBusinessText } from "../i18n/localized-business-content";
import { PreviewCardGallery } from "./preview-card-gallery";
import { CardContactActions } from "./card-contact-actions";
import { HorizontalChipRail } from "./horizontal-chip-rail";
import { openPlaceInSameTabOnMobile } from "../lib/mobile-place-navigation";
import { discoveryPlacePath } from "../lib/public-url";

const placeNames: Record<Exclude<SiteLanguage, "he">, Record<string, string>> = {
  en: { "תל אביב": "Tel Aviv", "ירושלים": "Jerusalem", "נהריה": "Nahariya", "חיפה": "Haifa", "רגבה": "Regba", "כמון": "Kamon", "רמת גן": "Ramat Gan", "אילת": "Eilat", "הרצליה": "Herzliya", "אשדוד": "Ashdod", "אשקלון": "Ashkelon", "טבריה": "Tiberias", "נתניה": "Netanya", "פתח תקווה": "Petah Tikva", "ראשון לציון": "Rishon LeZion", "רחובות": "Rehovot", "באר שבע": "Beersheba", "ים המלח": "Dead Sea", "מרכז": "Central Israel", "צפון": "Northern Israel", "דרום ונגב": "Southern Israel and the Negev", "ירושלים והסביבה": "Jerusalem area", "אילת והערבה": "Eilat and the Arava", "גליל מערבי": "Western Galilee", "חיפה והקריות": "Haifa area" },
  ru: { "תל אביב": "Тель-Авив", "ירושלים": "Иерусалим", "נהריה": "Нагария", "חיפה": "Хайфа", "רגבה": "Регба", "כמון": "Камон", "רמת גן": "Рамат-Ган", "אילת": "Эйлат", "הרצליה": "Герцлия", "אשדוד": "Ашдод", "אשקלון": "Ашкелон", "טבריה": "Тверия", "נתניה": "Нетания", "פתח תקווה": "Петах-Тиква", "ראשון לציון": "Ришон-ле-Цион", "רחובות": "Реховот", "באר שבע": "Беэр-Шева", "ים המלח": "Мёртвое море", "מרכז": "Центр Израиля", "צפון": "Север Израиля", "דרום ונגב": "Юг Израиля и Негев", "ירושלים והסביבה": "Иерусалим и окрестности", "אילת והערבה": "Эйлат и Арава", "גליל מערבי": "Западная Галилея", "חיפה והקריות": "Хайфа и окрестности" },
  fr: { "תל אביב": "Tel-Aviv", "ירושלים": "Jérusalem", "נהריה": "Nahariya", "חיפה": "Haïfa", "רגבה": "Regba", "כמון": "Kamon", "רמת גן": "Ramat Gan", "אילת": "Eilat", "הרצליה": "Herzliya", "אשדוד": "Ashdod", "אשקלון": "Ashkelon", "טבריה": "Tibériade", "נתניה": "Netanya", "פתח תקווה": "Petah Tikva", "ראשון לציון": "Rishon LeZion", "רחובות": "Rehovot", "באר שבע": "Beer-Sheva", "ים המלח": "Mer Morte", "מרכז": "Centre d'Israël", "צפון": "Nord d'Israël", "דרום ונגב": "Sud d'Israël et Néguev", "ירושלים והסביבה": "Jérusalem et environs", "אילת והערבה": "Eilat et Arava", "גליל מערבי": "Galilée occidentale", "חיפה והקריות": "Haïfa et environs" },
};

const worldNameFallback: Record<Exclude<SiteLanguage, "he">, Record<DiscoveryItem["world"], string>> = {
  en: { corporate: "Corporate events", spa: "Spa", hourly: "Short stays", providers: "Services", activities: "Activities" },
  ru: { corporate: "Корпоративные мероприятия", spa: "Спа", hourly: "Кратковременное проживание", providers: "Услуги", activities: "Развлечения" },
  fr: { corporate: "Événements d’entreprise", spa: "Spa", hourly: "Courts séjours", providers: "Services", activities: "Activités" },
};

const interfaceCopy = {
  en: { details: "View details", from: "From", israel: "Israel" },
  ru: { details: "Подробнее", from: "От", israel: "Израиль" },
  fr: { details: "Voir les détails", from: "À partir de", israel: "Israël" },
} as const;

function localizedPrice(label: string | undefined, language: SiteLanguage, translate: (value: string) => string) {
  const translated = localizedBusinessText(label, language, translate, "");
  if (translated || !label || language === "he") return translated;
  const amount = /(?:₪\s*([\d,.]+)|([\d,.]+)\s*(?:₪|ש["״]ח))/.exec(label);
  return amount ? `${interfaceCopy[language].from} ₪${amount[1] || amount[2]}` : "";
}

export function DiscoveryCard({ item, mapActive = false, onActiveChange }: { item: DiscoveryItem; mapActive?: boolean; onActiveChange?: (active: boolean) => void }) {
  const { language, translate } = useSiteLanguage();
  const ui = language === "he" ? null : interfaceCopy[language];
  const location = language === "he" ? item.location : placeNames[language][item.location] || ui!.israel;
  const area = language === "he" ? item.area : placeNames[language][item.area] || ui!.israel;
  // Generated dictionaries load after hydration. Business identity must not
  // change between SSR and the browser, so use only a verified Latin alias or
  // a localized neutral fallback on these discovery cards.
  const worldName = language === "he" ? item.name : worldNameFallback[language][item.world];
  const localizedName = localizedBusinessText(item.name, language, translate, latinBusinessAlias(item.name) || `${worldName} · ${location}`, true);
  const description = localizedBusinessText(item.description, language, translate, "").replace(/ש["״]ח/g, "₪");
  const features = localizedBusinessList((item.world === "hourly" ? item.cardHighlights || [] : item.features).slice(0, 3), language, translate);
  const details = ui?.details || "צפייה במקום";
  const price = localizedPrice(item.priceLabel, language, translate) || localizedBusinessText(item.duration, language, translate, "");
  const visiblePrice = <CurrencyText text={price} />;

  if (!item.image && item.world !== "hourly") return null;

  const mediaTopic = `${item.world} ${item.name} ${item.area} ${item.features.join(" ")}`;
  const media = item.image
    ? resolvePublicSliderMedia({ image: item.image, topic: mediaTopic })
    : { image: "", fallbackApplied: false };
  const galleryImages = [...new Set([item.image, ...(item.images || [])]
    .map((image) => resolvePublicSliderMedia({ image, topic: mediaTopic }).image)
    .filter(Boolean))];

  const imageFit = item.imageFit || "cover";
  const detailsHref = localizedPath(discoveryPlacePath(item), language);

  return <article
    className={`discovery-card discovery-card--${item.world}${mapActive ? " is-map-active" : ""}`}
    data-map-place-id={item.id}
    onPointerEnter={() => onActiveChange?.(true)}
    onPointerLeave={() => onActiveChange?.(false)}
    onFocusCapture={() => onActiveChange?.(true)}
    onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onActiveChange?.(false); }}
    onClick={(event) => {
      const target = event.target as HTMLElement;
      if (target.closest("a,button,input,select,textarea,[role='button']")) return;
      window.open(detailsHref, "_blank", "noopener,noreferrer");
    }}
  >
    <PreviewCardGallery className={`discovery-card__visual discovery-card__visual--${imageFit}`} href={detailsHref} name={localizedName} images={galleryImages} showAllImages={item.world === "hourly"} imageFit={imageFit} imagePosition={item.imagePosition} imageLabel={localizedName} linkLabel={`${details}: ${localizedName}`}>
      {!media.image ? <span className="discovery-card__missing-image">{translate("תמונה אינה זמינה")}</span> : null}
      {item.rating && <span className="rating-badge">★ {item.rating.toFixed(1)}</span>}
    </PreviewCardGallery>
    <FavoriteButton id={item.id} world={item.world} name={localizedName} location={`${location}, ${area}`} image={media.image || undefined} href={`/discover/place/${item.id}`} meta={price} />
    <div className="discovery-card__body">
      <span className="discovery-card__meta"><PinIcon />{location}<small>{area}</small></span>
      <h3><Link className="discovery-card__stretched-link" href={detailsHref} target="_blank" rel="noopener noreferrer" onClick={(event) => openPlaceInSameTabOnMobile(event, detailsHref)}>{localizedName}<span className="sr-only"></span></Link></h3>
      {description ? <p><CurrencyText text={description} /></p> : null}
      {features.length > 0 && <HorizontalChipRail className="discovery-card__chips" labels={features} ariaLabel={{he:"מאפיינים מרכזיים",en:"Key features",ru:"Основные удобства",fr:"Caractéristiques principales"}[language]} />}
      {item.world === "hourly" ? <footer className="discovery-card__hourly-footer">
          {price ? <div className="preview-card-price-row"><strong>{visiblePrice}</strong></div> : null}
          <CardContactActions key={item.id} world="hourly" placeId={item.id} placeName={localizedName} phone={item.phone} whatsapp={item.whatsapp} serviceName={item.name} />
        </footer> : price ? <footer><strong>{visiblePrice}</strong></footer> : null}
    </div>
  </article>;
}
