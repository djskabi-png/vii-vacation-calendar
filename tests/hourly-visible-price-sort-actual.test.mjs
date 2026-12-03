import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {lowestHourlyOfferPrice,matchingHourlyOffers} from '../app/lib/hourly-search-offers.ts';
const sortSource = fs.readFileSync(new URL('../app/lib/discovery-result-sort.ts', import.meta.url), 'utf8');
const sortCode = ts.transpileModule(sortSource, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const sortModule = {exports:{}};
new Function('require','module','exports',sortCode)(() => ({}),sortModule,sortModule.exports);
const {orderDiscoveryResults} = sortModule.exports;
const source = fs.readFileSync(new URL('../app/components/hourly-results.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('hourly-results.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let initializer;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'sortModel') initializer = node.initializer.arguments[0];
  ts.forEachChild(node, visit);
}
visit(ast);
const code = ts.transpileModule(`const make = ${initializer.getText(ast)};`, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
test('hourly sort uses the displayed one-hour rate, and the displayed two-hour rate with a price filter', () => {
  const rates = {a:[200,220], b:[150,300], unknown:[undefined,100]};
  const items = Object.entries(rates).map(([id,[oneHourPrice,twoHourPrice]])=>({id,name:id,hourlyOffers:[{featureIds:[],oneHourPrice,twoHourPrice}]}));
  const make = maximumPrice=>new Function('ctx',`with(ctx){${code};return make();}`)({nearby:{distance:()=>undefined}, promotionWeight:()=>0, matchingHourlyOffers, lowestHourlyOfferPrice, features:[], maximumPrice});
  assert.deepEqual(orderDiscoveryResults(items,'price-asc','fixture',make(0)).map(x=>x.id), ['b','a','unknown']);
  assert.deepEqual(orderDiscoveryResults(items,'price-desc','fixture',make(0)).map(x=>x.id), ['a','b','unknown']);
  assert.deepEqual(orderDiscoveryResults(items,'price-asc','fixture',make(400)).map(x=>x.id), ['unknown','a','b']);
});
