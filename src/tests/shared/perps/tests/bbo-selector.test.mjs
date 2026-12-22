import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {JSDOM} from 'jsdom';
const registry=JSON.parse(readFileSync(new URL('../../../../../shared/locators/perps.json',import.meta.url)));
const elements=registry.elements??registry;
test('real BBO locator is unique with either language and cannot match the adjacent advanced selector',()=>{
 const selector=elements['perps.form.bbo_selector'].primary;
 for(const [price,mode,advanced] of [['价格','对手价 1','分时委托'],['Price','Counterparty 1','TWAP']]){
  const {window}=new JSDOM(`<div data-sentry-component="PerpTradingForm"><div data-testid="select-trigger"><div><span>${advanced}</span><div><svg/></div></div></div><div data-testid="select-trigger"><div><div><span>${price}</span><div><span>${mode}</span><div><svg/></div></div></div></div></div></div>`);
  assert.equal(window.document.querySelectorAll(selector).length,1);
  assert.ok(window.document.querySelector(selector).textContent.includes(mode));
  window.document.querySelector(selector).remove();assert.equal(window.document.querySelectorAll(selector).length,0);
 }
});
