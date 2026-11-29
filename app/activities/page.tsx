import type { Metadata } from "next";
import Link from "next/link";
import { trails } from "../data/trail-data";
import { PageShell } from "../components/page-shell";
import { TrailCard } from "../components/trail-card";
import { paidAttractions } from "../data/world-data";
import { BreadcrumbTrail } from "../components/breadcrumb-trail";
import { StructuredData } from "../components/structured-data";
import { breadcrumbSchema, collectionSchema } from "../lib/seo";
import { HomeMobileRail } from "../components/home-mobile-rail";
import { serverLocalePath } from "../i18n/server-public-copy";

export async function generateMetadata(): Promise<Metadata> {
  const canonical = await serverLocalePath("/activities");
  const title = "מסלולי טיול ואטרקציות בישראל";
  const description = "מסלולי טיול עצמאיים ואטרקציות בתשלום לפי אזור, זמן ואופי החופשה.";
  return { title, description, alternates: { canonical }, openGraph: { type: "website", url: canonical, title, description } };
}

export default function ActivitiesPage() {
  return <PageShell variant="activities">
    <main id="main-content" className="activities-hub">
      <StructuredData data={breadcrumbSchema([{ name: "ראשי", path: "/" }, { name: "מסלולי טיול ואטרקציות", path: "/activities" }])} />
      <StructuredData data={collectionSchema("מסלולי טיול ואטרקציות", "מסלולי טיול עצמאיים ואטרקציות בתשלום ברחבי ישראל.", "/activities", [{ name: "מסלולי טיול", path: "/trails" }, { name: "אטרקציות", path: "/attractions" }])} />
      <BreadcrumbTrail className="world-breadcrumbs" items={[{ name: "ראשי", path: "/" }, { name: "מסלולי טיול ואטרקציות" }]} />
      <section className="world-hero activities-hub__hero"><div className="shell"><h1>בוחרים איך לבלות את היום</h1><p>שני אזורים ברורים: מסלול עצמאי בטבע עם מידע מלא, או אטרקציה בתשלום עם התאמת ספק ותהליך הזמנה.</p><div className="activities-hub__choices"><Link href="/trails"><strong>מסלולי טיולים</strong><span>{trails.length} מסלולים מומלצים עם מקור רשמי ומידע מלא</span><small>למסלולים</small></Link><Link href="/attractions"><strong>אטרקציות בתשלום</strong><span>שטח, מים, סוסים, אוכל וסדנאות</span><small>לאטרקציות</small></Link></div></div></section>

      <section id="independent-trails" className="section shell activities-hub__trails"><div className="section-head"><div><h2>מסלולים שהופקו במיוחד למטיילי וי פור ויקיישן</h2><p>כל מסלול כולל זמן, קושי, אופי, עונה, בטיחות וקישור למקור הרשמי.</p></div><Link href="/trails">לכל {trails.length} המסלולים</Link></div><HomeMobileRail shufflePlaces id="activities-trails" placeLimit={4} label="מסלולים שהופקו במיוחד למטיילי וי פור ויקיישן" className="trail-grid trail-grid--featured">{trails.map((trail) => <TrailCard key={trail.slug} trail={trail} compact />)}</HomeMobileRail><Link className="button primary activities-hub__all" href="/trails">מציאת מסלול לפי אזור וקושי</Link></section>

      <section id="bookable-activities" className="section section-tint"><div className="shell activities-hub__paid"><div><span className="eyebrow">אטרקציות בתשלום</span><h2>{paidAttractions.length} סוגי חוויה שמתחילים בבחירה נכונה</h2><p>עמוד נפרד שמאפשר לסנן לפי אזור וסוג חוויה, להבין מה כלול ולעבור להזמנה רק לאחר אימות הספק, המחיר והזמינות.</p><Link className="button primary" href="/attractions">לעמוד האטרקציות</Link></div><div className="activities-hub__paid-types">{paidAttractions.slice(0, 6).map((item) => <Link key={item.id} href={`/discover/place/${item.id}`}><strong>{item.name}</strong><span>{item.location}</span></Link>)}</div></div></section>
    </main>
  </PageShell>;
}
