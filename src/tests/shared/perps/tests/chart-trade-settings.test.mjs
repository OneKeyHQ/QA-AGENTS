import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { chartSettingsScenarios, chartTradeSettings } from '../chart-trade-settings.mjs';

// Lazy queries mirror Playwright locators across panel unmounts. Fixtures use
// app testIDs directly so a stale locator map also breaks the test.
function query(read) {
  const one = () => {
    assert.equal(read().length, 1, 'expected one visible control');
    return read()[0];
  };
  return {
    read,
    locator: css => query(() => read().flatMap(node => [...node.querySelectorAll(css)])),
    getByRole: role => query(() => read().flatMap(node => [...node.querySelectorAll('[role="' + role + '"]')])),
    filter: ({ has }) => query(() => read().filter(node =>
      !node.hidden && (!has || has.read().some(child => node.contains(child))))),
    or: other => query(() => [...read(), ...other.read()]),
    nth: index => query(() => read().slice(index, index + 1)),
    first: () => query(() => read().slice(0, 1)),
    count: () => read().length,
    waitFor: () => one(),
    click: () => one().click(),
    getAttribute: key => one().getAttribute(key),
  };
}

function fixture(t, { wide = true, fault } = {}) {
  const dom = new JSDOM('<body></body>');
  t.after(() => dom.window.close());
  const { document } = dom.window;
  const clicks = [];
  const state = { skipConfirm: true, showTradeMarks: true, showChartLines: false };
  if (wide) state.showLiquidationLine = true;
  const add = (parent, id, click) => {
    const node = document.createElement('div');
    node.dataset.testid = id;
    node.onclick = click;
    parent.append(node);
    return node;
  };
  function control(parent, key, id) {
    const checkbox = id.startsWith('perp-chart-');
    const root = add(parent, id, () => {
      clicks.push(key);
      state[key] = !state[key];
      render();
      if (fault === 'linked' && key === 'showChartLines') {
        state.showLiquidationLine = false;
        parent.querySelector('[data-testid$="showLiquidationLine"] [role="checkbox"]').setAttribute('aria-checked', 'false');
      }
    });
    const node = checkbox ? root.appendChild(document.createElement('span')) : root;
    node.setAttribute('role', checkbox ? 'checkbox' : 'switch');
    function render() {
      if (checkbox) node.setAttribute('aria-checked', fault === 'mixed' ? 'mixed' : String(state[key]));
      else node.setAttribute('data-state', state[key] ? 'checked' : 'unchecked');
    }
    render();
  }
  const body = document.body;
  if (wide) add(body, 'perp-desktop-split-root');
  add(body, 'perp-switch', () => clicks.push('unrelated'));
  add(body, wide ? 'perp-header-settings-button' : 'perp-mobile-settings-button', () => {
    const menu = add(body, 'perp-mobile-menu');
    const preferences = () => {
      menu.replaceChildren();
      control(menu, 'skipConfirm', 'perp-intl-switch');
      if (!wide || fault === 'duplicate-menu') {
        control(menu, 'showTradeMarks', 'perp-switch');
        if (fault !== 'incomplete') control(menu, 'showChartLines', 'perp-switch');
      }
    };
    if (wide) preferences();
    else add(menu, 'perp-mobile-menu-shortcut-settings', preferences);
  });
  if (wide && fault !== 'no-trigger') add(body, 'perp-chart-trade-settings-trigger', () => {
    const panel = add(body, 'TMPopover-ScrollView');
    // Deliberately change the order and include a non-display option.
    add(panel, 'perp-chart-trade-settings-enableChartQuickOrder', () => clicks.push('quick-order'));
    for (const key of ['showChartLines', 'showLiquidationLine', 'showTradeMarks']) {
      if (fault === 'missing' && key === 'showLiquidationLine') continue;
      control(panel, key, 'perp-chart-trade-settings-' + key);
    }
  });
  const settings = chartTradeSettings(query(() => [body]), (_page, panel) => {
    for (const node of panel.read()) node.remove();
  });
  return { settings, state, clicks, body };
}

for (const wide of [true, false]) {
  test(wide ? '桌面布局按键名验证四种线组合并恢复' : '窄屏快捷入口只读写本菜单两项显示开关', async t => {
    const { settings, state, clicks } = fixture(t, { wide });
    const initial = await settings.read();
    assert.deepEqual(initial, state);
    const cases = chartSettingsScenarios(initial);
    assert.deepEqual(cases.slice(1).map(c => [c.showChartLines, c.showLiquidationLine]),
      wide ? [[true, true], [false, true], [true, false], [false, false]] : [[false, undefined], [true, undefined]]);
    for (const expected of cases) {
      await settings.apply(expected);
      assert.deepEqual(state, expected);
    }
    await settings.apply(initial, true);
    assert.deepEqual(state, initial);
    assert.deepEqual(new Set(clicks), new Set(Object.keys(initial).filter(key => key !== 'skipConfirm')));
  });
}

test('布局入口、选项数或状态异常时不得改动任何开关', async t => {
  for (const fault of ['mixed', 'missing', 'duplicate-menu', 'incomplete', 'no-trigger']) {
    const { settings, clicks, body } = fixture(t, { wide: fault !== 'incomplete', fault });
    await assert.rejects(settings.read(), /不可读|不匹配|expected one visible control/);
    assert.deepEqual(clicks, []);
    assert.equal(body.querySelector('[data-testid="perp-mobile-menu"],[data-testid="TMPopover-ScrollView"]'), null);
  }
});

test('仓位和订单误改强平线时先报错，恢复时逐项回读', async t => {
  const { settings, state } = fixture(t, { fault: 'linked' });
  const initial = await settings.read();
  await assert.rejects(settings.apply({ ...initial, showChartLines: true }), /showLiquidationLine/);
  await settings.apply(initial, true);
  assert.deepEqual(state, initial);
});

test('切币或刷新后强平线漂移和跳过确认漂移都报错，绝不点击跳过确认', async t => {
  const { settings, state, clicks } = fixture(t);
  const initial = await settings.read();
  state.showLiquidationLine = false;
  await assert.rejects(settings.verify(initial), /showLiquidationLine/);
  state.skipConfirm = false;
  await assert.rejects(settings.apply(initial, true), /skipConfirm/);
  assert.deepEqual(clicks, ['showLiquidationLine']);
});

test('三端保留 CHART-005 及 CHART-008 入口', async () => {
  for (const [platform, prefix] of [['desktop', 'PERPS'], ['web', 'WEB-PERPS'], ['extension', 'EXT-PERPS']]) {
    const suite = await import('../../../' + platform + '/perps/chart.test.mjs');
    for (const suffix of ['005', '008']) {
      const id = prefix + '-CHART-' + suffix;
      assert.equal(suite.testCases.filter(tc => tc.id === id && typeof tc.fn === 'function').length, 1);
      assert.ok(suite.ALL_TEST_IDS.includes(id));
    }
  }
});
