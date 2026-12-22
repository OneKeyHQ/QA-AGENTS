import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
import {selectionIconSelector,selectedIconLabels} from '../selection-icons.mjs';
test('sprite wrappers and legacy SVGs select exactly the correct option, not unselected radio outlines',()=>{
 const {window}=new JSDOM('<div><span>对手价 1</span><div><div><svg><use href="#onekey-CheckLargeOutline"/></svg></div></div></div><div><span>同向价 1</span><svg><use href="#onekey-CheckRadioOutline"/></svg></div>');
 Object.defineProperty(window.HTMLElement.prototype,'innerText',{get(){return this.textContent;}});
 const icons=[...window.document.querySelectorAll(selectionIconSelector)];assert.equal(icons.length,1);assert.deepEqual(selectedIconLabels(icons,['对手价 1','同向价 1']),['对手价 1']);
 const svg=icons[0];svg.querySelector('use').remove();svg.setAttribute('data-sentry-component','SvgCheckRadio');assert.equal(window.document.querySelectorAll(selectionIconSelector).length,1);
 assert.throws(()=>selectedIconLabels([svg],['wrong expected']),/exact expected/);
});
test('specific chart and layout icon identities remain exact through sprite migration',async()=>{
 const {namedIconSelector}=await import('../selection-icons.mjs');const {window}=new JSDOM('<svg><use href="#onekey-Checkmark1SmallOutline"/></svg><svg><use href="#onekey-ChevronLeftSmallSolid"/></svg><svg/>');
 assert.equal(window.document.querySelectorAll(namedIconSelector('SvgCheckmark1Small','Checkmark1SmallOutline')).length,1);
 assert.equal(window.document.querySelectorAll(namedIconSelector('SvgChevronRightSmallSolid','ChevronRightSmallSolid')).length,0);
 assert.throws(()=>namedIconSelector('SvgBad"','anything'),/Exact/);
});
