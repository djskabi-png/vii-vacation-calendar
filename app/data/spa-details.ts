import { spaPlusAudience, spaPlusSiteById, type SpaPlusSite } from "./spaplus";
import { spaEditorialSummary } from "./spa-editorial";
import { isSpaDayPassPackage, spaPackageIncludesMeal } from "./spa-audience";

export type SpaPackage = {
  id: string;
  title: string;
  audience: "יחיד" | "זוג" | "קבוצה" | "יום כיף" | "לא צוין";
  price: string;
  duration?: string;
  durationMinutes?: number | null;
  people?: number | null;
  group?: boolean;
  isDayPass?: boolean;
  includesMeal?: boolean;
  includes: string[];
  image?: string;
  bookingUrl: string;
};

export type SpaDetails = {
  siteId: number;
  editorialSummary: string;
  sourceAbout?: string[];
  packages: SpaPackage[];
  facilities: string[];
  optionalFacilities?: string[];
  treatments?: { name: string; durations?: string[]; priceNote?: string }[];
  suitableFor: string[];
  address?: string;
  phone?: string;
  hours: string[];
  arrivalNotes?: string[];
  faq?: { question: string; answer: string }[];
  bookingUrl: string;
};

const weekdays = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

export function publicSpaBookingUrl(value: string): string {
  const url = new URL(value);
  url.searchParams.set("isFrame", "1");
  url.searchParams.set("domainSrc", "vii");
  return url.toString();
}

export function getSpaDetails(id: string, suppliedSite?: SpaPlusSite): SpaDetails | undefined {
  const site = suppliedSite || spaPlusSiteById(id);
  if (!site) return undefined;
  const packages: SpaPackage[] = site.packages.map((pack) => ({
    id: String(pack.id),
    title: pack.title,
    audience: spaPlusAudience(pack),
    price: `₪ ${pack.price.toLocaleString("he-IL")}`,
    duration: pack.durationMinutes ? `${pack.durationMinutes} דקות` : undefined,
    durationMinutes: pack.durationMinutes,
    people: pack.people,
    group: pack.group,
    isDayPass: isSpaDayPassPackage(pack),
    includesMeal: spaPackageIncludesMeal(pack),
    includes: [],
    image: pack.image || undefined,
    bookingUrl: publicSpaBookingUrl(pack.bookingUrl || site.bookingUrl!),
  })).sort((a, b) => {
    const price = (value: string) => Number(value.replace(/[^0-9.]/g, ""));
    return price(a.price) - price(b.price) || Number(a.id) - Number(b.id);
  });
  const suitableFor = [...new Set(packages.map((pack) => pack.audience).filter((value) => value !== "לא צוין"))];
  const hours = site.opening.map((time, index) => `${weekdays[index] || `יום ${index + 1}`}: ${time === "closed" ? "סגור" : time}`);
  return {
    siteId: site.id,
    editorialSummary: spaEditorialSummary(site),
    ...(site.about?.length ? { sourceAbout: site.about.filter(Boolean) } : {}),
    packages,
    facilities: [...new Set((site.features || []).map(label => label.trim()).filter(Boolean))],
    optionalFacilities: [...new Set((site.optionalFeatures || []).filter(feature => !feature.packageId).map(feature => feature.label.trim()).filter(Boolean))],
    suitableFor,
    address: [site.address, site.city].filter(Boolean).join(", "),
    phone: site.phone || undefined,
    hours,
    bookingUrl: publicSpaBookingUrl(site.bookingUrl!),
  };
}
