import { readFileSync } from 'node:fs';
import { committedFiber } from '../perps/react-projection.mjs';
import { SearchSampleUnavailable } from './universal-search-contract.mjs';
import { assertNoSearchApproval } from './universal-search-platform.mjs';

const elements = JSON.parse(readFileSync(new URL('../../../../shared/ui-semantic-map.json', import.meta.url))).elements;
const selector = key => {
  const value = elements[key]?.primary;
  if (!value) throw new Error('Missing browser locator ' + key);
  return value;
};
const fatal = reason => Object.assign(new Error(reason), { fatalRestore: true });
const sameTab = (a, b) => a && b && a.id === b.id && a.url === b.url && a.pinned === b.pinned;

// DesktopCustomTabBar's useWebTabs and useActiveTabId both return useMemo
// objects. Read the full list even when the sortable UI virtualizes rows.
export function projectDesktopBrowser(section, { resolve, resolveSource, homeSelector }) {
  const current = resolve ?? Function('return (' + resolveSource + ')')();
  function fiber(el) {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    return key ? current(el[key]) : null;
  }
  const homeButton = section.querySelector(homeSelector);
  if (!homeButton) return null;
  let home;
  for (let f = fiber(homeButton); f; f = f.return) {
    if (f.memoizedProps?.testID === homeButton.dataset.testid && typeof f.memoizedProps.selected === 'boolean') {
      home = f.memoizedProps.selected;
      break;
    }
  }
  if (home === undefined) return null;
  for (let f = fiber(section); f; f = f.return) {
    let tabs, activeId;
    for (let h = f.memoizedState; h; h = h.next) {
      if (!Array.isArray(h.memoizedState)) continue;
      const memo = h.memoizedState[0];
      if (Array.isArray(memo?.tabs)) tabs = memo.tabs;
      if (memo && Object.hasOwn(memo, 'activeTabId') && (memo.activeTabId === null || typeof memo.activeTabId === 'string')) {
        activeId = memo.activeTabId ?? '';
      }
    }
    if (!tabs || activeId === undefined) continue;
    if (tabs.some(t => !t || typeof t.id !== 'string' || !t.id || typeof t.url !== 'string')) return null;
    if (new Set(tabs.map(t => t.id)).size !== tabs.length || (activeId && !tabs.some(t => t.id === activeId))) return null;
    return { tabs: tabs.map(t => ({ id: t.id, url: t.url, pinned: Boolean(t.isPinned) })), activeId, home };
  }
  return null;
}

// A portal can carry another tab's identically labelled Close action. Compare
// the committed ActionListItem's callback to the selected row's menu item
// strictly by reference. Calling any of these handlers would bypass the UI.
export function ownsCloseMenu(menu, { id, sectionSelector, rowSelector, resolve, resolveSource }) {
  const current = resolve ?? Function('return (' + resolveSource + ')')();
  function fiber(el) {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    return key ? current(el[key]) : null;
  }
  const sections = menu.ownerDocument.querySelectorAll(sectionSelector);
  if (sections.length !== 1) return false;
  const rows = [...sections[0].querySelectorAll(rowSelector)].filter(el => el.dataset.testid === 'tab-list-stack-' + id);
  if (rows.length !== 1) return false;
  let close;
  for (let f = fiber(rows[0]); f && !close; f = f.return) {
    const props = f.memoizedProps;
    if (props?.id === id && props.testID === rows[0].dataset.testid && Array.isArray(props.actionList)) {
      const actions = props.actionList.flatMap(group => group.items).filter(action => action?.testID === menu.dataset.testid);
      if (actions.length === 1) close = actions[0].onPress;
    }
  }
  if (typeof close !== 'function') return false;
  for (let f = fiber(menu); f; f = f.return) {
    if (f.memoizedProps?.testID === menu.dataset.testid && f.memoizedProps.onPress === close) return true;
  }
  return false;
}

async function waitForState(read, accept, message) {
  const until = Date.now() + 6000;
  do {
    try {
      const state = await read();
      if (accept(state)) return state;
    } catch(error) {
      if(!/Uncommitted React node|Detached React|React child absent|Inconsistent React branches/.test(error.message))throw error;
    }
    await new Promise(done => setTimeout(done, 75));
  } while (Date.now() < until);
  throw Error(message);
}

async function inspect(page) {
  const section = page.locator(selector('browser.sidebar.section'));
  if (await section.count() !== 1) return null;
  return section.evaluate(projectDesktopBrowser, { resolveSource: committedFiber.toString(), homeSelector: selector('browser.bar.home') });
}

export async function captureDesktopBrowser(page) {
  return waitForState(() => inspect(page), Boolean, 'Committed browser tab inventory unavailable');
}

// Prepare before opening the search modal. A background browser tab ID may
// be temporarily blank: revisiting the browser restores its saved selection.
export async function prepareDesktopBrowser(page) {
  let state = await inspect(page);
  if (state && (state.home || state.activeId)) return state;
  await assertNoSearchApproval(page);
  const browser = page.locator(selector('global.sidebar.browser')).filter({ visible: true });
  if (await browser.count() !== 1) throw new SearchSampleUnavailable('Desktop browser entry is not available');
  await browser.click();
  try {
    state = await waitForState(() => inspect(page), s => s && (s.home || s.activeId), 'Original browser selection unavailable');
  } catch (error) {
    throw new SearchSampleUnavailable(error.message);
  }
  return state;
}

export function claimDesktopBrowserTab(before, after, url) {
  const expected = new URL(url).href;
  if (!before.tabs.every(t => after.tabs.some(v => sameTab(t, v)))) throw fatal('A pre-existing internal browser tab changed during search');
  const added = after.tabs.filter(t => !before.tabs.some(v => v.id === t.id));
  if (added.length > 1) throw fatal('Concurrent new browser tabs prevent attribution');
  const active = after.tabs.find(t => t.id === after.activeId);
  if (!active || after.home || !active.url || new URL(active.url).href !== expected) throw Error('The selected internal destination is not active');
  if (!added.length) return null;
  if (active.id !== added[0].id || active.pinned) throw fatal('The new browser tab does not belong uniquely to this search');
  return active;
}

export async function restoreBrowserInventory(baseline, owned, ui) {
  try {
    const originals = new Set(baseline.tabs.map(t => t.id));
    const claims = new Map();
    for (const tab of owned.filter(Boolean)) {
      if (originals.has(tab.id) || tab.pinned || (claims.has(tab.id) && !sameTab(claims.get(tab.id), tab))) throw fatal('Unverified tab claim conflicts with original browser state');
      claims.set(tab.id, tab);
    }
    function verify(state) {
      if (!baseline.tabs.every(t => state.tabs.some(v => sameTab(t, v)))) throw fatal('Original browser tabs changed; preserving current tabs');
      if (state.tabs.some(t => !originals.has(t.id) && !sameTab(claims.get(t.id), t))) throw fatal('Unowned, navigated or pinned browser tab detected; preserving current tabs');
    }
    let state = await waitForState(ui.read,s=>baseline.tabs.every(t=>s.tabs.some(v=>v.id===t.id)),'Original browser inventory rehydrates after app reload');
    verify(state);
    for (const claim of [...claims.values()].reverse()) {
      if (!state.tabs.some(t => t.id === claim.id)) continue;
      await ui.close(claim);
      state = await waitForState(ui.read, s => !s.tabs.some(t => t.id === claim.id), 'Search-created browser tab remained open');
      verify(state);
    }
    const focused = s => s.activeId === baseline.activeId && s.home === baseline.home;
    if (!focused(state)) {
      await ui.activate(baseline.home ? '' : baseline.activeId);
      state = await waitForState(ui.read, focused, 'Original browser focus was not restored');
    }
    verify(state);
    if (state.tabs.length !== baseline.tabs.length || !baseline.tabs.every((t, i) => t.id === state.tabs[i].id)) throw fatal('Original browser tab order changed');
  } catch (error) {
    error.fatalRestore = true;
    throw error;
  }
}

export async function restoreDesktopBrowser(page, baseline, owned = []) {
  const section = page.locator(selector('browser.sidebar.section'));
  const rows = selector('browser.desktop.tab-row');
  const read = () => captureDesktopBrowser(page);
  async function rowFor(tab) {
    const wrapper = 'tab-list-stack-' + (tab.pinned ? 'pinned-' : '') + tab.id;
    const row = section.locator(rows).and(page.getByTestId(wrapper));
    if (await row.count() === 1 && await row.isVisible()) return row;
    // Scroll the actual sidebar list so virtualized entries can mount.
    const scroll = await section.evaluateHandle(root => [...root.querySelectorAll('*')].filter(el =>
      el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)
    ).sort((a,b) => b.scrollHeight - a.scrollHeight)[0] ?? null);
    try {
      if (await scroll.evaluate(el => !!el)) {
        await scroll.evaluate(el => { el.scrollTop = 0; });
        for (let n = 0; n < 160; n++) {
          await page.waitForTimeout(75);
          if (await row.count() === 1 && await row.isVisible()) return row;
          const moved = await scroll.evaluate(el => {
            const old = el.scrollTop;
            el.scrollTop += Math.max(1, el.clientHeight / 2);
            return el.scrollTop !== old;
          });
          if (!moved) break;
        }
      }
    } finally { await scroll.dispose(); }
    throw fatal('Original internal browser tab row cannot be uniquely reached');
  }
  async function openSidebar() {
    if (await section.isVisible()) return;
    await assertNoSearchApproval(page);
    const button = page.locator(selector('global.sidebar.browser')).filter({ visible: true });
    await button.click();
    await section.waitFor({ state: 'visible', timeout: 6000 });
  }
  await openSidebar();
  await restoreBrowserInventory(baseline, owned, {
    read,
    close: async tab => {
      await assertNoSearchApproval(page);
      const menu = page.locator(selector('browser.desktop.tab-menu-close')).filter({ visible: true });
      if (await menu.count()) throw fatal('An existing tab menu is open');
      const row = await rowFor(tab);
      await row.click({ button: 'right' });
      let action;
      let clicked = false;
      const ownership = {
        id: tab.id, rowSelector: rows, sectionSelector: selector('browser.sidebar.section'), resolveSource: committedFiber.toString(),
      };
      try {
        await menu.waitFor({ state: 'visible', timeout: 5000 });
        if (!sameTab((await read()).tabs.find(t => t.id === tab.id), tab)) throw fatal('Target browser tab changed before close');
        if (await menu.count() !== 1) throw fatal('Ambiguous browser Close actions');
        action = await menu.elementHandle();
        await assertNoSearchApproval(page);
        if (!action)throw fatal('Close menu host unavailable');
        await waitForState(()=>action.evaluate(ownsCloseMenu, ownership),Boolean,'Close menu does not belong to the search-created tab');
        // Keep the verified host instead of resolving the same global menu
        // selector again if another tab mounts a different menu.
        // TF may paint near 1 fps while occluded. Keep Playwright's real
        // visibility/stability checks with a bounded action budget.
        await action.click({ timeout: 10000 });
        clicked = true;
      } finally {
        try {
          if (!clicked && action && await action.isVisible()) {
            try{if(await action.evaluate(ownsCloseMenu, ownership))await page.keyboard.press('Escape');}catch{}
          }
        } finally {
          await action?.dispose();
        }
      }
    },
    activate: async id => {
      await assertNoSearchApproval(page);
      if (!id) {
        await section.locator(selector('browser.bar.home')).click();
        return;
      }
      const tab = baseline.tabs.find(t => t.id === id);
      if (!tab) throw fatal('Cannot select an unverified original browser tab');
      const row = await rowFor(tab);
      await row.click({ position: { x: 5, y: 8 } });
    },
  });
}

// A site may redirect an exact typed URL. Qualify the final URL with a separate
// credential-free HTTP request; never autocorrect a mistyped domain.
export async function resolvePublicRedirect(input,{request=fetch}={}){
 const url=new URL(input);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new SearchSampleUnavailable('Only public HTTP website targets are in this batch');
 try{const response=await request(url.href,{method:'HEAD',redirect:'follow',signal:AbortSignal.timeout(6000)});const final=new URL(response.url);if(response.ok&&response.redirected&&['http:','https:'].includes(final.protocol)&&!final.username&&!final.password)return final.href;}catch{}
 return url.href;
}

export function isSearchChallengeFor(expected,actual){
 try{const a=new URL(actual),e=new URL(expected);if(!['google.com','www.google.com'].includes(e.hostname)||a.hostname!==e.hostname||a.protocol!=='https:'||!a.pathname.startsWith('/sorry/')||e.pathname!=='/search')return false;const continuation=new URL(a.searchParams.get('continue'));return continuation.origin===e.origin&&continuation.pathname===e.pathname&&continuation.searchParams.get('q')===e.searchParams.get('q');}catch{return false;}
}
