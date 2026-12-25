// 每次执行 005 时一次性确定主助记词；非 12/24 位时再一次性确定一个 12/24 位递补样本。
// 导入该位数下私钥1 不是 N/A 的全部网络和派生规则。
// ETH ledger live 与 bip44 的地址1 相同，不导入 ETH ledger live。
// 递补范围按向量数据动态取主样本没有、递补样本具备的网络，不逐网络重新随机。
// 同一网络有多条派生规则时，账户名称为「网络 派生规则」，例如 LTC Legacy；否则用网络名称。
// 导入后按该名称重命名，搜索并点中，再核对地址；有公钥时先导出公钥，然后导出私钥。
import {
  clickPopoverText, clickVisible, connectPage, copyAddressFromPopover, escapeToHome, evaluateCopiedValue,
  fillVerifiedInput, isVisible, submitAppPassword, typeIntoVisible, waitForGone,
  waitForVisible, waitUntil,
} from './common.mjs';
import {
  closeKeyExportLayers, copyPrivateKey, copyPublicKey, openAccountMenu, openKeyExport,
} from './key-export.mjs';
import { CHAINS, loadRows, matchPathOption } from './rows.mjs';
import { FALLBACK_LABELS, MNEMONIC_LABELS } from './verification-plan.mjs';

const LABELS = MNEMONIC_LABELS;
const GROUP_LABEL = {
  ETH: 'EVM 兼容网络',
  Akash: 'Cosmos 兼容网络',
  Babylon: 'Cosmos 兼容网络',
  Celestia: 'Cosmos 兼容网络',
  cosmos: 'Cosmos 兼容网络',
  'Cronos POS Chain': 'Cosmos 兼容网络',
  'Fetch.ai': 'Cosmos 兼容网络',
  Osmosis: 'Cosmos 兼容网络',
  Secret: 'Cosmos 兼容网络',
  Astar: 'Polkadot 兼容网络',
  'KUSAMA AssetHub': 'Polkadot 兼容网络',
  'Polkadot AssetHub': 'Polkadot 兼容网络',
};
const UI_NAME = {
  algorand: 'Algorand',
  BCH: 'Bitcoin Cash',
  BTC: 'Bitcoin',
  cardano: 'Cardano',
  CFX: 'Conflux',
  cosmos: 'Cosmos',
  DOGE: 'Dogecoin',
  ETH: 'Ethereum',
  FIL: 'Filecoin',
  kaspa: 'Kaspa',
  'KUSAMA AssetHub': 'Kusama AssetHub',
  LTC: 'Litecoin',
  near: 'Near',
  nexa: 'Nexa',
  Secret: 'Secret Network',
  Babylon: 'Babylon Genesis',
  SOL: 'Solana',
  sui: 'SUI',
  Ton: 'TON',
};

function uiCandidates(network) {
  return [...new Set([UI_NAME[network], network].filter(Boolean))];
}

function skipEthLedgerLive(row) {
  return row.network === 'ETH' && /^ledger live$/i.test(row.path);
}

function withAccountNames(rows) {
  const counts = new Map();
  for (const row of rows) counts.set(row.network, (counts.get(row.network) || 0) + 1);
  return rows.map((row) => ({
    ...row,
    accountName: counts.get(row.network) > 1 && row.path && row.path !== 'N/A'
      ? `${row.network} ${row.path}`
      : row.network,
  }));
}

export function buildImportPlan(
  mainLabel = LABELS[Math.floor(Math.random() * LABELS.length)],
  fallbackLabel,
) {
  if (!LABELS.includes(mainLabel)) throw new Error(`unknown mnemonic length ${mainLabel}`);
  const needsFallback = !FALLBACK_LABELS.includes(mainLabel);
  if (needsFallback && fallbackLabel && !FALLBACK_LABELS.includes(fallbackLabel)) {
    throw new Error(`unknown fallback mnemonic length ${fallbackLabel}`);
  }
  const selectedFallback = needsFallback
    ? fallbackLabel || FALLBACK_LABELS[Math.floor(Math.random() * FALLBACK_LABELS.length)]
    : null;
  const mainRows = loadRows(mainLabel);
  const mainNetworkIds = new Set(mainRows.map((row) => row.networkId));
  const supplementRows = selectedFallback
    ? loadRows(selectedFallback).filter((row) => !mainNetworkIds.has(row.networkId))
    : [];
  if (selectedFallback && !supplementRows.length) {
    throw new Error(`fallback wallet ${selectedFallback} has no supplemental rows`);
  }
  const own = mainRows
    .filter((row) => row.priv !== 'N/A' && !skipEthLedgerLive(row))
    .map((row) => ({ ...row, sourceLabel: mainLabel }));
  const supplement = supplementRows
    .filter((row) => row.priv !== 'N/A' && !skipEthLedgerLive(row))
    .map((row) => ({ ...row, sourceLabel: selectedFallback }));
  return {
    mainLabel,
    fallbackLabel: selectedFallback,
    rows: withAccountNames([...own, ...supplement]),
  };
}

function sameKey(copied, expected) {
  if (copied === expected) return true;
  const wrapped = copied.match(/^ed25519-priv-(0x[0-9a-f]+)$/i);
  return Boolean(wrapped && wrapped[1].toLowerCase() === expected.toLowerCase());
}

async function waitForImportEntry(page) {
  const entry = await waitUntil(page, async () => {
    if (await isVisible(page, 'onboarding-import-wallet-button')) return 'import';
    if (await isVisible(page, 'account-name')) return 'account';
    if (await isVisible(page, 'empty-wallet-create-button')) return 'empty';
    return false;
  }, 15000);
  if (!entry) throw new Error('import entry missing');
  return entry;
}

async function openImportOnce(page) {
  await escapeToHome(page);
  if (await isVisible(page, 'account-selector-accountList')) {
    await page.keyboard.press('Escape');
    await waitForGone(page, 'account-selector-accountList', 2000);
  }
  const entry = await waitForImportEntry(page);
  if (entry === 'account') {
    await clickVisible(page, 'account-name');
    await waitForVisible(page, 'add-wallet');
    await clickVisible(page, 'add-wallet');
  } else if (entry === 'empty') {
    await clickVisible(page, 'empty-wallet-create-button');
  }
  await waitForVisible(page, 'onboarding-import-wallet-button');
  await clickVisible(page, 'onboarding-import-wallet-button');
  await waitForVisible(page, 'onboarding-create-or-import-wallet-option-phraseOrPrivateKey-btn');
  await clickVisible(page, 'onboarding-create-or-import-wallet-option-phraseOrPrivateKey-btn');
  const ready = await waitUntil(page, async () => (
    await isVisible(page, 'onboarding-import-private-key-tab')
    || await isVisible(page, 'password-input')
    || await isVisible(page, 'onboarding-import-private-key-input')
  ), 5000);
  if (!ready) throw new Error('private key import page did not open');
  if (await isVisible(page, 'password-input')) await submitAppPassword(page);
  if (!await isVisible(page, 'onboarding-import-private-key-input')) {
    await clickVisible(page, 'onboarding-import-private-key-tab');
  }
  const step = await waitUntil(page, async () => {
    if (await isVisible(page, 'password-input')) return 'password';
    if (await isVisible(page, 'onboarding-import-private-key-input')) return 'input';
    return false;
  }, 8000);
  if (step === 'password') {
    await submitAppPassword(page);
    await waitForVisible(page, 'onboarding-import-private-key-input', 12000);
  } else if (step !== 'input') {
    throw new Error('private key import input did not mount');
  }
}

async function openImport(page) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await openImportOnce(page);
      return;
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        console.log('retry private key import page', String(error.message).split('\n')[0]);
        await escapeToHome(page).catch(() => {});
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(200);
      }
    }
  }
  throw lastError || new Error('private key import page failed');
}

async function waitForPrivateKeyImportInput(page, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await isVisible(page, 'password-input')) {
      await submitAppPassword(page);
      continue;
    }
    const input = page.locator('[data-testid="onboarding-import-private-key-input"]')
      .locator('visible=true')
      .first();
    if (await input.isVisible().catch(() => false)
      && await input.isEditable({ timeout: 500 }).catch(() => false)) {
      return input;
    }
    await page.waitForTimeout(75);
  }
  throw new Error('private key import input not editable');
}

async function preparePrivateKey(page, secret) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (attempt > 0) await openImport(page);
      const input = await waitForPrivateKeyImportInput(page);
      await typeIntoVisible(page, input, secret);
      const ready = await waitUntil(page, async () => {
        if (await isVisible(page, 'password-input')) {
          await submitAppPassword(page);
          return false;
        }
        return await isVisible(page, 'onboarding-import-phrase-confirm-btn');
      }, 15000);
      if (!ready) throw new Error('private key confirm button did not mount');
      return;
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        console.log('retry private key input', String(error.message).split('\n')[0]);
        await escapeToHome(page).catch(() => {});
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(200);
      }
    }
  }
  throw lastError || new Error('private key import input failed');
}

async function submitPrivateKey(page) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await isVisible(page, 'password-input')) {
      await submitAppPassword(page);
      continue;
    }
    if (await isVisible(page, 'onboarding-import-phrase-confirm-btn')) {
      await clickVisible(
        page,
        'onboarding-import-phrase-confirm-btn',
        Math.max(250, deadline - Date.now()),
      );
      return;
    }
    await page.waitForTimeout(75);
  }
  throw new Error('not visible onboarding-import-phrase-confirm-btn');
}

async function chooseCosmos(page) {
  await page.locator('[data-testid="onboarding-select-private-key-network-submit-btn"]').locator('visible=true').first().waitFor({ timeout: 8000 });
  const card = await page.evaluate(() => {
    const hit = [...document.querySelectorAll('div')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text === 'Cosmos 兼容网络' && rect.width > 300 && rect.height > 40 && rect.height < 70 && rect.top >= 0;
    });
    if (!hit) return null;
    const rect = hit.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  if (!card) throw new Error('cosmos group missing');
  await page.mouse.click(card.x, card.y);
  await waitUntil(page, async () => (await selectedNetwork(page)) === 'Cosmos', 2000);
  const selected = await selectedNetwork(page);
  console.log('selected network', selected);
  if (selected !== 'Cosmos') throw new Error(`cosmos not selected: ${selected || 'none'}`);
  await clickVisible(page, 'onboarding-select-private-key-network-submit-btn');
}

async function selectedNetwork(page) {
  return page.evaluate(() => {
    const row = [...document.querySelectorAll('div')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text.startsWith('已选网络 ') && rect.y > 200 && rect.width > 250 && rect.width < 420 && rect.height > 36 && rect.height < 64;
    });
    return row ? row.innerText.replace(/\s+/g, ' ').trim().replace(/^已选网络\s+/, '') : '';
  });
}

async function mouseClickBox(page, box) {
  await page.mouse.click(box.x, box.y);
}

async function chooseGrouped(page, groupLabel, network) {
  await page.locator('[data-testid="onboarding-select-private-key-network-submit-btn"]').locator('visible=true').first().waitFor({ timeout: 8000 });
  const card = await page.evaluate((wanted) => {
    const hit = [...document.querySelectorAll('[data-sentry-component="NetworkGroupItem"], div')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text === wanted && rect.width > 300 && rect.height > 40 && rect.height < 90
        && rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center' });
    const rect = hit.getBoundingClientRect();
    return { x: rect.x + Math.min(140, rect.width * 0.35), y: rect.y + rect.height / 2 };
  }, groupLabel);
  if (!card) throw new Error(`${groupLabel} missing`);
  await mouseClickBox(page, card);
  let selected = await waitUntil(page, async () => {
    const value = await selectedNetwork(page);
    return value || false;
  }, 1500);
  console.log('selected after group', selected || 'none', Math.round(card.x), Math.round(card.y));
  if (!selected) {
    await page.mouse.click(card.x, card.y);
    selected = await waitUntil(page, async () => {
      const value = await selectedNetwork(page);
      return value || false;
    }, 1500);
    console.log('group retry', selected || 'none');
  }
  if (!selected) {
    const groupDefault = { 'EVM 兼容网络': 'Ethereum', 'Cosmos 兼容网络': 'Cosmos' }[groupLabel];
    if (groupDefault === network) {
      console.log('group default', network);
      selected = network;
    }
  }
  if (!selected) throw new Error(`${groupLabel} not selected`);
  if (selected !== network) {
    const trigger = await page.evaluate((name) => {
      const hit = [...document.querySelectorAll('div')].find((el) => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const rect = el.getBoundingClientRect();
        return text === name && rect.y > 250 && rect.width > 80 && rect.width < 400 && rect.height > 28 && rect.height < 56;
      });
      if (!hit) return null;
      const rect = hit.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, selected);
    if (!trigger) throw new Error(`dropdown missing for ${selected}`);
    await mouseClickBox(page, trigger);
    let option = await waitUntil(page, () => networkOption(page, network), 1200);
    if (!option) {
      const more = await page.evaluate(() => {
        const hit = [...document.querySelectorAll('button, [role="button"], div, span')].find((el) => {
          const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
          const rect = el.getBoundingClientRect();
          return text === '找不到想要的网络' && rect.width > 40 && rect.height > 12 && rect.top >= 0;
        });
        if (!hit) return null;
        const rect = hit.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      if (more) {
        await mouseClickBox(page, more);
        option = await waitUntil(page, () => networkOption(page, network), 1500);
      }
    }
    if (!option) {
      const names = await page.evaluate(() => [...document.querySelectorAll('div, button, span')]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 40 && rect.height > 16 && rect.height < 72 && rect.top >= 0 && rect.bottom <= window.innerHeight;
        })
        .map((el) => (el.innerText || '').split('\n')[0].replace(/\s+/g, ' ').trim())
        .filter((text) => text && text.length < 24)
        .slice(0, 30));
      throw new Error(`${network} option missing: ${names.join(', ')}`);
    }
    console.log('option click', network, option.clipped ? 'visible part only' : 'full label');
    await mouseClickBox(page, option);
    selected = await waitUntil(page, async () => {
      const value = await selectedNetwork(page);
      return value === network ? value : false;
    }, 2000);
  }
  console.log('selected network', selected || 'none');
  if (selected !== network) throw new Error(`${network} not selected: ${selected || 'none'}`);
}

async function networkOption(page, network) {
  return page.evaluate(async (name) => {
    const match = (root) => {
      const nodes = root ? [...root.querySelectorAll('div, button, span')] : [...document.querySelectorAll('div, button, span')];
      return nodes.filter((el) => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const rect = el.getBoundingClientRect();
        return text === name && rect.width > 24 && rect.width < 720 && rect.height > 12 && rect.height <= 88
          && rect.bottom > 0 && rect.top < window.innerHeight;
      }).sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      })[0] || null;
    };
    const pops = [...document.querySelectorAll('[data-testid="TMPopover-ScrollView"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 80 && rect.height > 40 && rect.y > 100 && (el.innerText || '').includes(name);
    });
    const pop = pops.sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0];
    let hit = match(pop);
    if (!hit) {
      const sample = document.querySelector('[data-testid^="select-item-"]');
      let scroller = sample;
      while (scroller && scroller.scrollHeight <= scroller.clientHeight + 20) scroller = scroller.parentElement;
      if (scroller) {
        for (let top = 0; top <= scroller.scrollHeight && !hit; top += 280) {
          scroller.scrollTop = top;
          await new Promise((resolve) => setTimeout(resolve, 50));
          hit = match(null);
        }
      }
    }
    if (!hit) return null;
    hit.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = hit.getBoundingClientRect();
    const bounds = pop ? pop.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const left = Math.max(rect.left, bounds.left + 4);
    const right = Math.min(rect.right, bounds.right - 4);
    const top = Math.max(rect.top, bounds.top + 4);
    const bottom = Math.min(rect.bottom, bounds.bottom - 4);
    if (right - left < 8 || bottom - top < 8) return { x: rect.x + 16, y: rect.y + rect.height / 2, clipped: true };
    return { x: left + Math.min(20, (right - left) / 2), y: (top + bottom) / 2, clipped: right < rect.right - 2 || left > rect.left + 2 };
  }, network);
}

async function waitAfterKey(page) {
  const state = await waitUntil(page, async () => {
    if (await isVisible(page, 'onboarding-select-private-key-network-submit-btn')) return 'choose';
    const landed = await page.evaluate(() => /导入成功|已存在/.test(document.body.innerText || ''));
    if (landed && await isVisible(page, 'account-name')) return 'landed';
    return false;
  }, 10000);
  if (state) return state;
  if (await isVisible(page, 'account-name') && !(await isVisible(page, 'onboarding-select-private-key-network-page'))) return 'landed';
  throw new Error('network page missing');
}

async function chooseBtcLegacy(page) {
  await clickVisible(page, 'wallet-derivation-path-selector-trigger');
  await waitForVisible(page, 'select-item-BIP44');
  await clickVisible(page, 'select-item-BIP44');
  await clickVisible(page, 'onboarding-select-private-key-network-submit-btn');
  await waitForGone(page, 'onboarding-select-private-key-network-page', 5000).catch(() => {});
}

async function accountName(page) {
  const loc = page.locator('[data-testid="account-name"]').locator('visible=true').first();
  return (await loc.innerText()).replace(/\s+/g, ' ').trim();
}

async function closeAddressMenu(page) {
  if (!await isVisible(page, 'TMPopover-ScrollView')) return;
  await page.keyboard.press('Escape');
  await waitUntil(page, async () => !(await isVisible(page, 'TMPopover-ScrollView')), 1000);
}

async function copyAddress(page, name) {
  return copyAddressFromPopover(
    page,
    () => openAccountMenu(page, name),
    { closeMenu: () => closeAddressMenu(page), timeout: 4000 },
  );
}

async function exportPrivateKey(page, name) {
  let copy;
  try {
    await openKeyExport(page, name, 'private');
    copy = await copyPrivateKey(page, null, { summary: false });
  } finally {
    await closeKeyExportLayers(page).catch(() => {});
  }
  return copy;
}

async function exportPublicKey(page, name, row) {
  let copy;
  try {
    await openKeyExport(page, name, 'public');
    copy = await copyPublicKey(page, row, { summary: false });
  } finally {
    await closeKeyExportLayers(page).catch(() => {});
  }
  return copy;
}

function report(kind, result) {
  console.log(kind, result.status);
  return result.ok;
}

function checkLine(label, result) {
  return `${label} ${result.status}`;
}

async function replaceInput(page, locator, value) {
  return fillVerifiedInput(page, locator, value, { label: 'input' });
}

async function waitForImportedAccount(page, uiName) {
  let last = '';
  let lastNetwork = '';
  let stable = 0;
  const settled = await waitUntil(page, async () => {
    const onboardingVisible = await isVisible(page, 'APP-OnBoarding-Screen')
      || await isVisible(page, 'onboarding-select-private-key-network-page');
    if (onboardingVisible) {
      stable = 0;
      return false;
    }
    const name = await accountName(page).catch(() => '');
    const networkText = await page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-testid="account-network-trigger-button-text"]')].find((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 20 && rect.top >= 0 && rect.top < 160;
      });
      return (el?.innerText || '').replace(/\s+/g, ' ').trim();
    });
    if (name && name === last && networkText === uiName) {
      stable += 1;
      if (stable >= 3) return name;
    } else {
      stable = 0;
    }
    last = name;
    lastNetwork = networkText;
    return false;
  }, 8000);
  if (settled) return settled;
  const screen = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 180))
    .catch(() => '');
  const safe = screen.replace(/0x[0-9a-f]{8,}/gi, '[key]').replace(/\b[A-Za-z0-9]{40,}\b/g, '[secret]');
  throw new Error(`imported account not settled for ${uiName}; last ${last || 'none'} / ${lastNetwork || 'none'}; ${safe}`);
}

async function renameImportedAccount(page, network) {
  const current = await accountName(page);
  if (current === network) return network;
  await openAccountMenu(page, current);
  await clickPopoverText(page, '重命名');
  const input = await waitForVisible(page, 'account-manager-account-rename-input', 8000);
  await replaceInput(page, input, network);
  await clickVisible(page, 'account-manager-account-rename-confirm');
  const renamed = await waitUntil(
    page,
    async () => await accountName(page).catch(() => '') === network,
    3000,
  );
  if (!renamed) {
    const actual = await accountName(page).catch(() => '');
    throw new Error(`rename failed: ${actual}`);
  }
  console.log('renamed', network);
  return network;
}

async function searchImportedAccount(page, network, address) {
  if (!(await isVisible(page, 'account-selector-accountList'))) {
    await clickVisible(page, 'account-name');
  }
  const input = await waitForVisible(
    page,
    page.locator('[data-testid="account-selector-accountList"] input[placeholder="搜索"]').locator('visible=true').first(),
    8000,
  );
  await replaceInput(page, input, network);
  const tail = address.slice(-4);
  const row = await waitUntil(page, () => page.evaluate(({ name, addressTail }) => {
    const hits = [...document.querySelectorAll('[data-testid^="account-item-index-"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      return rect.width > 100 && rect.height > 24 && rect.top >= 0 && rect.bottom <= window.innerHeight && text.startsWith(name);
    });
    const hit = hits.find((el) => (el.innerText || '').includes(addressTail)) || (hits.length === 1 ? hits[0] : null);
    if (!hit) return null;
    const rect = hit.getBoundingClientRect();
    return { x: rect.x + 48, y: rect.y + rect.height / 2 };
  }, { name: network, addressTail: tail }), 5000);
  if (!row) throw new Error(`search missed ${network}`);
  await page.mouse.click(row.x, row.y);
  const selected = await waitUntil(
    page,
    async () => await accountName(page).catch(() => '') === network,
    3000,
  );
  if (!selected) {
    const actual = await accountName(page).catch(() => '');
    throw new Error(`search opened ${actual}`);
  }
  console.log('searched', network);
}

async function clickLabeled(page, exact, limit) {
  return page.evaluate(({ wanted, bounds }) => {
    const hit = [...document.querySelectorAll('div, button, span')].find((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      return text === wanted
        && rect.width > bounds.minW && rect.width < bounds.maxW
        && rect.height > bounds.minH && rect.height < bounds.maxH
        && rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    if (!hit) return null;
    const rect = hit.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, { wanted: exact, bounds: limit });
}

async function selectPath(page, path) {
  if (!path || path === 'N/A') return;
  if (!(await isVisible(page, 'wallet-derivation-path-selector-trigger'))) {
    const inline = await page.evaluate(() => {
      const marker = [...document.querySelectorAll('div, span')].find((el) => {
        const rect = el.getBoundingClientRect();
        return (el.innerText || '').trim() === '派生路径' && rect.width < 80 && rect.top >= 0;
      });
      if (!marker) return null;
      const markerY = marker.getBoundingClientRect().y;
      const hit = [...document.querySelectorAll('div, span, button')].find((el) => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const rect = el.getBoundingClientRect();
        return text && text !== '派生路径' && !text.includes('派生路径')
          && Math.abs(rect.y - markerY) < 30 && rect.width > 40 && rect.width < 180
          && rect.height > 16 && rect.height < 56 && rect.top >= 0;
      });
      if (!hit) return null;
      const rect = hit.getBoundingClientRect();
      return { text: (hit.innerText || '').replace(/\s+/g, ' ').trim(), x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    if (!inline) {
      console.log('path selector absent', path);
      return;
    }
    if (matchPathOption(path, [inline])) {
      console.log('path already', inline.text);
      return;
    }
    await page.mouse.click(inline.x, inline.y);
  } else {
    await clickVisible(page, 'wallet-derivation-path-selector-trigger');
  }
  const readOptions = () => page.evaluate(() => {
    const pops = [...document.querySelectorAll('[data-testid="TMPopover-ScrollView"]')].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 80 && rect.height > 40 && rect.y > 80;
    });
    const seen = new Set();
    const out = [];
    for (const el of pops.flatMap((pop) => [...pop.querySelectorAll('div, button')])) {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const rect = el.getBoundingClientRect();
      if (!text || text.length > 90 || seen.has(text) || rect.width < 80 || rect.height < 20 || rect.height > 72) continue;
      seen.add(text);
      out.push({ text, x: rect.x + Math.min(24, rect.width / 2), y: rect.y + rect.height / 2 });
    }
    return out;
  });
  const options = await waitUntil(
    page,
    () => readOptions().then((items) => (items.length ? items : null)),
    3000,
  ) || [];
  const chosen = matchPathOption(path, options);
  if (!chosen) throw new Error(`path ${path} missing: ${options.map((item) => item.text).join(' | ')}`);
  await page.mouse.click(chosen.x, chosen.y);
  console.log('path', path);
}

async function selectImportTarget(page, row) {
  const names = uiCandidates(row.network);
  const group = GROUP_LABEL[row.network];
  await page.locator('[data-testid="onboarding-select-private-key-network-submit-btn"]').locator('visible=true').first().waitFor({ timeout: 8000 });
  if (group) {
    await chooseGrouped(page, group, names[0]);
  } else {
    const groupItem = await page.evaluate((name) => {
      const card = [...document.querySelectorAll('[data-sentry-component="NetworkGroupItem"]')].find((el) => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const rect = el.getBoundingClientRect();
        return text === name && rect.width > 200 && rect.height > 40;
      });
      if (!card) return null;
      card.scrollIntoView({ block: 'center' });
      const rect = card.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, names[0]);
    if (groupItem) {
      await page.mouse.click(groupItem.x, groupItem.y);
      const selected = await waitUntil(page, async () => {
        const value = await selectedNetwork(page);
        return names.includes(value) ? value : false;
      }, 2000);
      console.log('group item', names[0], Math.round(groupItem.x), Math.round(groupItem.y), selected || 'none');
    } else {
    const chain = CHAINS[row.network]?.chain;
    const chainRow = chain ? page.locator(`[data-testid*="${chain}"]`).locator('visible=true').first() : null;
    if (chainRow && await chainRow.count()) {
      const box = await chainRow.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        console.log('chain row', chain);
        await waitUntil(page, async () => Boolean(await selectedNetwork(page)), 2000);
      }
    } else {
    let card = null;
    for (const name of names) {
      card = await clickLabeled(page, name, { minW: 200, maxW: 560, minH: 40, maxH: 90 });
      if (card) break;
    }
    let cardSelected = false;
    if (card) {
      await mouseClickBox(page, card);
      const selected = await waitUntil(page, async () => {
        const value = await selectedNetwork(page);
        return value || false;
      }, 2000);
      console.log('direct card', names[0], 'selected', selected || 'none');
      if (selected && !names.includes(selected)) throw new Error(`direct card left ${selected}`);
      cardSelected = Boolean(selected && names.includes(selected));
    }
    if (!cardSelected) {
      const more = await page.evaluate(() => {
        const hit = [...document.querySelectorAll('div, button, span')].find((el) => {
          const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
          const rect = el.getBoundingClientRect();
          return (text === '显示更多网络' || text === '找不到想要的网络') && rect.width > 40 && rect.height > 12 && rect.height < 90;
        });
        if (!hit) return null;
        hit.scrollIntoView({ block: 'center' });
        const rect = hit.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      if (!more) {
        const labels = await page.evaluate(() => [...document.querySelectorAll('div, button, span')]
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 40 && rect.height > 12 && rect.height < 80 && rect.top >= 0 && rect.bottom <= window.innerHeight;
          })
          .map((el) => (el.innerText || '').split('\n')[0].replace(/\s+/g, ' ').trim())
          .filter((text, index, list) => text && text.length < 24 && list.indexOf(text) === index)
          .slice(0, 24));
        throw new Error(`network entry missing for ${row.network}: ${labels.join(', ')}`);
      }
      await mouseClickBox(page, more);
      let picked = '';
      for (const name of names) {
        const option = await waitUntil(page, () => networkOption(page, name), 1200);
        if (!option) continue;
        console.log('option click', name, option.clipped ? 'visible part only' : 'full label');
        await mouseClickBox(page, option);
        picked = name;
        break;
      }
      if (!picked) throw new Error(`network not offered: ${row.network}`);
      const selected = await waitUntil(page, async () => {
        const value = await selectedNetwork(page);
        return value || false;
      }, 2000);
      if (selected && !names.includes(selected)) throw new Error(`${row.network} not selected: ${selected}`);
    }
    }
    }
  }
  await selectPath(page, row.path);
  await submitNetwork(page);
}

async function submitNetwork(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await isVisible(page, 'onboarding-select-private-key-network-page'))) return;
    const button = page.locator('[data-testid="onboarding-select-private-key-network-submit-btn"]').locator('visible=true').last();
    if (!await button.count()) throw new Error('confirm missing');
    await button.scrollIntoViewIfNeeded();
    const enabled = await waitUntil(page, () => button.evaluate((el) => (
      el.disabled !== true
      && el.getAttribute('aria-disabled') === 'false'
      && Number(getComputedStyle(el).opacity) > 0.9
    )), 5000);
    if (!enabled) throw new Error('confirm stayed disabled');
    await button.click({ timeout: 5000 });
    console.log('confirm click', attempt + 1);
    const left = await waitUntil(
      page,
      async () => !(await isVisible(page, 'onboarding-select-private-key-network-page')),
      8000,
    );
    if (left) return;
  }
  throw new Error('confirm did not leave the network page');
}

async function importOne(page, row) {
  const ui = uiCandidates(row.network)[0];
  console.log('import', row.sourceLabel, row.network, row.path);
  await openImport(page);
  await preparePrivateKey(page, row.priv);
  await submitPrivateKey(page);
  const phase = await waitAfterKey(page);
  if (phase === 'choose') await selectImportTarget(page, row);
  await waitForImportedAccount(page, ui);
  await renameImportedAccount(page, row.accountName);
  await searchImportedAccount(page, row.accountName, row.address1);
  const addressResult = evaluateCopiedValue(await copyAddress(page, row.accountName), row.address1);
  const addressOk = report(`${row.network} ${row.path} address`, addressResult);
  const lines = [checkLine('地址', addressResult)];
  if (!addressOk) return { ok: false, detail: lines.join('；') };
  if (row.pub !== 'N/A') {
    const pubResult = evaluateCopiedValue(await exportPublicKey(page, row.accountName, row), row.pub, sameKey);
    const pubOk = report(`${row.network} ${row.path} public`, pubResult);
    lines.push(checkLine('公钥', pubResult));
    if (!pubOk) return { ok: false, detail: lines.join('；') };
  }
  const privResult = evaluateCopiedValue(await exportPrivateKey(page, row.accountName), row.priv, sameKey);
  const privOk = report(`${row.network} ${row.path} private`, privResult);
  lines.push(checkLine('私钥', privResult));
  return { ok: privOk, detail: lines.join('；') };
}

export async function importPrivateRow(page, row) {
  try {
    const outcome = await importOne(page, row);
    return {
      status: outcome.ok ? 'passed' : 'failed',
      detail: outcome.detail,
    };
  } catch (error) {
    await escapeToHome(page).catch(() => {});
    if (String(error.message).startsWith('network not offered')) {
      console.log('SKIP', row.sourceLabel, row.network, row.path, error.message);
      return { status: 'skipped', detail: error.message };
    }
    console.log('FAIL', row.sourceLabel, row.network, row.path, error.message);
    return { status: 'failed', detail: error.message };
  }
}

function printPlan(plan) {
  console.log(`main ${plan.mainLabel}`);
  console.log(`fallback ${plan.fallbackLabel || 'none'}`);
  console.log(`rows ${plan.rows.length}`);
  for (const row of plan.rows) console.log(`${row.sourceLabel} | ${row.network} | ${row.path} | ${row.accountName}`);
}

const invokedDirectly = process.argv[1]?.endsWith('07-replay-priv-import.mjs');
if (invokedDirectly) {
const argv = process.argv.slice(2);
if (argv[0] === 'plan') {
  printPlan(buildImportPlan(/^\d+$/.test(argv[1] || '') ? argv[1] : undefined, /^\d+$/.test(argv[2] || '') ? argv[2] : undefined));
  process.exit(0);
}

const single = argv[0] === 'one';
const plan = single
  ? buildImportPlan(argv[2] || '15', argv[3] || '24')
  : buildImportPlan(
    /^\d+$/.test(argv[0] || '') ? argv[0] : process.env.MNEMONIC_CHECK_SAMPLE,
    /^\d+$/.test(argv[1] || '') ? argv[1] : process.env.MNEMONIC_CHECK_FALLBACK_SAMPLE,
  );
const rows = single
  ? plan.rows.filter((row) => row.network === argv[1] && (!argv[4] || row.path === argv[4]))
  : plan.rows;
printPlan({ ...plan, rows });
if (!rows.length) throw new Error(single ? `no row ${argv[1] || ''}` : 'no rows selected');

const { page } = await connectPage();
let failed = 0;
for (const row of rows) {
  const result = await importPrivateRow(page, row);
  if (result.status === 'failed') failed += 1;
}
console.log(`done main=${plan.mainLabel} fallback=${plan.fallbackLabel || 'none'} rows=${rows.length} failed=${failed}`);
process.exit(failed ? 1 : 0);
}
