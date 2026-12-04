import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { committedFiber } from '../../perps/react-projection.mjs';
import {
  projectDesktopBrowser, claimDesktopBrowserTab, restoreBrowserInventory, ownsCloseMenu,
} from '../universal-search-browser.mjs';

const tab = (id, url, pinned = false) => ({ id, url, pinned });
const initial = { tabs: [tab('old', 'https://old.example/', true)], activeId: 'old', home: false };
const created = tab('new', 'https://help.onekey.so/article');
const after = { tabs: [...initial.tabs, created], activeId: 'new', home: false };

test('search claims only the uniquely opened, focused exact URL', () => {
  assert.deepEqual(claimDesktopBrowserTab(initial, after, created.url), created);
  assert.equal(claimDesktopBrowserTab(initial, initial, initial.tabs[0].url), null);
  for (const state of [
    { ...after, activeId: 'old' },
    { ...after, tabs: [initial.tabs[0], { ...created, url: created.url + '-other' }] },
    { ...after, tabs: [...after.tabs, tab('other', 'https://different.example')] },
    { ...after, tabs: [initial.tabs[0], { ...created, pinned: true }] },
  ]) assert.throws(() => claimDesktopBrowserTab(initial, state, created.url));
});

function controls(state) {
  let current = structuredClone(state);
  const closed = [];
  return {
    closed,
    async read() { return current; },
    async close(t) {
      closed.push(t.id);
      current = { ...current, tabs: current.tabs.filter(v => v.id !== t.id), activeId: '', home: true };
    },
    async activate(id) { current = { ...current, activeId: id, home: !id }; },
  };
}

test('restoration preserves earlier tabs, restores exact focus, and is retry-safe', async () => {
  const ui = controls(after);
  await restoreBrowserInventory(initial, [created], ui);
  await restoreBrowserInventory(initial, [created], ui);
  assert.deepEqual(ui.closed, ['new']);
  assert.deepEqual(await ui.read(), initial);
});

test('foreign tabs and changed tab identity are preserved; interference remains visible', async () => {
  const concurrent = controls({ ...after, tabs: [...after.tabs, tab('other', 'https://other.example')] });
  await assert.rejects(restoreBrowserInventory(initial, [created], concurrent), error => error.fatalRestore);
  assert.ok((await concurrent.read()).tabs.some(t => t.id === 'other'));
  assert.ok(!concurrent.closed.includes('other'));
  for (const edited of [{ ...created, pinned: true }, { ...created, url: 'https://user.example/' }]) {
    const ui = controls({ ...after, tabs: [initial.tabs[0], edited] });
    await assert.rejects(restoreBrowserInventory(initial, [created], ui), error => error.fatalRestore);
    assert.deepEqual(ui.closed, []);
  }
});

test('committed sidebar state includes off-screen and pinned tabs, and close requires the exact menu owner', () => {
  const doc = new JSDOM('<div id="section"><div id="home" data-testid="browser-bar-home"></div><div id="row" data-testid="tab-list-stack-new"></div><button id="menu" data-testid="action-list-item-close"></button></div>').window.document;
  const section = doc.querySelector('#section'), row = doc.querySelector('#row'), menu = doc.querySelector('#menu');
  const host = { tag: 3 };
  host.stateNode = { current: host };
  function bind(el, props, parent = host) {
    const f = { return: parent, memoizedProps: props };
    if (el) el.__reactFiber$test = f;
    return f;
  }
  const tabs = after.tabs.map(t => ({ ...t, isPinned: t.pinned }));
  const sidebar = bind(section, {});
  sidebar.memoizedState = { memoizedState: [{ tabs }, []], next: { memoizedState: [{ activeTabId: 'new' }, []] } };
  bind(doc.querySelector('#home'), { testID: 'browser-bar-home', selected: false }, sidebar);
  const onPress = () => { throw Error('The projection must never call UI handlers'); };
  bind(row, { id: 'new', testID: row.dataset.testid, selected: true, actionList: [{ items: [{ testID: menu.dataset.testid, onPress }] }] }, sidebar);
  const menuFiber = bind(menu, { testID: menu.dataset.testid, onPress });
  assert.deepEqual(projectDesktopBrowser(section, { resolve: committedFiber, homeSelector: '#home' }), after);
  const options = { resolve: committedFiber, id: 'new', rowSelector: '#row', sectionSelector: '#section' };
  assert.equal(ownsCloseMenu(menu, options), true);
  menuFiber.memoizedProps.onPress = () => {};
  assert.equal(ownsCloseMenu(menu, options), false);
  sidebar.memoizedState.memoizedState[0].tabs = [];
  sidebar.memoizedState.next.memoizedState[0].activeTabId = null;
  doc.querySelector('#home').__reactFiber$test.memoizedProps.selected = true;
  assert.deepEqual(projectDesktopBrowser(section, { resolve: committedFiber, homeSelector: '#home' }), {
    tabs: [], activeId: '', home: true,
  });
});

test('网站跳转仅接受独立HTTP确认的重定向，不能把googl改成google',async()=>{
 const {resolvePublicRedirect}=await import('../universal-search-browser.mjs');
 const verified=await resolvePublicRedirect('https://baidu.com/',{request:async url=>{assert.equal(url,'https://baidu.com/');return {ok:true,redirected:true,url:'https://www.baidu.com/'}}});
 assert.equal(verified,'https://www.baidu.com/');
 assert.equal(await resolvePublicRedirect('https://googl.com/',{request:async()=>{throw Error('offline')}}),'https://googl.com/');
});

test('Google验证页只能归属于相同原查询，不能误认别的站点或查询',async()=>{
 const {isSearchChallengeFor}=await import('../universal-search-browser.mjs');const expected='https://www.google.com/search?q=googl.com';
 const actual='https://www.google.com/sorry/index?continue='+encodeURIComponent(expected+'&sei=server-token');
 assert.equal(isSearchChallengeFor(expected,actual),true);assert.equal(isSearchChallengeFor('https://www.google.com/search?q=other',actual),false);
 assert.equal(isSearchChallengeFor('https://googl.com/',actual),false);assert.equal(isSearchChallengeFor(expected,actual.replace('www.google.com/sorry','evil.example/sorry')),false);
});

test('重载后先等待原标签清单恢复，不能把短暂空清单误判为用户删页',async()=>{
 let reads=0;const state=controls(after);
 const ui={...state,read:async()=>++reads<2?{tabs:[],activeId:'',home:true}:state.read()};
 await restoreBrowserInventory(initial,[created],ui);assert.ok(reads>=2);assert.deepEqual(state.closed,['new']);
});
