import { readEffectiveWorldCss } from "./helpers/world-css.mjs";
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('popular searches has one centered heading and preserves all managed quick links',()=>{
 const source=read('app/components/home-discovery-sections.tsx');
 assert.doesNotMatch(source,/קיצורי דרך|home-popular-rail/);
 assert.match(source,/<Search aria-hidden="true" \/><h2 id=\{`\$\{id\}-title`\}>\{translate\("חיפושים פופולריים"\)\}/);
 assert.match(source,/presentation\.popular\.map/);
 assert.match(source,/href=\{localizedPath\(item\.href, language\)\}/);
 assert.match(source,/HomeSliderControls railId=\{`\$\{id\}-track`\}/);
 assert.match(source,/className="home-visual-searches__track"[^>]*data-horizontal-rail/);
 assert.match(source,/home-city-rail/);assert.match(source,/home-type-rail/);
 assert.match(readEffectiveWorldCss(),/\.home-visual-searches__head\s*\{[^}]*justify-content:\s*center/);
});
test('popular searches stay in one horizontally scrollable row on desktop and mobile',()=>{
 const globalCss=readEffectiveWorldCss();
 const mobileCss=read('app/home-mobile.css');
 assert.match(globalCss,/\.home-visual-searches__track\s*\{[^}]*grid-auto-flow:\s*column;[^}]*overflow-x:\s*auto;[^}]*scroll-snap-type:\s*inline mandatory/s);
 assert.match(globalCss,/\.home-popular-search-item\s*\{[^}]*scroll-snap-align:\s*start/);
 assert.match(globalCss,/\.home-visual-searches__track\s*>\s*\.home-popular-search-item\s*>\s*a\s*\{/);
 assert.match(mobileCss,/\.home-page \.home-visual-searches__track\s*\{[^}]*grid-auto-flow:column;[^}]*overflow-x:auto;[^}]*overflow-y:hidden/s);
 assert.doesNotMatch(mobileCss,/\.home-page \.home-visual-searches\s*>\s*div:last-child\s*\{[^}]*grid-template-columns:repeat\(2/);
});
test('world openings retain H1, intro, search, breadcrumbs and truthful imagery without slogan stacking',()=>{
 const hero=read('app/components/discovery-world-hero-view.tsx');
 assert.doesNotMatch(hero,/className="discovery-world-hero__eyebrow"/);
 for(const text of ['<h1>{presentation.title}</h1>','{presentation.description}','<BreadcrumbTrail','<WorldTopicImage','{children}'])assert.ok(hero.includes(text),text);
 assert.doesNotMatch(read('app/components/world-landing.tsx'),/>הפסקה טובה מתחילה כאן</);
 assert.doesNotMatch(read('app/components/national-world-heroes.tsx'),/className="events-hero__eyebrow"/);
 assert.match(read('app/events/page.tsx'),/<SearchBox mode="events"/);
});
test('search-depth keeps useful SEO, FAQs, reviews and semantic related links without production labels',()=>{
 const source=read('app/components/search-after-results.tsx');
 assert.doesNotMatch(source,/<span className="eyebrow">\{(?:content|discovery)\.eyebrow\}<\/span>|<p>\{discovery\.intro\}<\/p>/);
 for(const text of ['faqSchema(localizedContent.faqs)','content.paragraphs.map(translate)','content.faqs.map','localizedContent.paragraphs.map','localizedContent.faqs.map','reviews.map','discovery.title','regionLinks','cityLinks','typeLinks','smartLinks','trailLinks','providerLinks'])assert.ok(source.includes(text),text);
 assert.doesNotMatch(source,/image-context-label|Illustrative image|תמונת המחשה/);
});
test('declutter keeps article facts and trail safety while removing editorial production labels',()=>{
 const article=read('app/guides/article/client-page.tsx');
 for(const text of ['article.category','article.dateLabel','article.readTime','article.checklist.map','toggleChecklist'])assert.ok(article.includes(text),text);
 assert.doesNotMatch(article,/EditorialIllustrationLabel|תמונת המחשה/);
 const trail=read('app/trails/[slug]/page.tsx');
 for(const text of ['trail.safety.map','trail.sourceName','המידע אינו אישור שהמסלול פתוח כרגע','trail.dayPlan.map'])assert.ok(trail.includes(text),text);
 const home=read('app/components/home-showcase.tsx');assert.match(home,/\{video.note\}/);
 const detail=read('app/business/client-page.tsx');assert.match(detail,/חדרי שינה אינם יחידות אירוח/);
});
