import test from 'node:test';
import assert from 'node:assert/strict';
import {coherentSelectorState as ready} from '../selector-preferences.mjs';
const headers=Array.from({length:5},(_,i)=>({label:String(i),icon:'SvgChevronGrabberVer'}));
test('empty favorites recommendation has no table header and is a valid restoration source',()=>assert.equal(ready({primary:'自选',secondary:null,headers:[],emptyFavorites:true}),true));
test('missing header without a proven recommendation is still unresolved',()=>assert.equal(ready({primary:'自选',secondary:null,headers:[],emptyFavorites:false}),false));
test('perp transition without its own category is rejected; complete render accepted',()=>{assert.equal(ready({primary:'永续合约',secondary:null,headers}),false);assert.equal(ready({primary:'永续合约',secondary:'全部',headers}),true);});
test('spot header render and populated favorites accepted; unknown and mixed empty render rejected',()=>{assert.equal(ready({primary:'现货',secondary:null,headers}),true);assert.equal(ready({primary:'自选',secondary:null,headers}),true);assert.equal(ready({primary:'自选',secondary:null,headers,emptyFavorites:true}),false);assert.equal(ready({primary:null,secondary:null,headers}),false);});


test('category discovery tolerates SVG children while retaining the exact category row',async()=>{
  const {JSDOM}=await import('jsdom');
  const {readSelectorPreferenceDom,selectorSortIcon}=await import('../selector-preferences.mjs');
  const {window}=new JSDOM(`<div data-testid="TMPopover-ScrollView"><div id="tabs"><div><span class="_col-text">永续合约</span></div></div><div><svg></svg></div><div><div class="_bg-bgActive">全部</div><div>热门</div><div>新上架</div></div>${Array.from({length:5},(_,i)=>`<div data-sentry-component="BaseSortableHeaderCell">列${i}<svg><use href="#onekey-ChevronGrabberVerOutline"/></svg></div>`).join('')}</div>`);
  Object.defineProperty(window.HTMLElement.prototype,'innerText',{get(){return this.textContent;}});
  const state=readSelectorPreferenceDom(window.document.querySelector('#tabs'),{coherentSource:ready.toString(),iconSource:selectorSortIcon.toString()});
  assert.equal(state.ready,true);
  assert.equal(state.secondary,'全部');
});

test('sort icons read both sprite directions and legacy metadata; unknown cannot become a valid baseline',async()=>{
 const {JSDOM}=await import('jsdom');const {selectorSortIcon}=await import('../selector-preferences.mjs');
 const dom=new JSDOM('<svg><use href="#onekey-ChevronBottomOutline"/></svg>');
 const svg=dom.window.document.querySelector('svg');assert.equal(selectorSortIcon(svg),'SvgChevronBottom');
 svg.querySelector('use').setAttribute('href','#onekey-ChevronTopOutline');assert.equal(selectorSortIcon(svg),'SvgChevronTop');
 svg.querySelector('use').remove();svg.setAttribute('data-sentry-component','SvgChevronGrabberVer');assert.equal(selectorSortIcon(svg),'SvgChevronGrabberVer');
 svg.removeAttribute('data-sentry-component');assert.equal(selectorSortIcon(svg),null);
 assert.equal(ready({primary:'现货',secondary:null,headers:[...headers,{label:'unknown',icon:null}]}),false);
});
