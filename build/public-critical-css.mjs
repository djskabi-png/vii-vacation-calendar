import fs from 'node:fs';
import { createRequire } from 'node:module';

const postcss = createRequire(import.meta.resolve('vite'))('postcss');
const captures = JSON.parse(fs.readFileSync(new URL('../app/styles/public-critical-selectors.json', import.meta.url), 'utf8'));
// CSSOM serializes whitespace and attribute quotes differently from minified CSS.
// Compare complete selector lists, then retain the original source and ordering.
export function selectorKey(value) {
  return value.replace(/\s+/g, ' ').replace(/\s*([,>+~])\s*/g, '$1').replace(/\[([^\]=]+)=["']([^"']+)["']\]/g, '[$1=$2]').trim();
}
const selected = new Set(captures.selectors.map(selectorKey));

const nationalHeroSelector = /\.(?:events-hero|spa-discovery-hero|discovery-world-hero)(?![a-z])/;
export function nationalHeroRules(source) {
  if (!nationalHeroSelector.test(source)) return "";
  const root = postcss.parse(source);
  root.walkRules(rule => {
    if (!nationalHeroSelector.test(rule.selector)) rule.remove();
  });
  root.walkAtRules(rule => {
    if (!rule.nodes?.length) rule.remove();
  });
  return root.toString();
}

export function criticalCssProjection(source) {
  const root = postcss.parse(source);
  root.walkRules(rule => {
    // Every keyframe is retained, including ones referenced by a hidden picker.
    let parent = rule.parent;
    while (parent && parent.type !== 'root') {
      if (parent.type === 'atrule' && /keyframes$/i.test(parent.name)) return;
      parent = parent.parent;
    }
    // Place detail pages load the full sheet before painting. Review controls
    // do not belong to the landing-page critical styles, including their hidden states.
    if (rule.selector.split(',').every(selector => /\.review-experience(?:__|\b)/.test(selector))) {
      rule.remove();
      return;
    }
    const sharedInteraction = /\.(?:site-header|mobile-menu|search-|location-|modern-select|sr-only|cookie-|locale-|language-|world-dock|world-mark|header-|icon-button|menu-button|brand|saved-viewed|accessibility-|calendar-|demo-month|compact-|flexible-|guest-|party-|counter-|dialog-backdrop|event-calendar|vacation-party|spa-calendar|spa-package-deals|spa-deal-card|regional-search-loading|global-route-loading|vii-results-loading|vii-loading-mark|home-body-loading)/.test(rule.selector);
    // A hidden element cannot be selected by a visible-viewport capture. Its
    // hiding rule is nevertheless critical: omitting it reveals closed drawers
    // and shifts every following section before the complete stylesheet loads.
    const layoutSuppression = rule.nodes.some(node => node.type === 'decl' && (
      (node.prop === 'display' && /\bnone\b/.test(node.value)) ||
      (node.prop === 'visibility' && /hidden|collapse/.test(node.value)) ||
      (node.prop === 'content-visibility')
    ));
    const homeTransition = /\[data-vii-home-(?:entry|body)/.test(rule.selector);
    if (!selected.has(selectorKey(rule.selector)) && !sharedInteraction && !homeTransition && !layoutSuppression) rule.remove();
  });
  root.walkAtRules(rule => {
    if (rule.nodes && rule.nodes.length === 0) rule.remove();
  });
  // Generated CSS is embedded inside a style resource, never executable markup.
  return root.toString().replace(/<\/style/gi, '<\\/style');
}
