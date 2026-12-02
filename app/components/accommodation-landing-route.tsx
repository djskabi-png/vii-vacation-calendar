import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { StructuredData } from "./structured-data";
import { SearchExperience } from "../search/page";
import { bundledPublicCatalogSummaries } from "../lib/public-catalog-read.ts";
import { PublishedCatalogSeed } from "../lib/published-catalog-seed";
import type { Property } from "../data/site-data";
import { publicVacationLandingSeedProperties, publicVacationSearchProperties } from "../lib/public-vacation-search";
import {
  accommodationCategories,
  accommodationLandingForPath,
  accommodationRegions,
  type AccommodationCategoryId,
} from "../data/accommodation-landings";
import { breadcrumbSchema, collectionSchema, faqSchema } from "../lib/seo";
import { canonicalLegacyVacationSearchPath, semanticVacationFeaturesFromSearchParams, vacationSearchHasTransactionalState } from "../lib/legacy-search-intent.ts";
import { decodeLegacyFaq, legacyLandingEditorial, legacySocialMetadata } from "../lib/legacy-landing-editorial.ts";

import { readOnceInServerRequest } from "../lib/server-request-reads.ts";
import { vacationRegionByLabel } from "../data/vacation-landings";
import { serverPublicCopy } from "../i18n/server-public-copy";
import { localizedPath } from "../i18n/locale-routing";

function readAccommodationLanding(categoryId: AccommodationCategoryId, regionSlug?: string | null) {
  return readOnceInServerRequest("accommodation-landing:" + categoryId + ":" + (regionSlug || ""), async () => {
    const properties = publicVacationSearchProperties(await bundledPublicCatalogSummaries<Property>("vacations"));
    return { properties, landing: accommodationLandingForPath(categoryId, regionSlug, properties) };
  });
}

function readAccommodationEditorial(path: string, locale: string) {
  return readOnceInServerRequest("accommodation-editorial:" + locale + ":" + path, () => legacyLandingEditorial(path, locale));
}

export type AccommodationSearchParams = Promise<Record<string, string | string[] | undefined>>;

function urlSearchParams(values: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) value.forEach((item) => params.append(key, item));
    else if (value !== undefined) params.set(key, value);
  }
  return params;
}

export async function accommodationLandingMetadata(categoryId: AccommodationCategoryId, regionSlug?: string | null): Promise<Metadata> {
  const { landing } = await readAccommodationLanding(categoryId, regionSlug);
  if (!landing) return { robots: { index: false, follow: true } };
  const { language, translate } = await serverPublicCopy();
  const editorial = await readAccommodationEditorial(landing.path, language);
  const localizedTitle = translate(landing.title);
  const localizedDescription = translate(landing.description);
  if (editorial?.content) {
    const { metaTitle, metaDescription, title, indexable } = editorial.content;
    return { title: { absolute: translate(metaTitle || title) }, description: translate(metaDescription),
      alternates: { canonical: landing.path }, robots: !indexable || !landing.listings.length ? { index: false, follow: true } : undefined,
      ...legacySocialMetadata(editorial.tags, landing.path, translate(metaTitle || title), translate(metaDescription)) };
  }
  return {
    title: `${localizedTitle} | ${landing.listings.length === 1 ? translate(landing.category.countOne) : `${landing.listings.length} ${translate("מקומות")}`}`,
    description: localizedDescription,
    alternates: { canonical: landing.path },
    robots: landing.listings.length ? undefined : { index: false, follow: true },
    openGraph: {
      type: "website",
      url: landing.path,
      title: localizedTitle,
      description: localizedDescription,
      images: landing.listings[0]?.image ? [{ url: landing.listings[0].image, alt: landing.listings[0].name }] : undefined,
    },
  };
}

export async function AccommodationLandingRoute({ categoryId, regionSlug, searchParams }: { categoryId: AccommodationCategoryId; regionSlug?: string | null; searchParams?: AccommodationSearchParams }) {
  // These semantic category pages must be able to produce their first useful
  // document without a cold D1 catalog read. The accepted immutable snapshot
  // gives SSR the same canonical identities and filter fields on every edge;
  // PublishedCatalogSeed remains incomplete below, so the client still
  // refreshes from the current accepted /api/catalog generation after paint.
  const { properties: publishedProperties, landing } = await readAccommodationLanding(categoryId, regionSlug);
  if (!landing) notFound();
  if (searchParams) {
    const params = urlSearchParams(await searchParams);
    const canonical = !vacationSearchHasTransactionalState(params)
      ? canonicalLegacyVacationSearchPath({ location: landing.region?.label || "כל הארץ", type: landing.category.propertyTypes[0], features: semanticVacationFeaturesFromSearchParams(params) })
      : null;
    if (canonical) {
      const locale = (await headers()).get("x-vii-locale");
      redirect(`${locale && locale !== "he" ? `/${locale}` : ""}${canonical}`);
    }
  }
  const { language, translate } = await serverPublicCopy();
  const editorial = (await readAccommodationEditorial(landing.path, language))?.content;
  const pageTitle = translate(editorial?.title || landing.title);
  const pageDescription = translate(editorial?.summary || landing.description);
  const region = vacationRegionByLabel(landing.region?.label);
  const regionalLabel = region && translate(region.label);
  const mobileParent = region && regionalLabel ? {
    name: {
      he: `כל מקומות הנופש ב${regionalLabel}`,
      en: `All stays in ${regionalLabel}`,
      ru: `Все варианты отдыха в регионе ${regionalLabel}`,
      fr: `Tous les hébergements en ${regionalLabel}`,
    }[language],
    path: localizedPath(`/vacations/${region.slug}`, language),
  } : undefined;
  const breadcrumbs = [
    { name: translate("ראשי"), path: localizedPath("/", language) },
    { name: translate("נופש"), path: localizedPath("/search", language) },
    ...(mobileParent ? [mobileParent] : landing.region ? [{ name: translate(landing.category.title), path: localizedPath(landing.category.path, language) }] : []),
    { name: pageTitle, path: localizedPath(landing.path, language) },
  ];
  const featureCounts = new Map<string, number>();
  for (const property of landing.listings) {
    for (const feature of [...new Set(property.features)].slice(0, 20)) {
      if (feature.length < 3 || feature.length > 45) continue;
      featureCounts.set(feature, (featureCounts.get(feature) || 0) + 1);
    }
  }
  const commonFeatures = [...featureCounts]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "he"))
    .slice(0, 3)
    .map(([feature]) => feature);
  const onlineBookingCount = landing.listings.filter((property) => property.onlineAvailability && property.onlinePrices).length;
  const maximumGuests = Math.max(0, ...landing.listings.map((property) => property.guests || 0));
  const localPlaces = [...new Set(landing.listings.map((property) => property.location).filter(Boolean))].slice(0, 6);
  const countText = landing.listings.length === 1 ? landing.category.countOne : `${landing.listings.length} מקומות אירוח`;
  const featureText = commonFeatures.length ? commonFeatures.join(", ") : "פרטי היחידות והמתקנים משתנים ממקום למקום";
  const faqs = editorial ? decodeLegacyFaq(editorial.attributes.legacyFaq) || [] : [
    {
      question: `כמה אפשרויות של ${landing.title} מופיעות בעמוד?`,
      answer: `בעמוד מופיעים כעת ${countText} מהמלאי הפעיל. הרשימה מתעדכנת כאשר מקום נוסף נכנס לקטגוריה או מפסיק להיות פעיל.`,
    },
    {
      question: `אילו מתקנים אפשר למצוא אצל ${landing.title}?`,
      answer: `בין הפרטים שחוזרים במקומות שבעמוד: ${featureText}. את הרשימה המדויקת בודקים בעמוד של כל מקום, משום שהמתקנים אינם זהים בכל המתחמים.`,
    },
    {
      question: `האם אפשר להזמין ${landing.title} אונליין?`,
      answer: onlineBookingCount
        ? `${onlineBookingCount} מהמקומות בעמוד מנהלים גם זמינות וגם מחיר אונליין. במקומות האחרים ממשיכים לטלפון או לוואטסאפ כדי לאשר זמינות ומחיר.`
        : "במקומות שבעמוד ממשיכים לפנייה ישירה כדי לאשר זמינות ומחיר. האתר אינו מציג אפשרות להזמנה אונליין כאשר אין גם יומן זמינות וגם מחיר.",
    },
    {
      question: `מה כדאי לבדוק לפני שבוחרים ${landing.category.singular}?`,
      answer: `בודקים את מספר חדרי השינה והיחידות, הקיבולת, התמונות, המתקנים ומדיניות המקום. ${maximumGuests ? `הקיבולת הגבוהה ביותר שמופיעה כרגע בעמוד היא עד ${maximumGuests} אורחים ביחידה הגדולה.` : "הקיבולת המדויקת מופיעה בעמוד של כל מקום."}`,
    },
  ];
  const subject = landing.region ? `${landing.category.title} באזור ${landing.region.label}` : landing.category.title;
  const guideTitle = `איך בוחרים ${landing.title}`;
  const guideParagraphs = [
    `בעמוד מרוכזים ${countText} שמתאימים לחיפוש ${subject}. ${localPlaces.length > 1 ? `המלאי משתרע בין ${localPlaces.join(", ")}.` : localPlaces[0] ? `כל התוצאות בעמוד נמצאות ב${localPlaces[0]}.` : "המיקום המדויק מוצג בכל כרטיס."}`,
    `כדי לצמצם את הבחירה מתחילים בהרכב האורחים ובמספר חדרי השינה, ואז משווים תמונות, סידורי לינה ומתקנים. בין הפרטים הבולטים במלאי הנוכחי: ${featureText}. הנתונים המדויקים נשארים בעמוד של כל מקום ולא מוכללים אוטומטית לכל הקטגוריה.`,
    onlineBookingCount
      ? `${onlineBookingCount} מהמקומות בעמוד מאפשרים בדיקת מחיר וזמינות אונליין. בשאר המקומות הזמינות נבדקת בטלפון או בוואטסאפ, ולכן לא מוצג אישור אוטומטי שאין לו מקור.`
      : "המקומות בעמוד אינם מציגים כרגע גם מחיר וגם זמינות אונליין. ממשיכים לעמוד המקום ומשם לטלפון או לוואטסאפ לקבלת תשובה מדויקת.",
  ];
  // The complete SEO inventory includes every city for every category. Building
  // that graph on every request repeatedly filters the full catalog thousands
  // of times and can exhaust the edge CPU budget. Related navigation only needs
  // the bounded national-category and principal-region families.
  const relatedLinks = [
    ...accommodationCategories.map((category) => ({ categoryId: category.id, regionSlug: undefined as string | undefined })),
    ...accommodationRegions.map((region) => ({ categoryId: landing.category.id, regionSlug: region.slug })),
  ]
    .map((candidate) => accommodationLandingForPath(candidate.categoryId, candidate.regionSlug, publishedProperties))
    .filter((candidate): candidate is NonNullable<typeof candidate> => Boolean(candidate))
    .filter((candidate) => candidate.path !== landing.path && candidate.listings.length > 0)
    .sort((left, right) => {
      const sameDestinationLeft = Number(Boolean(landing.region && left.region?.slug === landing.region.slug));
      const sameDestinationRight = Number(Boolean(landing.region && right.region?.slug === landing.region.slug));
      const sameCategoryLeft = Number(left.category.id === landing.category.id);
      const sameCategoryRight = Number(right.category.id === landing.category.id);
      return sameDestinationRight - sameDestinationLeft || sameCategoryRight - sameCategoryLeft || right.listings.length - left.listings.length;
    })
    .slice(0, 10)
    .map((candidate) => ({ label: candidate.title, href: candidate.path }));
  // Keep every matching identity and filter while staying below the edge HTML
  // response budget. Heavy availability and gallery depth refresh client-side.
  const initialListings = publicVacationLandingSeedProperties(landing.listings.slice(0, 60));
  const structuredListings = initialListings;

  return <>
    <StructuredData data={collectionSchema(
      pageTitle,
      pageDescription,
      landing.path,
      structuredListings.map((property) => ({ name: property.name, path: `/business?id=${property.slug}`, image: property.image })),
    )} />
    <StructuredData data={breadcrumbSchema(breadcrumbs)} />
    {landing.listings.length || editorial ? <StructuredData data={faqSchema(faqs)} /> : null}
    <PublishedCatalogSeed world="vacations" entries={initialListings} complete={false}><SearchExperience landing={{
      path: landing.path,
      title: pageTitle,
      description: pageDescription,
      breadcrumb: pageTitle,
      mobileParent,
      type: landing.category.propertyTypes[0],
      types: landing.category.propertyTypes,
      resultNoun: landing.category.title,
      resultNounOne: landing.category.countOne,
      area: landing.region?.label,
      listingSlugs: landing.listings.map((property) => property.slug),
      guideTitle: editorial?.body.startsWith("## ") ? editorial.body.split("\n\n", 1)[0].slice(3) : guideTitle,
      guideParagraphs: editorial ? editorial.body.split(/\n{2,}/).filter(Boolean).slice(editorial.body.startsWith("## ") ? 1 : 0) : landing.listings.length ? guideParagraphs : [pageDescription],
      guideHasLegacyHeadings: Boolean(editorial),
      faqs: landing.listings.length || editorial ? faqs : [],
      relatedLinks,
    }} /></PublishedCatalogSeed>
  </>;
}
