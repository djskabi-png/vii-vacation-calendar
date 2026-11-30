import type { Metadata } from "next";
import { placeRecommendationPayload } from "../../../lib/place-recommendation-payload";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import DiscoveryPlacePage from "../client-page";
import { discoveryItems, hourlyPlacesFromCatalog, spaPlacesFromSites, type DiscoveryItem } from "../../../data/world-data";
import { StructuredData } from "../../../components/structured-data";
import { breadcrumbSchema, discoverySchema, faqSchema, worldBreadcrumb } from "../../../lib/seo";
import { ViewedItemBootstrap } from "../../../components/viewed-item-bootstrap";
import { getSpaDetails } from "../../../data/spa-details";
import { getProviderDetails } from "../../../data/provider-details";
import { getHourlyDetails } from "../../../data/hourly-details";
import { getActivityDetails } from "../../../data/activity-details";
import spaLegacyAliases from "../../../data/spaplus-legacy-aliases.json";
import { bundledPublicCatalogSelectedSummaries, publicCatalogSelectedSummaries } from "../../../lib/public-catalog-read.ts";
import { spaPlusSiteById, type SpaPlusSite } from "../../../data/spaplus";
import { spaEditorialDescription, spaEditorialTitle } from "../../../data/spa-editorial";
import hourlyCatalog from "../../../data/sergey-hourly-catalog.json";
import { managedDiscoveryItems } from "../../../lib/managed-public-content";
import { serverLocalePath, serverPublicCopy } from "../../../i18n/server-public-copy";
import { hourlyBreadcrumbsForLocation } from "../../../data/world-search-landings";
import { spaBreadcrumbsForLocation } from "../../../data/spa-search-landings";
import { discoveryBreadcrumbsForLocation } from "../../../lib/place-breadcrumb-locations";
import { providerSearchBreadcrumbs } from "../../../lib/provider-search-state";
import InactiveBusinessPage, { inactiveBusinessMetadata } from "../../../components/inactive-business-page";
import { inactiveBusiness, type InactiveBusiness } from "../../../lib/inactive-business-archive.ts";
import { localSupplierMediaUrl } from "../../../lib/supplier-media-identity.ts";
import { supplierVideos } from "../../../lib/supplier-videos";
import { verifiedSupplierVideosFor } from "../../../lib/verified-supplier-videos";

type Props = { params: Promise<{ id: string }> };

const resolveItem = cache(async (id: string) => {
  const spaAlias = (spaLegacyAliases as Record<string, string>)[id];
  if (spaAlias) redirect(await serverLocalePath(`/discover/place/${spaAlias}`));
  let items: DiscoveryItem[] = discoveryItems;
  let spaSite: SpaPlusSite | undefined;
  let hourlyPlace: (typeof hourlyCatalog.places)[number] | undefined;
  if (/^spa-\d+$/.test(id)) {
    const supplierId = Number(id.slice("spa-".length));
    const [acceptedSite] = await publicCatalogSelectedSummaries<SpaPlusSite>("spa", [supplierId]);
    if (!acceptedSite) return null;
    const [selectedItem] = spaPlacesFromSites([acceptedSite]);
    items = [selectedItem, ...discoveryItems.filter((entry) => entry.world === "spa" && entry.id !== id)];
    spaSite = acceptedSite;
  } else if (/^hourly-\d+$/.test(id)) {
    const supplierId = Number(id.slice("hourly-".length));
    let [acceptedPlace] = await bundledPublicCatalogSelectedSummaries<(typeof hourlyCatalog.places)[number]>("rooms", [supplierId]);
    if (!acceptedPlace) [acceptedPlace] = await publicCatalogSelectedSummaries<(typeof hourlyCatalog.places)[number]>("rooms", [supplierId]);
    const selectedItem = acceptedPlace ? hourlyPlacesFromCatalog([acceptedPlace])[0] : undefined;
    // Keep the selected accepted snapshot without a cold runtime catalog read.
    items = discoveryItems.filter((entry) => entry.world === "hourly")
      .map((entry) => selectedItem?.id === entry.id ? selectedItem : entry);
    if (selectedItem && !items.some((entry) => entry.id === selectedItem.id)) items.unshift(selectedItem);
    hourlyPlace = acceptedPlace;
  } else {
    const [providers, attractions] = await Promise.all([
      managedDiscoveryItems(discoveryItems.filter((entry) => entry.world === "providers"), "providers"),
      managedDiscoveryItems(discoveryItems.filter((entry) => entry.world === "activities"), "attractions"),
    ]);
    const managed = new Map([...providers, ...attractions].map((entry) => [entry.id, entry]));
    items = discoveryItems.map((entry) => managed.get(entry.id) || entry);
  }
  const item = items.find((entry) => entry.id === id);
  if (!item) return null;
  return { item: spaSite ? { ...item, description: spaSite.shortDescription || spaEditorialDescription(spaSite) } : item, items, spaSite, hourlyPlace };
});

async function inactiveDiscoveryItem(id: string): Promise<InactiveBusiness | null> {
  const match = /^(spa|hourly)-(\d+)$/.exec(id);
  if (!match) return null;
  const supplierId = Number(match[2]);
  const world = match[1] === "spa" ? "spa" : "rooms";
  const archived = await inactiveBusiness(world, supplierId);
  if (archived || world !== "spa") return archived;

  // Earlier catalog imports did not write SPA archive rows. Preserve the
  // existing destination as an information page when the supplier is retired.
  const historical = spaPlusSiteById(id);
  if (!historical) return null;
  const item = spaPlacesFromSites([historical])[0];
  const image = localSupplierMediaUrl(item.image || "") || "";
  return {
    id: `spa:${supplierId}`,
    world,
    supplierId,
    canonicalPath: `/discover/place/${id}`,
    legacyPaths: [],
    name: item.name,
    description: item.description,
    location: item.location,
    area: item.area,
    image,
    images: image ? [image] : [],
  };
}

function itemFaq(item: DiscoveryItem, spaSite?: SpaPlusSite, hourlyPlace?: (typeof hourlyCatalog.places)[number]) {
  if (item.world === "spa") return getSpaDetails(item.id, spaSite)?.faq || [];
  if (item.world === "providers") return getProviderDetails(item.id)?.faq || [];
  if (item.world === "hourly") return getHourlyDetails(item, hourlyPlace).faq;
  if (item.world === "activities") return getActivityDetails(item).faq;
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = (await params).id;
  const resolved = await resolveItem(id);
  if (!resolved) {
    const archived = await inactiveDiscoveryItem(id);
    return archived ? inactiveBusinessMetadata(archived) : { title: "המקום אינו זמין", robots: { index: false, follow: false } };
  }
  const { item, spaSite } = resolved;
  const indexable = item.indexable === true || (item.indexable !== false && (item.world === "spa" || item.world === "hourly" || item.world === "activities"));
  const { translate } = await serverPublicCopy();
  const title = translate(spaSite ? spaEditorialTitle(spaSite) : item.name);
  const description = translate(spaSite ? spaSite.shortDescription || spaEditorialDescription(spaSite) : item.description);
  const canonical = await serverLocalePath(`/discover/place/${item.id}`);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: item.image ? { type: "website", url: canonical, title, description, images: [{ url: item.image }] } : { type: "website", url: canonical, title, description },
    robots: indexable ? { index: true, follow: true } : { index: false, follow: true },
  };
}

export default async function Page({ params }: Props) {
  const id = (await params).id;
  const resolved = await resolveItem(id);
  if (!resolved) {
    const archived = await inactiveDiscoveryItem(id);
    if (archived) return <InactiveBusinessPage place={archived} />;
    notFound();
  }
  const { item, items, spaSite, hourlyPlace } = resolved;
  const sourceMedia = spaSite || hourlyPlace;
  const poster = item.image || item.images?.[0] || "";
  const supplierMedia = supplierVideos(sourceMedia && "videos" in sourceMedia ? sourceMedia.videos : undefined, poster);
  const videos = supplierMedia.length ? supplierMedia : verifiedSupplierVideosFor(item.id, poster);
  const indexable = item.indexable === true || (item.indexable !== false && (item.world === "spa" || item.world === "hourly" || item.world === "activities"));
  const providerBreadcrumbs = item.world === "providers" ? providerSearchBreadcrumbs(item) : null;
  const itemBreadcrumbs = item.world === "hourly"
    ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...hourlyBreadcrumbsForLocation(item.area, item.location), { name: item.name, path: `/discover/place/${item.id}` }]
    : item.world === "spa"
      ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...spaBreadcrumbsForLocation(item.area, item.location), { name: item.name, path: `/discover/place/${item.id}` }]
    : item.world === "activities"
      ? [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...discoveryBreadcrumbsForLocation("activities", item.area, item.location), { name: item.name, path: `/discover/place/${item.id}` }]
      : [{ name: "ראשי", path: "/" }, worldBreadcrumb(item.world), ...(providerBreadcrumbs?.category ? [providerBreadcrumbs.category] : []), ...(providerBreadcrumbs?.regions || []), { name: item.name, path: `/discover/place/${item.id}` }];
  return <>
    <ViewedItemBootstrap id={item.id} world={item.world} name={item.name} location={`${item.location}, ${item.area}`} image={item.image} href={`/discover/place/${item.id}`} meta={item.priceLabel || item.duration} />
    {indexable ? <StructuredData data={discoverySchema(item)} /> : null}
    {itemFaq(item, spaSite, hourlyPlace).length ? <StructuredData data={faqSchema(itemFaq(item, spaSite, hourlyPlace))} /> : null}
    <StructuredData data={breadcrumbSchema(itemBreadcrumbs)} />
    <DiscoveryPlacePage initialId={item.id} initialItem={item} {...placeRecommendationPayload(item, items, crypto.randomUUID())}
      initialSpaDetails={spaSite ? getSpaDetails(item.id, spaSite) : undefined}
      initialHourlyDetails={hourlyPlace ? getHourlyDetails(item, hourlyPlace) : undefined}
      videos={videos.length ? videos : undefined} />
  </>;
}
