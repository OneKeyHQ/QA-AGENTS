import { locator } from '../../helpers/perps-ui.mjs';
import { waitForEvidence } from './runtime.mjs';

// Only these controls may be changed. In particular, skipConfirm is read-only.
const options = {
  showTradeMarks: 'perps.chart.trade_marks',
  showChartLines: 'perps.chart.chart_lines',
  showLiquidationLine: 'perps.chart.liquidation_line',
};

async function checked(control, key) {
  const aria = await control.getAttribute('aria-checked');
  const state = aria ?? await control.getAttribute('data-state');
  if (state === 'true' || state === 'checked') return true;
  if (state === 'false' || state === 'unchecked') return false;
  throw Error(`${key} 开关状态不可读: ${state}`);
}

export function assertChartSettings(expected, actual) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  const errors = [];
  for (const key of keys) {
    if (typeof expected[key] !== 'boolean' || actual[key] !== expected[key]) {
      errors.push(`${key} 预期 ${expected[key]}，实际 ${actual[key]}`);
    }
  }
  if (errors.length) throw Error(errors.join('，'));
  return JSON.stringify(actual);
}

export function chartSettingsScenarios(initial) {
  const marks = { ...initial, showTradeMarks: !initial.showTradeMarks };
  if (!Object.hasOwn(initial, 'showLiquidationLine')) {
    return [marks, { ...initial, showChartLines: false }, { ...initial, showChartLines: true }];
  }
  return [marks, ...[[true, true], [false, true], [true, false], [false, false]]
    .map(([showChartLines, showLiquidationLine]) => ({ ...initial, showChartLines, showLiquidationLine }))];
}

// Read each control before changing it. A side effect on a neighbouring
// control must fail the step even if a later click would mask the change.
async function displayState(controls, target, restoring) {
  const state = {};
  for (const [key, control] of Object.entries(controls)) {
    state[key] = await checked(control, key);
  }
  if (!target) return state;
  for (const [key, control] of Object.entries(controls)) {
    if (typeof target[key] !== 'boolean') throw Error(`缺少目标开关 ${key}`);
    if (state[key] === target[key]) continue;
    await control.click();
    state[key] = target[key];
    await waitForEvidence(() => checked(control, key), value => value === target[key], key);
    const current = await displayState(controls);
    if (!restoring) assertChartSettings(state, current);
    Object.assign(state, current);
  }
  return state;
}

export function chartTradeSettings(page, closePopover) {
  const menu = locator(page, 'perps.menu.root');
  const trigger = locator(page, 'perps.chart.trade_settings');
  const anyOption = Object.values(options).map(id => locator(page, id)).reduce((a, b) => a.or(b));
  const panel = locator(page, 'perps.overlay.popover').filter({ has: anyOption });

  async function access(target, restoring = false) {
    const wide = await locator(page, 'perps.layout.root').count() > 0;
    if (wide) await trigger.waitFor({ state: 'visible' });
    if (await trigger.count() !== Number(wide)) throw Error('图表交易显示入口与当前布局不匹配');
    if (target && wide !== Object.hasOwn(target, 'showLiquidationLine')) {
      throw Error('图表交易显示布局已变化');
    }
    const mobileButton = locator(page, 'perps.settings.mobile_button');
    const settings = !wide && await mobileButton.count() ? mobileButton : locator(page, 'perps.settings.button');
    let skipConfirm;
    await settings.click();
    try {
      const skip = locator(menu, 'perps.chart.skip_confirm');
      const preferences = locator(menu, 'perps.menu.preferences');
      await skip.or(preferences).first().waitFor({ state: 'visible' });
      if (!await skip.count()) await preferences.click();
      await skip.waitFor({ state: 'visible' });
      skipConfirm = await checked(skip, 'skipConfirm');
      const switches = locator(menu, 'perps.chart.switches');
      const count = await switches.count();
      if (count !== (wide ? 0 : 2)) {
        throw Error(`图表入口与偏好设置不匹配，${wide ? '桌面布局' : '窄屏'}，偏好显示开关 ${count}`);
      }
      if (!wide) {
        const controls = { showTradeMarks: switches.nth(0), showChartLines: switches.nth(1) };
        return { skipConfirm, ...await displayState(controls, target, restoring) };
      }
    } finally {
      await closePopover(page, menu);
    }

    await trigger.click();
    try {
      await panel.waitFor({ state: 'visible' });
      const controls = {};
      for (const [key, id] of Object.entries(options)) {
        // The testID is on the clickable wrapper, aria-checked on its child.
        const option = locator(panel, id);
        await option.waitFor({ state: 'visible' });
        controls[key] = option.getByRole('checkbox');
      }
      return { skipConfirm, ...await displayState(controls, target, restoring) };
    } finally {
      await closePopover(page, panel);
    }
  }

  const verify = async expected => assertChartSettings(expected, await access());
  return {
    read: () => access(),
    verify,
    async apply(expected, restoring = false) {
      await access(expected, restoring);
      return verify(expected);
    },
  };
}
