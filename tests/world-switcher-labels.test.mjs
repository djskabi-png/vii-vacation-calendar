import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {publicWorldNavigation} from '../app/data/world-navigation.ts';
const source=readFileSync('app/data/world-switcher-labels.ts','utf8');
const code=stripTypeScriptTypes(source.replace(/import \{ publicWorldNavigation \} from [^;]+;/,`const publicWorldNavigation=${JSON.stringify(publicWorldNavigation)};`));
const {headerWorldOptions,headerWorldLabel,headerWorldCompactLabel}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('the requested topics and gift card have clear ordered names and canonical destinations',()=>{
 const options=headerWorldOptions('he');
 assert.deepEqual(options.slice(0,7).map(o=>o.label),['נופש','ספא','אירועים','חדרים לפי שעה','אטרקציות','טיולים','ספקים']);
 assert.deepEqual(options.map(o=>o.href),['/','/spas','/events','/hourly','/attractions','/trails','/providers','/corporate','/gift-card']);
 assert.equal(options.at(-1).label,'גיפט קארד');
 assert.equal(new Set(options.map(o=>o.id)).size,options.length);
});
test('every active world has its own non-search name in all four languages',()=>{
 for(const locale of ['he','en','fr','ru'])for(const option of headerWorldOptions(locale).slice(0,7))assert.equal(headerWorldLabel(option.id,locale),option.label);
 assert.equal(headerWorldLabel('corporate','fr'),'Entreprises');
 assert.equal(headerWorldLabel('gift-card','en'),'Gift card');
 assert.equal(headerWorldLabel('activities','he'),'אטרקציות');
 assert.equal(headerWorldLabel('unknown','he'),'נופש');
});
test('native disclosure, close/focus behavior and localized direct navigation remain intact',()=>{
 const component=readFileSync('app/components/world-switcher.tsx','utf8');
 assert.match(component,/<summary ref=\{triggerRef\}><span><strong className="world-label-full">\{headerWorldLabel\(active, language\)\}/);
 assert.match(component,/headerWorldOptions\(language\)\.filter\(\(world\) => enabled\(world\.id\)\)\.map/);
 for(const invariant of ['localizedPath(world.href, language)','closeOnOutsideClick','closeOnEscape','triggerRef.current?.focus()','onClick={navigateFromSwitcher}'])assert.ok(component.includes(invariant),invariant);
 assert.doesNotMatch(component,/onPointerDown=\{navigateFromSwitcherPointer\}/);
 assert.match(component,/aria-current=\{isActive \? "page" : undefined\}/);
});
test('compact labels stay meaningful on small screens while full names remain in the menu',()=>{
 for(const language of ['he','en','fr','ru'])for(const world of headerWorldOptions(language))assert.ok(headerWorldCompactLabel(world.id,language).length>0);
 assert.equal(headerWorldCompactLabel('hourly','he'),'לפי שעה');
 assert.equal(headerWorldCompactLabel('hourly','fr'),'À l’heure');
 assert.equal(headerWorldCompactLabel('gift-card','he'),'גיפט');
 assert.equal(headerWorldOptions('he')[3].label,'חדרים לפי שעה');
});
