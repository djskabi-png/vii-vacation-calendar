import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { languageFromPathname, localizedPath } from '../app/i18n/locale-routing.ts';
import { NAVIGATION_END_EVENT, NAVIGATION_START_EVENT, NAVIGATION_RECOVERY_DELAY_MS, recoverStalledNavigation } from '../app/lib/navigation-recovery.ts';
import { publishedCatalogForNavigation } from '../shared/public-catalog-navigation.ts';
const source=fs.readFileSync(new URL('../app/components/navigation-progress.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('navigation-progress.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const effects=[];
function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(ast)==='useEffect')effects.push(node.arguments[0]);ts.forEachChild(node,visit);}visit(ast);
function fixture(){
 const tasks=new Map(),events=new Map(),values=new Map(),replaced=[];let next=0;
 const location={href:'https://vii.spaplus.co/booking?place=vacation-11',origin:'https://vii.spaplus.co',pathname:'/booking',search:'?place=vacation-11',replace:href=>replaced.push(href)};
 const ctx={pathname:'/booking',searchParams:new URLSearchParams(location.search),timer:{current:null},feedbackTimer:{current:null},pendingHref:{current:null},homeSearchEngaged:{current:false},languageFromPathname,localizedPath,committedRoute:{current:'/booking?place=vacation-11'},active:false,setActive:value=>{ctx.active=value;},setPreview:value=>{ctx.preview=typeof value==="function"?value(ctx.preview):value;},setRetryHref:value=>{ctx.retryHref=value;},URL,NAVIGATION_END_EVENT,NAVIGATION_START_EVENT,NAVIGATION_RECOVERY_DELAY_MS,recoverStalledNavigation,publishedCatalogForNavigation,
 Date:{now:()=>100000},setTimeout:(callback,ms)=>{tasks.set(++next,{callback,ms});return next;},clearTimeout:id=>tasks.delete(id),window:{location,sessionStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)},document:{documentElement:{dataset:{}},addEventListener:(k,v)=>events.set(k,v),removeEventListener:k=>events.delete(k)}};
 const callbacks=effects.map(effect=>new Function('ctx',`with(ctx){return ${ts.transpileModule(`const effect=${effect.getText(ast)};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText.replace(/^const effect\s*=\s*/,'').replace(/;\s*$/,'')};}`)(ctx));
 ctx.document.querySelector=selector => selector === '[data-vii-home-entry-engaged]' && ctx.homeSearchEngaged.current ? {} : null;
 ctx.setShowPageMark=value=>{ctx.showPageMark=value;};
 const listenerIndex=effects.findIndex(effect=>effect.getText(ast).includes('window.addEventListener(NAVIGATION_START_EVENT'));
 const commitIndex=effects.findIndex(effect=>effect.getText(ast).includes('committedRoute.current = committed'));
 assert.ok(listenerIndex>=0&&commitIndex>=0,'the actual recovery/commit effects must exist');
 const catalogReads=[];
 ctx.fetchPublishedSearchCatalog=async catalog=>{catalogReads.push(catalog);};
 const cleanup=callbacks[listenerIndex]();
 return {ctx,tasks,events,values,replaced,catalogReads,commit:callbacks[commitIndex],cleanup,start:(href,retry)=>events.get(NAVIGATION_START_EVENT)({detail:{href,retry}}),fire:(delay=NAVIGATION_RECOVERY_DELAY_MS)=>{const [id,task]=[...tasks.entries()].find(([,candidate])=>candidate.ms===delay);tasks.delete(id);task.callback();}};
}
test('a slow search offers retry without replaying an in-flight request and back clears it',async()=>{
 const f=fixture();
 f.start('/vacations/center?adults=4','manual');
 f.start('/vacations/center?adults=4');
 await Promise.resolve();
 assert.deepEqual(f.catalogReads,['vacations']);
 assert.ok(f.ctx.active);
 assert.equal(f.tasks.size,1);
 assert.equal(f.ctx.retryHref,null);
 assert.equal([...f.tasks.values()][0].ms,NAVIGATION_RECOVERY_DELAY_MS);
 f.fire();
 assert.equal(f.ctx.retryHref,'https://vii.spaplus.co/vacations/center?adults=4');
 assert.deepEqual(f.replaced,[]);
 f.events.get('popstate')();
 assert.equal(f.ctx.retryHref,null);
 assert.equal(f.ctx.active,false);
 f.cleanup();
});

test('home arrival settles progress without mounting another search', () => {
 const f=fixture();
 f.start('/');
 f.ctx.pathname='/';
 f.ctx.searchParams=new URLSearchParams();
 f.commit();
 assert.equal(f.ctx.active,false);
 assert.equal(f.ctx.pendingHref.current,null);
 assert.equal(f.ctx.document.documentElement.dataset.navigationPending,undefined);
 assert.doesNotMatch(source,/PublicNavigationPreview/);
 f.cleanup();
});
test('actual router/back recovery retains exact target and is bounded to one document GET',()=>{
 const f=fixture();f.start('/?from=2026-11-05&guests=6#home-live-deals');assert.equal(f.ctx.active,true);assert.ok([...f.tasks.values()].some(task=>task.ms===8000));f.fire();
 assert.deepEqual(f.replaced,['https://vii.spaplus.co/?from=2026-11-05&guests=6#home-live-deals']);f.start('/trails?area=North');f.fire();assert.equal(f.replaced.length,1);assert.deepEqual([...f.values.keys()],['vii-navigation-recovery-at']);
});
test('an engaged home preview survives automatic recovery while other routes retain it', () => {
 const f = fixture();
 f.ctx.homeSearchEngaged.current = true;
 f.start('/fr');
 f.fire();
 assert.deepEqual(f.replaced, []);
 f.start('/fr/events');
 f.fire();
 assert.deepEqual(f.replaced, ['https://vii.spaplus.co/fr/events']);
 f.cleanup();
});
test('visible commit and superseded navigation cancel recovery rather than sending the user backwards',()=>{
 const f=fixture();f.start('/events');f.start('/trails?area=North');assert.equal(f.tasks.size,1);f.ctx.pathname='/trails';f.ctx.searchParams=new URLSearchParams('area=North');f.commit();assert.equal(f.tasks.size,0);assert.equal(f.ctx.active,false);assert.equal(f.ctx.pendingHref.current,null);
 f.start('/spas');f.start('/trails?area=North');assert.equal(f.tasks.size,0);assert.equal(f.ctx.pendingHref.current,null);assert.equal(f.replaced.length,0);f.cleanup();
});
test('external, API and storage-denied recoveries never navigate or replay an action',()=>{
 const f=fixture();for(const href of ['https://example.com/','/api/admin/catalog-sync']) assert.equal(recoverStalledNavigation(href,{currentHref:f.ctx.window.location.href,now:100000,storage:f.ctx.window.sessionStorage,replace:v=>f.replaced.push(v)}),false);
 assert.equal(recoverStalledNavigation('/search',{currentHref:f.ctx.window.location.href,now:100000,storage:{getItem:()=>{throw Error('denied');},setItem:()=>{}},replace:v=>f.replaced.push(v)}),false);assert.equal(f.replaced.length,0);
});
