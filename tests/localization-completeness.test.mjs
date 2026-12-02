import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const hebrew = /[\u0590-\u05ff]/;
// The administrator console and platform explainer are noindex, Hebrew-only surfaces.
const sourceScanExcludedDirectories = new Set(["i18n", "platform", "admin"]);

function addPhrase(phrases, value) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (hebrew.test(normalized) && normalized.length <= 700) phrases.add(normalized);
}

async function collectSourcePhrases(directory, phrases) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      // /platform is a noindex Hebrew stakeholder document, not a localized public-product route.
      if (!sourceScanExcludedDirectories.has(entry.name)) await collectSourcePhrases(path, phrases);
      continue;
    }
    // Editorial bodies are explicitly Hebrew-only publications, not approved
    // translations. Image metadata uses its own four-language typed inventory.
    // Their visibility/indexability is tested in editorial-worlds.test.mjs.
    if (!/\.(?:ts|tsx)$/.test(entry.name) || entry.name.startsWith("admin-") || ["legacy-vacation-profiles.ts", "editorial-world-articles.ts", "editorial-world-links.ts", "editorial-image-copy.ts", "editorial-cover.tsx", "world-editorial-links.tsx", "quality-platform.ts", "homepage-content-inventory.ts", "search-filter-labels.ts"].includes(entry.name)) continue;
    // Private notifications, email templates and editorial tooling are outside public-page localization.
    if (["operations-notifications.ts", "search-editorial-checks.ts", "join-receipt-email.ts", "vii-email-layout.ts"].includes(entry.name)) continue;
    const source = await readFile(path, "utf8");
    const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, entry.name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      // Hebrew matching patterns identify supplier facts. They are never rendered.
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "RegExp") return;
      if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) addPhrase(phrases, node.text);
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
}

test("every static Hebrew source phrase has a non-Hebrew translation in every public language", async () => {
  const phrases = new Set();
  await collectSourcePhrases(resolve(root, "app"), phrases);
  for (const language of ["en", "ru", "fr"]) {
    const dictionary = JSON.parse(await readFile(resolve(root, `app/i18n/translations.${language}.generated.json`), "utf8"));
    const legacyDictionary = JSON.parse(await readFile(resolve(root, "app/data/legacy-vacation-ui-translations.json"), "utf8"));
    const bookingHubDictionary = JSON.parse(await readFile(resolve(root, "app/data/booking-hub-translations.json"), "utf8"));
    const hourlyDictionary = JSON.parse(await readFile(resolve(root, "app/data/hourly-ui-translations.json"), "utf8"));
    const providerJoinDictionary = JSON.parse(await readFile(resolve(root, "app/data/provider-join-translations.json"), "utf8"));
    const spaUiDictionary = JSON.parse(await readFile(resolve(root, "app/data/spa-ui-translations.json"), "utf8"));
    const catalogAdminDictionary = JSON.parse(await readFile(resolve(root, "app/data/catalog-admin-translations.json"), "utf8"));
    const emailPolishDictionary = JSON.parse(await readFile(resolve(root, "app/data/email-polish-translations.json"), "utf8"));
    const depthDictionary = JSON.parse(await readFile(resolve(root, "app/data/world-depth-translations.json"), "utf8"));
    const visitorDictionary = JSON.parse(await readFile(resolve(root, "app/data/visitor-ui-translations.json"), "utf8"));
    const publicReviewDictionary = JSON.parse(await readFile(resolve(root, "app/data/public-review-translations.json"), "utf8"));
    for (const [phrase, translations] of Object.entries(visitorDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(publicReviewDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(depthDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(legacyDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(bookingHubDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(hourlyDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(providerJoinDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(spaUiDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(catalogAdminDictionary)) dictionary[phrase] = translations[language];
    for (const [phrase, translations] of Object.entries(emailPolishDictionary)) dictionary[phrase] = translations[language];
    const missing = [...phrases].filter((phrase) => !dictionary[phrase]);
    const mixed = Object.entries(dictionary).filter(([, translation]) => hebrew.test(translation)).map(([phrase]) => phrase);
    assert.deepEqual(missing, [], `${language} is missing ${missing.length} source phrases`);
    assert.deepEqual(mixed, [], `${language} keeps Hebrew in ${mixed.length} translations`);
  }
});

test("localized routes translate the server response and retain safe hydration", async () => {
  const provider = await readFile(resolve(root, "app/i18n/locale-provider.tsx"), "utf8");
  const layout = await readFile(resolve(root, "app/layout.tsx"), "utf8");
  const card = await readFile(resolve(root, "app/components/discovery-card.tsx"), "utf8");
  const worker = await readFile(resolve(root, "worker/index.ts"), "utf8") + await readFile(resolve(root, "worker/localized-html.ts"), "utf8");
  assert.match(provider, /initialLanguage = "he"/);
  assert.match(layout, /<LocaleProvider\s+initialLanguage=\{locale\}(?:\s|>)/);
  assert.match(layout, /data-locale-pending/);
  assert.match(worker, /serverTranslations/);
  assert.match(worker, /translateServerText/);
  assert.match(worker, /script\[type="application\/ld\+json"\]/);
  assert.match(worker, /translateSeoHtml\(rewritten, locale\)/);
  assert.doesNotMatch(worker, /body \*:not\(script\):not\(style\):not\(noscript\)/);
  assert.match(provider, /function revealLocalizedDocument\(\)/);
  assert.doesNotMatch(provider, /useLayoutEffect/);
  assert.match(provider, /textNode\.data !== lastTranslatedText\.get\(textNode\)/);
  assert.match(provider, /lastTranslatedText\.set\(textNode, translated\)/);
  assert.match(provider, /!saved\.has\(attribute\)/);
  assert.doesNotMatch(card, /discovery-card__body" data-no-translate/);
  assert.match(provider, /"יוצאים מהצימר\. נכנסים לישראל היפה\.": "Leave your stay behind\. Step into Israel’s beautiful outdoors\."/);
  assert.match(provider, /"יוצאים מהצימר\. נכנסים לישראל היפה\.": "Оставьте место проживания позади\. Откройте для себя красоту Израиля\."/);
  assert.match(provider, /"יוצאים מהצימר\. נכנסים לישראל היפה\.": "Quittez votre hébergement\. Partez à la découverte des plus beaux paysages d’Israël\."/);
});

test("CMS-backed names stay localized in controls, favorites and accessible labels", async () => {
  const provider = await readFile(resolve(root, "app/i18n/locale-provider.tsx"), "utf8");
  const favorite = await readFile(resolve(root, "app/components/favorite-button.tsx"), "utf8");
  const discovery = await readFile(resolve(root, "app/components/discovery-card.tsx"), "utf8");
  const favoritesPage = await readFile(resolve(root, "app/favorites/page.tsx"), "utf8");
  assert.match(provider, /translate: \(value: string\) => string/);
  assert.match(provider, /localizedPrefixMatch/);
  assert.match(provider, /if \(translatedRegion === sourceRegion\) return value/);
  assert.match(provider, /if \(translatedDestination === sourceDestination\) return value/);
  assert.match(favorite, /aria-label=\{`\$\{saved \? copy\.removeLabel : copy\.addLabel\}: \$\{translate\(name\)\}`\}/);
  assert.match(favoritesPage, /localizeName\(item\.name, translate\)/);
  assert.match(discovery, /localizedBusinessText\(item\.name/);
  assert.match(discovery, /linkLabel=\{`\$\{details\}: \$\{localizedName\}`\}/);
});
