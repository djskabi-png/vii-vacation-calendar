import { Suspense } from "react";
import { ResultsLoading } from "../components/results-loading";
import { NearbyRouteActivation } from "../components/nearby-route-activation";
import { nearbyPageContent, nearbyPageFaq } from "../lib/nearby-page-content";
import { faqSchema } from "../lib/seo";
import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "../components/page-shell";
import { StructuredData } from "../components/structured-data";
import { paidAttractions } from "../data/world-data";
import { breadcrumbSchema, collectionSchema } from "../lib/seo";
import { AttractionsExplorer } from "./attractions-explorer";
import { SearchAfterResults } from "../components/search-after-results";
import { SpecialWorldSearch } from "../components/special-world-search";
import { managedDiscoveryItems } from "../lib/managed-public-content";
import { DiscoveryWorldHero } from "../components/discovery-world-hero";
import { readWorldLandingPresentation } from "../lib/world-landing-presentation";
import { BreadcrumbTrail } from "../components/breadcrumb-trail";
import type { WorldDepthTopic } from "../lib/world-depth-topics";
import { activityRegion, activityType } from "../lib/activity-discovery-taxonomy";
import { headers } from "next/headers";
import { worldDepthCopy } from "../lib/world-depth-copy";
import { serverLocalePath } from "../i18n/server-public-copy";

export async function generateMetadata(): Promise<Metadata> {
  const canonical = await serverLocalePath("/attractions");
  return {
    title: "אטרקציות בתשלום בישראל לפי אזור וסוג חוויה",
    description: "אטרקציות, סיורים וחוויות בתשלום לפי אזור, הרכב וסוג פעילות, עם התאמת ספק ותהליך הזמנה ברור באתר.",
    alternates: { canonical },
    openGraph: {
      type: "website",
      url: canonical,
      title: "אטרקציות בישראל",
      description: "בוחרים אזור וסוג פעילות ומוצאים חוויות שמתאימות בדיוק להרכב שלכם.",
    },
  };
}

export default async function AttractionsPage({ topic, nearbyLanding = false }: { topic?: WorldDepthTopic; nearbyLanding?: boolean } = {}) {
  const inventory = managedDiscoveryItems(paidAttractions, "attractions");
  const topicInventory = inventory.then((attractions) => {
    return topic ? attractions.filter((item) => (!topic.params.area || activityRegion(item) === topic.params.area) && (!topic.params.type || activityType(item) === topic.params.type)) : attractions;
  });
  const [presentation, request] = await Promise.all([
    readWorldLandingPresentation("attractions"),
    topic ? headers() : null,
  ]);
  const topicCopy = nearbyLanding ? nearbyPageContent.attractions : topic ? worldDepthCopy(topic.label, request?.get("x-vii-locale") ?? null, "activities") : null;
  return <PageShell variant="activities">
    <main id="main-content" className="attractions-page">
      <StructuredData data={breadcrumbSchema([{ name: "ראשי", path: "/" }, { name: "אטרקציות", path: "/attractions/" }, ...(nearbyLanding ? [{name:nearbyPageContent.attractions.title,path:nearbyPageContent.attractions.path}] : topic ? [{ name: topic.label, path: `/attractions/explore/${topic.slug}` }] : [])])} />
      <SpecialWorldSearch active="attractions" targetId="attraction-search" initialArea={topic?.params.area} description="בחרו אזור וסוג חוויה" />
      <BreadcrumbTrail className="world-breadcrumbs" items={[{ name: "ראשי", path: "/" }, { name: "אטרקציות", path: "/attractions" }, ...(nearbyLanding ? [{name:nearbyPageContent.attractions.title,path:nearbyPageContent.attractions.path}] : topic ? [{ name: topic.label }] : [])]} />
      <DiscoveryWorldHero className="attractions-hero" showBreadcrumbs={false} type="attractions" presentation={topicCopy ? { ...presentation, ...topicCopy } : presentation} breadcrumbs={[]} countValue={<Suspense fallback={<i className="discovery-count-space" aria-hidden="true" />}><DirectoryInventoryCount inventory={topicInventory} /></Suspense>} countLabel="חוויות לבחירה" targetId="attraction-search" />
      <Suspense fallback={<section id="attraction-search" className="section shell"><ResultsLoading label="טוענים תוצאות" /></section>}>
        <DirectoryBody inventory={inventory} topicInventory={topicInventory} topic={topic} nearbyLanding={nearbyLanding} topicCopy={topicCopy} />
      </Suspense>
    </main>
  </PageShell>;
}

async function DirectoryInventoryCount({ inventory }: { inventory: Promise<unknown[]> }) {
  return (await inventory).length;
}

async function DirectoryBody({ inventory, topicInventory, topic, nearbyLanding, topicCopy }: {
  inventory: ReturnType<typeof managedDiscoveryItems>;
  topicInventory: ReturnType<typeof managedDiscoveryItems>;
  topic?: WorldDepthTopic;
  nearbyLanding: boolean;
  topicCopy: { title: string; description: string } | null;
}) {
  const [attractions, topicItems] = await Promise.all([inventory, topicInventory]);
  return <>
      <StructuredData data={collectionSchema(topicCopy?.title || "אטרקציות בתשלום בישראל", topicCopy?.description || "אטרקציות, סיורים וחוויות לפי אזור וסוג פעילות.", nearbyLanding ? nearbyPageContent.attractions.path : topic ? `/attractions/explore/${topic.slug}` : "/attractions/", topicItems.map((item) => ({ name: item.name, path: `/discover/place/${item.id}` })))} />
      {nearbyLanding && <NearbyRouteActivation />}
      <section id="attraction-search" className="section shell trail-explorer attraction-explorer"><AttractionsExplorer items={attractions} initialArea={topic?.params.area} initialType={topic?.params.type} /></section>
      <section className="attraction-trust"><div className="shell"><div><strong>מידע מאומת</strong><span>מוצגים ספק, אזור, תנאים ודרך הזמנה ברורה.</span></div><div><strong>בלי הפתעות בהזמנה</strong><span>המגבלות, הביטוח, מדיניות הביטול ומה כלול מוצגים לפני אישור.</span></div><div><strong>הכל במקום אחד</strong><span>המידע ודרך ההזמנה נשארים בתוך V, בהתאם לשיטת המכירה של הספק.</span></div><Link href="/trails">מסלולי טיול עצמאיים</Link></div></section>
      {nearbyLanding && <><StructuredData data={faqSchema(nearbyPageFaq("attractions"))} /><section className="section shell managed-search-faq"><h2>שאלות נפוצות</h2><p>{nearbyPageContent.attractions.body}</p>{nearbyPageFaq("attractions").map(item=><details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section></>}
      <SearchAfterResults world="activities" baseParams={topic?.params} inventory={attractions.map((item) => ({ location: item.location, area: activityRegion(item) || "", type: activityType(item) || undefined }))} reviewHighlights={topicItems.filter((item) => typeof item.rating === "number").sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 3).map((item) => ({ name: item.name, href: `/discover/place/${item.id}`, rating: item.rating || 0, context: item.sourceName ? `דירוג מתוך ${item.sourceName}` : undefined }))} />
  </>;
}
