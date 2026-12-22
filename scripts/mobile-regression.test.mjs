// Offline runner/POM contracts, not device coverage. No app session or wallet data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStepTracker, restoreStep, safeStep, strictStep, withStepListener } from '../src/tests/mobile/helpers/components.mjs';
import { nativeView } from '../src/tests/mobile/helpers/native-view.mjs';
import { searchFrame } from '../src/tests/mobile/modules/search/pages/universal.mjs';
import { fixtureQueries } from '../src/tests/mobile/modules/search/data/universal.mjs';
import { checkOrder, hasQuote, matchesResult } from '../src/tests/mobile/modules/search/test/universal.test.mjs';
import { readPreferences } from '../src/tests/mobile/modules/settings/pages/preferences.mjs';
import { matchesFilter, originalOption, rollback } from '../src/tests/mobile/modules/settings/test/preferences.test.mjs';
import { waitFor, MissingTestIdError } from '../src/tests/mobile/helpers/index.mjs';
import { testCases as settings } from '../src/tests/mobile/modules/settings/test/information.test.mjs';
import { testCases as smoke } from '../src/tests/mobile/modules/wallet/test/home-smoke.test.mjs';
import { testCases as iosSmoke } from '../src/tests/mobile/modules/ios/wallet/test/home-smoke.test.mjs';
import { AddressBookPage } from '../src/tests/mobile/modules/address-book/pages/address-book.mjs';
import { OnboardingPage } from '../src/tests/mobile/modules/onboarding/pages/onboarding.mjs';
import { WalletResultPage } from '../src/tests/mobile/modules/onboarding/pages/wallet-result.mjs';
import { loadPublicKeyData } from '../src/tests/mobile/modules/onboarding/data/publickey.mjs';
import { officialLinks } from '../src/tests/mobile/modules/android/settings/data/official-links.mjs';
import { instagramLoginTarget, matchesChannel } from '../src/tests/mobile/modules/android/settings/test/official-links.test.mjs';
import { loadSaveRows } from '../src/tests/mobile/modules/android/address-book/data/save.mjs';
import { testCases as saveCases, verifyContact } from '../src/tests/mobile/modules/android/address-book/test/save.test.mjs';
import { WalletHomePage } from '../src/tests/mobile/modules/wallet/pages/wallet-home.mjs';
import { SaveContactPage } from '../src/tests/mobile/modules/android/address-book/pages/save.mjs';
import { SetPasswordPage } from '../src/tests/mobile/modules/onboarding/pages/set-password.mjs';
import { WatchAccountPage } from '../src/tests/mobile/modules/onboarding/pages/watch-account.mjs';
import { loadCreateWalletData } from '../src/tests/mobile/modules/onboarding/data/create-wallet.mjs';
import { buildWatchAddressCases, loadWatchAddressData } from '../src/tests/mobile/modules/onboarding/data/watch-address.mjs';
import { OfficialLinksPage } from '../src/tests/mobile/modules/android/settings/pages/official-links.mjs';
import { grantOnboarding, requestedOnboarding } from '../src/tests/mobile/helpers/onboarding-grant.mjs';
import { requireDisposable } from '../src/tests/mobile/modules/onboarding/data/fixtures.mjs';

function granted(udid = 'emulator-5576') {
  const driver = { sessionId: `session-${udid}` };
  grantOnboarding(driver, { platform: 'android', udid });
  return driver;
}

test('通用搜索：区分同名分类和标题，不能借用另一行的价格或隐藏文本', () => {
  const ids = { input: 'query', token: 'token-', article: 'article-', option: 'option' };
  const nodes = nativeView(`<root>
    <input resource-id="app:id/query" text="eth" bounds="[10,10][390,60]"/>
    <tab text="All" bounds="[30,70][90,110]"/>
    <tab text="Tokens" bounds="[120,70][200,110]"/>
    <label text="Tokens" bounds="[0,130][400,180]"/>
    <row resource-id="token-ETH" bounds="[0,200][400,300]">
      <name text="Ethereum"/><ticker text="ETH"/><price text="$123.45" displayed="false"/><change text="+2.1%"/>
    </row>
    <row resource-id="token-OTHER" bounds="[0,310][400,400]"><price text="$88.70"/></row>
  </root>`);
  const v = searchFrame(nodes, ids);
  assert.deepEqual(v.visible, ['all', 'tokens']);
  assert.deepEqual(v.sections, ['tokens']);
  const query = { tab: 'tokens', name: /^Ethereum$/, symbol: 'ETH' };
  assert.equal(hasQuote(v, query), false);
  v.body.find(n => n.id === 'token-ETH').fields.push('$1,020.00');
  assert.equal(hasQuote(v, query), true);
  assert.equal(hasQuote(v, { ...query, tab: 'perps' }), false);
  assert.throws(() => checkOrder(['all', 'perps', 'tokens']));
  assert.throws(() => checkOrder(['tokens', 'tokens']));
});

test('通用搜索：域名拼写不能纠正，文章必须有标题与摘要', () => {
  const p = { tab: 'dapps', url: 'https://googl.com/' };
  const v = { options: [{ text: 'Visit external site https://google.com/' }] };
  assert.equal(matchesResult(v, p), false);
  v.options[0].text = 'Visit external site https://googl.com/';
  assert.equal(matchesResult(v, p), true);
  const article = { tab: 'help', keyword: /backup/i };
  assert.equal(matchesResult({ articles: [{ fields: ['Backup'] }] }, article), false);
  assert.equal(matchesResult({ articles: [{ fields: ['Backup', 'How to back up'] }] }, article), true);
});

test('可选夹具：没有账户数据不假设持仓；匹配我的资产必须是同一行 USDT 而非 USDC 或零余额', () => {
  assert.deepEqual(fixtureQueries({}), { assets: [], evm: [] });
  const { assets, evm } = fixtureQueries({ MOBILE_SEARCH_EVM_SYMBOL: 'ETH', MOBILE_SEARCH_USDT: '1' });
  assert.equal(evm[0].chain, 'ETH');
  assert.equal(assets.length, 4);
  const view = { body: [{ label: 'Tether USD', fields: ['Tether USD', '0 USDT'] }] };
  assert.equal(matchesResult(view, assets[0]), false);
  view.body[0].fields[1] = '12 USDC';
  assert.equal(matchesResult(view, assets[0]), false);
  view.body[0].fields[1] = '12 USDT';
  assert.equal(matchesResult(view, assets[0]), true);
});

test('偏好：弹层存在时不读取旧值，不支持的原值不切换', () => {
  const ids = { language: 'lang', currency: 'money', theme: 'mode', close: 'close', search: 'input' };
  const rows = [
    { id: 'lang', fields: ['语言', '简体中文（新加坡）'] },
    { id: 'money', fields: ['默认货币', 'USD'] },
    { id: 'mode', fields: ['主题', '自动'] },
  ];
  assert.equal(readPreferences([...rows, { id: 'close' }], ids), null);
  assert.equal(originalOption('language', readPreferences(rows, ids).language), 'zh');
  assert.ok(!originalOption('language', '繁體中文（香港）'));
  assert.ok(!originalOption('currency', 'BTC'));
  assert.ok(matchesFilter('dd', ['No Results Found']));
  assert.ok(!matchesFilter('dd', ['No Results Found', 'USD - $']));
  assert.ok(!matchesFilter('Usd', ['Fiat', 'USD - $', 'US Dollar', 'EUR - €']));
});

test('面板停止拦截业务步骤但仍可恢复原值、报告恢复失败；CLI 无监听器也能恢复', async () => {
  const before = { language: 'English', currency: 'USD', theme: 'Auto' };
  const now = { ...before, theme: 'Dark' };
  const events = [];
  const page = {
    dismissPicker: async () => {}, picker: async () => {},
    values: async () => now, select: async (_, option) => { if (option === 'system') now.theme = 'Auto'; },
  };
  const t = createStepTracker('test');
  await withStepListener(s => events.push(s), async () => {
    await assert.rejects(strictStep({}, t, '未执行', () => assert.fail()), /abort/i);
    await restoreStep({}, t, '恢复', () => rollback(page, 'theme', 'system', before));
  }, AbortSignal.abort());
  assert.equal(events.length, 1);
  assert.deepEqual(now, before);
  await restoreStep({}, t, 'CLI 恢复', () => rollback(page, 'theme', 'system', before));
  now.currency = 'EUR';
  await assert.rejects(rollback(page, 'theme', 'system', before), /与运行前不一致/);
});

test('两条观察地址按链独立取值，兼容原有单地址配置', t => {
  const env = { MOBILE_ONBOARD_DISPOSABLE: '1', MOBILE_ONBOARD_WATCH_ADDRESS: `1${'a'.repeat(28)}` };
  t.mock.property(process, 'env', env);
  const driver = granted();
  assert.equal(buildWatchAddressCases().length, 1);
  assert.equal(loadWatchAddressData(driver).address, env.MOBILE_ONBOARD_WATCH_ADDRESS);
  env.MOBILE_ONBOARD_WATCH_ADDRESS_ETH = `0x${'0'.repeat(40)}`;
  env.MOBILE_ONBOARD_WATCH_ADDRESS_BTC = `3${'a'.repeat(28)}`;
  const data = buildWatchAddressCases().map(c => loadWatchAddressData(driver, c.chain));
  assert.deepEqual(data.map(d => d.address), [env.MOBILE_ONBOARD_WATCH_ADDRESS_BTC, env.MOBILE_ONBOARD_WATCH_ADDRESS_ETH]);
});

test('六位数字走两次 PIN 自动提交，拒绝六位字母及透传输入异常', async t => {
  const env = { MOBILE_ONBOARD_DISPOSABLE: '1', MOBILE_ONBOARD_TEST_PASSWORD: 'a'.repeat(6) };
  t.mock.property(process, 'env', env);
  const driver = granted();
  assert.throws(() => loadCreateWalletData(driver), /TEST_PASSWORD/);
  env.MOBILE_ONBOARD_TEST_PASSWORD = '0'.repeat(6);
  const { password } = loadCreateWalletData(driver);
  const page = new SetPasswordPage(phone('Android'));
  page.find = async id => id === 'password-btn' ? {} : null;
  const ids = [];
  page.setValue = async id => ids.push(id);
  await page.setPassword(password);
  assert.deepEqual(ids, ['security.setup-pin', 'security.confirm-pin']);
  page.setValue = async () => { throw Error(password); };
  await assert.rejects(page.setPassword(password), err => !err.message.includes(password));
});

test('Legacy 必须在选中后从表单回读，不能只看选项列表', async () => {
  const page = new WatchAccountPage(phone('Android'));
  let label = 'Taproot';
  const trigger = { getText: async () => label, getAttribute: async () => '', $$: async () => [] };
  page.waitFor = page.find = async () => trigger;
  page.fillAndCheck = page.tap = async () => {};
  const input = { xpub: 'test', deriveLabel: 'Legacy' };
  page.tapText = async () => {};
  await assert.rejects(page.enterWatchValue(input), /未在公钥表单核实/);
  page.tapText = async value => { label = value; };
  await page.enterWatchValue(input);
  assert.equal(label, input.deriveLabel);
});

test('观察地址从 Bitcoin 切换 Ethereum，必须命中主网行并确认表单回显', async () => {
  const driver = phone('Android');
  driver.isKeyboardShown = async () => false;
  const page = new WatchAccountPage(driver);
  let selected = 'Bitcoin';
  const label = { getText: async () => selected };
  page.waitFor = page.find = async () => label;
  page.setValue = async (key, value) => {
    assert.equal(key, 'address-book.network.search');
    assert.equal(value, 'Ethereum');
  };
  page.tap = async () => {};
  await assert.rejects(page.selectNetwork('Ethereum'), /未切换到目标链/);
  page.tap = async id => { if (id === 'address-book.network.ethereum') selected = 'Ethereum'; };
  await page.selectNetwork('Ethereum');
  assert.equal(selected, 'Ethereum');
});

test('激活后处在渠道页可回到设置首页重新执行', async t => {
  t.mock.method(console, 'log', () => {});
  const driver = phone('Android');
  driver.screen = 'channels';
  const result = await settings.find(c => c.id === 'MOBILE-SETTINGS-002').fn(driver);
  assert.equal(result.status, 'passed');
  assert.equal(driver.screen, 'root');
});

test('X 关注确认页核实完整问题和预期账号，不接受相似账号', async () => {
  const page = new OfficialLinksPage(phone('Android'));
  const x = officialLinks(false)[1];
  page.driver.getCurrentPackage = async () => x.app;
  let question = `你想关注 ${x.handle}吗？`;
  page.waitForText = async () => ({ getText: async () => question, getAttribute: async () => '' });
  assert.equal((await page.destination(x)).followPrompt, true);
  question = `你想关注 ${x.handle}2吗？`;
  await assert.rejects(page.destination(x), /未核实/);
});

test('地址簿只清理本次新增且编辑页完整匹配的联系人', async t => {
  t.mock.property(process, 'env', { MOBILE_ADDRESS_BOOK_UDID: 'A,B' });
  const driver = phone('Android');
  driver.capabilities.deviceUDID = 'B';
  const book = new SaveContactPage(driver);
  const [row] = loadSaveRows('55');
  assert.notEqual(loadSaveRows('55')[0].name, row.name);
  await assert.rejects(book.removeCreated(), /没有本轮/);
  const actions = [];
  book.waitForText = book.waitFor = book.assertNetwork = async () => {};
  book.canDelete = async () => false;
  book.tap = async id => actions.push(id);
  await book.saveNew(row);
  driver.$$ = async () => [{ isDisplayed: async () => true }];
  book.readField = async key => row[key];
  book.find = async () => ({ getText: async () => row.memo + '0' });
  await assert.rejects(book.removeCreated(), /拒绝删除/);
  assert.ok(!actions.includes('address-form-remove'));
  book.find = async () => ({ getText: async () => row.memo });
  book.assertAbsent = async () => {};
  await book.removeCreated();
  assert.deepEqual(actions.slice(-2), ['address-form-remove', 'address-book.delete-confirm']);
  await assert.rejects(book.removeCreated(), /没有本轮/);
});

test('外部跳转必须匹配官方站点及具体账号，不能只看包名或域名', () => {
  const [, x, github, reddit, instagram] = officialLinks(false);
  assert.ok(matchesChannel(github, { url: 'https://github.com/OneKeyHQ/' }));
  assert.ok(matchesChannel(reddit, { url: 'www.reddit.com/r/OneKeyHQ/' }));
  assert.ok(matchesChannel(instagram, { app: 'com.instagram.android', handle: 'onekeyhq' }));
  assert.ok(!matchesChannel(instagram, { app: 'com.instagram.android', handle: 'another' }));
  const login = 'https://www.instagram.com/accounts/login/?next=';
  const redirect = { url: login + encodeURIComponent('https://www.instagram.com/onekeyhq/') };
  assert.ok(instagramLoginTarget(instagram, redirect));
  assert.ok(!matchesChannel(instagram, redirect));
  assert.ok(!instagramLoginTarget(instagram, { url: login + '/someone-else/' }));
  assert.ok(!instagramLoginTarget(instagram, { url: login + '//other.example/onekeyhq/' }));
  for (const url of ['github.com', 'https://github.com/other', 'http://github.com/OneKeyHQ',
    'github.com.example.com/OneKeyHQ', 'https://github.com@other.example/OneKeyHQ']) {
    assert.ok(!matchesChannel(github, { url }));
  }
  const cn = { url: 'https://x.com/intent/follow?screen_name=OneKeyCN' };
  assert.ok(matchesChannel(officialLinks(true)[1], cn));
  assert.ok(!matchesChannel(x, cn));
});

test('地址簿按样本序号加载，拒绝重复、错误分组、同名不同地址及错误 Tag', () => {
  assert.equal(loadSaveRows('all').length, 77);
  for (const ids of ['', '0', '1,1', '1,missing']) assert.throws(() => loadSaveRows(ids));
  const [item] = loadSaveRows('55');
  const group = item.group.toUpperCase();
  const fields = [item.name, `${item.address} · 12345`];
  assert.doesNotThrow(() => verifyContact(item, { group, fields }));
  assert.throws(() => verifyContact(item, { group: 'EVM', fields }));
  for (const wrong of [['other', fields[1]], [item.name, 'other · 12345'], [item.name, `${item.address} · 1234`]]) {
    assert.throws(() => verifyContact(item, { group, fields: wrong }));
  }
  const book = new SaveContactPage({ capabilities: {} });
  assert.throws(() => book.requireTestDevice(), /专用测试机/);
});

// Only model observable native IDs, labels and allowed clicks. A new external
// action (message, web link, log upload, etc.) must fail these tests.
function phone(platformName, { legacy = false, unread = false, fault } = {}) {
  const ios = platformName === 'iOS';
  const back = ['nav-header-back', 'Back', 'back'];
  const screens = {
    home: [
      ['Wallet-Tab-Header'], ['AccountSelectorTriggerBase'],
      ...(legacy ? [['moreActions', '', 'menu'], ['nav-header-search'], ['header-right-notification']]
        : [['home-profile-avatar', '', 'menu'], ['home-header-search-btn']]),
      ...['Wallet', 'Trade', 'Perps', 'Discover'].map(text => ['', text]),
    ],
    menu: legacy ? [['action-center-page-body'], ['', 'Settings', 'root'], back]
      : [['profile-drawer-notifications'], ['profile-drawer-settings', 'Settings', 'root']],
    root: [
      ['setting-page'], ['', 'Settings'], ['', 'Support', unread ? 'history' : 'support'],
      ['setting-official-channels', 'Official channels', 'channels'],
      ['setting-about', 'About OneKey', 'about'],
      ['setting-version', fault === 'version' ? 'Version --' : 'Copy: Version 6.2.1 (100)'], back,
    ],
    channels: [
      ['', 'Official channels'], ['setting-social-onekey-website-btn', 'Official website'],
      ['setting-social-x-btn', 'X (Twitter)'],
      ['setting-social-github-btn', fault === 'label' ? 'Instagram' : 'GitHub'],
      ['setting-social-reddit-btn', 'Reddit'], ['setting-social-instagram-btn', 'Instagram'], back,
    ],
    about: [
      ['', 'About OneKey'], ['', ios ? 'App update available' : 'What’s new'],
      ['', 'Help center'], ['', 'User agreement'], ['', 'Privacy policy'],
      ['setting-export-diagnostic-logs', 'Export diagnostic logs'], back,
    ],
    support: [
      ['support-close', '', 'root'], ['support-home-header'], ['support-new-conversation'],
      ['support-message-history', '', 'history'],
      ...(fault === 'retry' ? [['support-retry']] : []),
    ],
    history: [
      ['support-close', '', 'root'], ['support-messages-title', 'Messages'], ['support-home', '', 'support'],
      ['support-conversation-list'],
      ...(fault === 'loading' ? [['support-conversation-list-skeleton']] : []),
    ],
  };
  return {
    capabilities: { platformName },
    screen: 'home',
    async back() {
      this.screen = { root: legacy ? 'menu' : 'home', menu: 'home', channels: 'root', about: 'root' }[this.screen];
    },
    async execute(command, args) {
      assert.equal(command, 'mobile: swipe');
      assert.equal(args.direction, 'left');
      await this.back();
    },
    async getWindowSize() { return { width: 400, height: 800 }; },
    async waitUntil(check, { timeoutMsg }) {
      for (let i = 0; i < 3; i++) if (await check()) return true;
      throw Error(timeoutMsg);
    },
    async $$(selector) {
      const pressable = selector.endsWith('/ancestor::*[@clickable="true"][1]');
      const inner = id => !ios && !pressable && /^setting-(?:official|social|about|export)/.test(id);
      return screens[this.screen].filter(([id, label]) =>
        (id && (ios ? selector === `~${id}` : selector.includes(`@resource-id="${id}"`))) ||
        (label && selector.includes(`@${ios ? 'label' : 'text'}="${label}"`))
      ).map(([id, label = '', target]) => ({
        isDisplayed: async () => true,
        isEnabled: async () => !(pressable && fault === 'disabled' && id === 'setting-social-reddit-btn'),
        getLocation: async () => ({ x: 40, y: 750 }),
        getText: async () => inner(id) ? '' : label,
        getAttribute: async name => {
          if (name === 'name' || name === 'resource-id') return id;
          if (name === 'bounds') return '[10,20][300,100]';
          if (name === 'clickable') return String(!inner(id));
          return inner(id) ? 'null' : label;
        },
        $$: async () => [],
        click: async () => {
          assert.ok(target, `unexpected action: ${id || label}`);
          if (target === 'back') await this.back();
          else this.screen = target;
        },
      }));
    },
  };
}

for (const platform of ['Android', 'iOS']) {
  for (const legacy of [false, true]) {
    test(`${platform} ${legacy ? '更多' : '头像'}：首页和设置可独立执行并返回`, async t => {
      t.mock.method(console, 'log', () => {});
      const previous = process.env.MOBILE_EXPECTED_APP_VERSION;
      process.env.MOBILE_EXPECTED_APP_VERSION = '6.2.1';
      t.after(() => {
        if (previous === undefined) delete process.env.MOBILE_EXPECTED_APP_VERSION;
        else process.env.MOBILE_EXPECTED_APP_VERSION = previous;
      });
      const driver = phone(platform, { legacy, unread: legacy });
      for (const tc of [...smoke, ...settings, ...(platform === 'iOS' ? iosSmoke : [])]) {
        const result = await tc.fn(driver);
        assert.equal(result.status, 'passed', tc.id);
        assert.equal(result.summary.skipped, 0);
        assert.equal(driver.screen, 'home', tc.id);
      }
    });
  }
}

for (const [fault, index, expected] of [
  ['retry', 0, /加载失败/], ['label', 1, /名称不匹配/],
  ['loading', 0, /历史列表一直停留在加载占位态/],
  ['disabled', 1, /Reddit 不可用/], ['version', 2, /版本号/],
]) {
  test(`设置断言拒绝 ${fault}，失败后仍恢复`, async t => {
    t.mock.method(console, 'log', () => {});
    const driver = phone('Android', { fault });
    driver.screen = 'root';
    await assert.rejects(settings[index].fn(driver), expected);
    assert.equal(driver.screen, 'root');
  });
}

test('Android 轮询重新查找，跳过隐藏副本，未登记 ID 立即失败', async () => {
  const driver = phone('Android');
  let calls = 0;
  const visible = { isDisplayed: async () => true };
  driver.$$ = async () => ++calls === 1 ? [] : [{ isDisplayed: async () => false }, visible];
  assert.equal(await waitFor(driver, 'setting-page'), visible);
  await assert.rejects(waitFor(driver, 'nonexistent-mobile-locator'), MissingTestIdError);
  assert.equal(calls, 2);
});

test('未执行或跳过的用例不报通过；strictStep 失败抛错，safeStep 保持布尔契约', async t => {
  t.mock.method(console, 'log', () => {});
  const tracker = createStepTracker('unit');
  assert.equal(tracker.result().status, 'skipped');
  tracker.add('入口', 'passed', '已进入');
  tracker.skip('关键断言', '没有数据');
  assert.equal(tracker.result().status, 'skipped');
  await assert.rejects(strictStep({}, tracker, '失败', () => { throw Error('stop'); }, null), /stop/);
  assert.equal(tracker.result().status, 'failed');
  const legacy = createStepTracker('legacy');
  assert.equal(await safeStep({}, legacy, '旧调用方失败', () => { throw Error('boom'); }, null), false);
  assert.equal(await safeStep({}, legacy, '旧调用方通过', () => 'ok', null), true);
  assert.deepEqual(legacy.result().errors, ['旧调用方失败: boom']);
  await withStepListener(() => {}, async () => {
    await assert.rejects(safeStep({}, legacy, '停止后不执行', () => assert.fail()), /abort/i);
  }, AbortSignal.abort());
});

test('恢复步骤失败：错误、结果和上下文均标记 fatalRestore', async t => {
  t.mock.method(console, 'log', () => {});
  const tracker = createStepTracker('restore');
  const state = {};
  const error = await withStepListener(() => {}, () =>
    restoreStep({}, tracker, '恢复并复核三项原值', () => { throw Error('语言未恢复'); }), AbortSignal.abort(), state)
    .catch(e => e);
  assert.match(error.message, /语言未恢复/);
  assert.equal(error.fatalRestore, true);
  assert.equal(state.restoreFailed, true);
  assert.equal(tracker.result().fatalRestore, true);
  assert.equal(createStepTracker('clean').result().fatalRestore, undefined);
});

test('地址簿保存后点停止：仍按身份清理本轮联系人并回读；清理失败标记恢复失败', async t => {
  t.mock.method(console, 'log', () => {});
  t.mock.property(process, 'env', { MOBILE_ADDRESS_BOOK_UDID: 'B', MOBILE_ADDRESS_BOOK_ROWS: '55' });
  const P = SaveContactPage.prototype;
  let created = false;
  let calls = [];
  let failRemove = false;
  let controller;
  for (const name of ['requireTestDevice', 'openAddForm', 'fillContact', 'returnToWallet', 'openFromMore', 'assertAbsent']) {
    t.mock.method(P, name, async () => { calls.push(name); return name; });
  }
  t.mock.method(WalletHomePage.prototype, 'ensureHome', async () => 'home');
  t.mock.method(WalletHomePage.prototype, 'openMore', async () => 'menu');
  t.mock.method(P, 'saveNew', async () => {
    created = true;
    calls.push('save');
    controller.abort('用户停止执行');
    return 'saved';
  });
  t.mock.getter(P, 'hasCreated', () => created);
  t.mock.method(P, 'removeCreated', async () => {
    calls.push('remove');
    if (failRemove) throw Error('无法确认并清理本轮联系人，请在测试机地址簿人工核对并删除');
    created = false;
    return 'removed';
  });
  const run = async () => {
    calls = [];
    controller = new AbortController();
    const state = {};
    const error = await withStepListener(() => {}, () => saveCases[0].fn({}), controller.signal, state)
      .catch(e => e);
    return { error, state };
  };

  const stopped = await run();
  assert.match(String(stopped.error?.message ?? stopped.error), /abort|停止/i);
  assert.equal(calls.filter(c => c === 'save').length, 1);
  assert.equal(calls.filter(c => c === 'remove').length, 1);
  assert.equal(calls.at(-2), 'assertAbsent', '删除后需重进回读');
  assert.equal(calls.at(-1), 'returnToWallet');
  assert.ok(!stopped.state.restoreFailed);

  failRemove = true;
  created = false;
  const failed = await run();
  assert.equal(failed.state.restoreFailed, true);
  assert.equal(failed.error.fatalRestore, true);
  assert.equal(calls.filter(c => c === 'remove').length, 1);
});

test('首次引导写入流程未启用一次性实例时不操作设备', async t => {
  t.mock.method(console, 'log', () => {});
  const previous = process.env.MOBILE_ONBOARD_DISPOSABLE;
  delete process.env.MOBILE_ONBOARD_DISPOSABLE;
  t.after(() => {
    if (previous !== undefined) process.env.MOBILE_ONBOARD_DISPOSABLE = previous;
  });
  for (const file of ['create-wallet', 'import-mnemonic', 'add-watch-address', 'add-publickey']) {
    const { testCases } = await import(`../src/tests/mobile/modules/onboarding/test/${file}.test.mjs`);
    const driver = new Proxy({}, { get: () => assert.fail('不应访问设备') });
    await assert.rejects(testCases[0].fn(driver), /MOBILE_ONBOARD_DISPOSABLE/);
  }
});

test('首次引导授权按平台、设备和会话隔离，iOS 不继承 Android 配置', async t => {
  t.mock.property(process, 'env', {});
  const androidEnv = { MOBILE_ONBOARD_DISPOSABLE: '1', APPIUM_ANDROID_UDID: 'emulator-5576' };
  assert.deepEqual(requestedOnboarding('android', { env: androidEnv }), { platform: 'android', udid: 'emulator-5576' });
  assert.equal(requestedOnboarding('ios', { env: { ...androidEnv, APPIUM_IOS_UDID: 'SIM-1' } }), undefined);
  assert.equal(requestedOnboarding('ios', { env: { MOBILE_IOS_ONBOARD_UDID: 'SIM-2', APPIUM_IOS_UDID: 'SIM-1' } }), undefined);
  assert.deepEqual(requestedOnboarding('ios', { env: { MOBILE_IOS_ONBOARD_UDID: 'SIM-1', APPIUM_IOS_UDID: 'SIM-1' } }),
    { platform: 'ios', udid: 'SIM-1' });
  assert.equal(requestedOnboarding('android', { androidSession: { serial: 'A', onboarding: false }, env: androidEnv }), undefined);

  const ios = { sessionId: 'ios-1' };
  assert.throws(() => requireDisposable(ios), /MOBILE_IOS_ONBOARD_UDID/);
  const android = granted('emulator-5576');
  assert.doesNotThrow(() => requireDisposable(android));
  assert.throws(() => requireDisposable({ sessionId: android.sessionId }), /未绑定一次性空实例/);
  android.sessionId = 'next-session';
  assert.throws(() => requireDisposable(android), /未绑定一次性空实例/);
});

test('首次引导页仍拒绝已有钱包或锁屏的实例', async () => {
  const page = new OnboardingPage(phone('Android'));
  await assert.rejects(page.waitForReady(), /已存在钱包/);
});

test('未备份首页允许挂载概览，但不得出现交易、充值或横幅', async () => {
  const page = new WalletResultPage(phone('Android'));
  page.waitForText = async labels => assert.ok(labels.includes('Backup your wallet'));
  const visible = new Set(['home-total-balance', 'onboarding.backup-now', 'onboarding.more-backup-options']);
  page.find = async key => visible.has(key) ? { isEnabled: async () => true } : null;
  page.waitFor = async key => {
    const el = await page.find(key);
    assert.ok(el, key);
    return el;
  };
  page.waitForReady = async () => {};
  await page.assertNewWallet();
  for (const key of ['wallet.home.banner-top', 'home-send-button', 'onboarding.add-money']) {
    visible.add(key);
    await assert.rejects(page.assertNewWallet(), /首页不应显示/);
    visible.delete(key);
  }
});

test('全网络只接受 Ethereum 同一行的预期首尾，不跨链拼接', async () => {
  const driver = phone('Android');
  const page = new WalletResultPage(driver);
  const expected = `0x${'a'.repeat(34)}123456`;
  let rows = ['Ethereum, 0xaaaaaa...123457', 'Base, 0xaaaaaa...123456'];
  driver.$$ = async () => rows.map(label => ({
    isDisplayed: async () => true, getAttribute: async () => label,
  }));
  page.find = async id => id === 'onboarding.all-networks' ? {} : null;
  page.assertFirstAccount = async () => {};
  page.activeName = async () => 'Account #1';
  page.tap = async id => assert.equal(id, 'wallet.account-selector-copy-address-btn');
  page.waitFor = async id => assert.equal(id, 'onboarding.address-search');
  page.goBack = page.waitForReady = async () => {};
  await assert.rejects(page.assertEthereumAccount(expected), /Ethereum 同行地址/);
  rows = ['Ethereum, 0xAaAaAa...123456'];
  await page.assertEthereumAccount(expected);
});

test('xpub 按独立预期地址识别路径，不从公钥前缀猜 Legacy', t => {
  const env = { ...process.env, MOBILE_ONBOARD_DISPOSABLE: '1', APPIUM_VERBOSE: '',
    MOBILE_ONBOARD_TEST_XPUB: `xpub${'a'.repeat(107)}` };
  t.mock.property(process, 'env', env);
  const driver = granted();
  for (const [prefix, label] of [['bc1p', 'Taproot'], ['bc1q', 'Native SegWit'], ['3', 'Nested SegWit'], ['1', 'Legacy']]) {
    env.MOBILE_ONBOARD_EXPECTED_BTC_ADDRESS = prefix + 'a'.repeat(32);
    assert.equal(loadPublicKeyData(driver).deriveLabel, label);
  }
  env.MOBILE_ONBOARD_EXPECTED_BTC_ADDRESS = `bc1z${'a'.repeat(32)}`;
  assert.throws(() => loadPublicKeyData(driver), /派生类型/);
});

test('地址簿错误提示与保存状态必须同时满足', async () => {
  const page = new AddressBookPage(phone('Android'));
  let enabled = true;
  page.find = async () => ({ isEnabled: async () => enabled });
  page.findText = async labels => labels.includes('Name cannot be empty.') ? {} : null;
  const invalid = { error: 'required', enabled: false };
  await assert.rejects(page.assertValidation(invalid), /保存禁用/);
  await assert.rejects(page.assertValidation({ enabled: true }), /提示=无/);
  enabled = false;
  await page.assertValidation(invalid);
});

test('Android 切链后必须先确认搜索键盘消失，才能判断 Memo/Tag 显隐', async () => {
  const driver = phone('Android');
  const page = new AddressBookPage(driver);
  let keyboard = false;
  driver.isKeyboardShown = async () => keyboard;
  driver.hideKeyboard = async () => { keyboard = false; };
  page.tap = async () => {};
  page.setValue = async () => { keyboard = true; };
  page.waitFor = async () => ({});
  page.find = async id => {
    if (id === 'network-selector-input-text') return { getAttribute: async () => 'Cosmos' };
    if (id === 'address-book-form-memo-input' && !keyboard) return {};
    return null;
  };
  await page.selectNetwork('Cosmos');
  await page.assertNetwork('Cosmos', true);
  driver.hideKeyboard = async () => {};
  await assert.rejects(page.selectNetwork('XRP Ledger'), /搜索键盘仍遮挡/);
});
