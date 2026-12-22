// Passed to locator.evaluate as source. All ownership and state reads are local
// to the committed rendered row. Keep this function independent of Node APIs.
export function projectSearchRows(root, { rowSelector, resolve, resolveSource }) {
  const current = resolve ?? Function('return (' + resolveSource + ')')();
  const visible = el => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const allHosts=[...root.querySelectorAll(rowSelector)];
  const domIndices=new Map(allHosts.map((el,index)=>[el,index]));
  const rowHosts = allHosts.filter(visible);
  const fibers = new WeakMap();
  function owner(el) {
    if (!fibers.has(el)) {
      const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
      fibers.set(el, key ? current(el[key]) : null);
    }
    return fibers.get(el);
  }
  function pick(source, keys) {
    const values = {};
    for (const key of keys) {
      const value = source[key];
      if (['string', 'number', 'boolean'].includes(typeof value) || value === null) values[key] = value;
    }
    return values;
  }
  const itemFields = ['id', 'stockId', 'listingId', 'symbol', 'name', 'title', 'summary', 'url', 'dappId',
    'assetId', 'isNative', 'networkId', 'network', 'address', 'contractAddress', 'price', 'logo', 'logoUrl',
    'logoURI', 'midPx', 'maxLeverage', 'assetType', 'subtitle', 'settingRoute', 'settingsTab',
    'coingeckoId', 'sectionName', 'isSearchedByAccountName'];
  const allowedTypes = new Set(['Address', 'MarketToken', 'V2MarketToken', 'MarketStock', 'AccountAssets',
    'Dapp', 'Perp', 'Settings', 'HelpCenter']);
  function projectPayload(item) {
    const payload = item.payload;
    const out = pick(payload, itemFields);
    if (payload.network && typeof payload.network === 'object') out.network = pick(payload.network, ['id', 'name', 'shortname']);
    for (const field of ['account', 'indexedAccount', 'wallet']) {
      if (payload[field]) out[field] = pick(payload[field], ['id', 'name', 'address']);
    }
    if (payload.accountInfo) out.accountInfo = pick(payload.accountInfo, ['accountId', 'formattedName', 'accountName']);
    if (payload.addressInfo) out.addressInfo = pick(payload.addressInfo, ['displayAddress']);
    if (payload.token) out.token = pick(payload.token, ['networkId', 'accountId', 'address', 'symbol', 'name', 'logoURI', 'isNative']);
    if (payload.tokenFiat) out.tokenFiat = pick(payload.tokenFiat, ['price', 'value', 'fiatValue']);
    return { type: item.type, payload: out };
  }

  // The token table receives converted Market tokens; Universal Search keeps
  // the original search object in itemByTokenId. Its All tab holds that map
  // in a memo; its Tokens tab passes the very same map as a component prop.
  const ownerMaps = new WeakMap();
  function findTokenMap(start) {
    if (!start) return undefined;
    if (ownerMaps.has(start)) return ownerMaps.get(start);
    let map = start.memoizedProps?.itemByTokenId;
    for (let h = start.memoizedState; !map && h; h = h.next) {
      const memo = h.memoizedState;
      if (Array.isArray(memo)) map = memo[0]?.itemByTokenId;
    }
    if (!(map instanceof Map)) map = findTokenMap(start.return);
    ownerMaps.set(start, map);
    return map;
  }
  function readItem(el) {
    const domId = el.dataset.testid ?? '';
    for (let f = owner(el); f; f = f.return) {
      const item = f.memoizedProps?.item;
      if (item?.payload && allowedTypes.has(item.type)) return projectPayload(item);
      if (domId.startsWith('market-stock-selector-row-') && item?.stockId && domId === 'market-stock-selector-row-' + item.stockId) {
        return projectPayload({ type: 'MarketStock', payload: item });
      }
      if (domId.startsWith('market-token-row-') && item?.id && typeof item.symbol === 'string' && domId === 'market-token-row-' + item.symbol) {
        const raw = findTokenMap(f)?.get(item.id);
        if (raw?.type !== 'V2MarketToken' || raw.payload?.symbol !== item.symbol) {
          throw Error('Missing canonical token search item in committed row lookup');
        }
        return projectPayload(raw);
      }
    }
    if (/^market-(?:token-row|stock-selector-row)-/.test(domId)) throw Error('Missing committed market row identity');
    return undefined;
  }
  function nameOf(f) {
    const type = f.type;
    return type?.displayName ?? type?.type?.displayName ?? type?.name ?? type?.type?.name;
  }
  function hasOwner(el, end, match) {
    for (let f = owner(el); f && f !== end; f = f.return) if (match(f)) return true;
    return false;
  }
  function rowFields(el, type) {
    const end = owner(el);
    // Marked cells are the fast path. Production builds may inline/replace a
    // component's DOM annotation, so also locate its owned visible leaf text.
    const marked = s => [...el.querySelectorAll(s)].find(visible);
    let leaves;
    const firstLeaf = match => {
      leaves ??= [...el.querySelectorAll('span,div')].filter(node => !node.children.length && node.innerText?.trim() && visible(node));
      return leaves.find(node => hasOwner(node, end, match))?.innerText;
    };
    const formatted = format => firstLeaf(f => f.memoizedProps?.formatter === format);
    let priceText, balanceText, valueText;
    if (type === 'MarketStock' || type === 'V2MarketToken' || type === 'MarketToken' || type === 'Perp') {
      const combined = marked('[data-sentry-component="SelectorPriceChangeCell"]');
      if (combined) priceText = [...combined.children].find(visible)?.innerText;
      priceText ??= firstLeaf(f => nameOf(f) === 'SelectorPriceChangeCell');
      priceText ??= firstLeaf(f => nameOf(f) === 'Column' && f.memoizedProps?.name === 'price');
      priceText ??= marked('[data-sentry-component="BaseMarketTokenPrice"],[data-sentry-component="MarketTokenPrice"]')?.innerText;
      priceText ??= formatted('price');
    } else if (type === 'AccountAssets') {
      balanceText = formatted('balance');
      valueText = formatted('value');
    } else if (type === 'Address') {
      valueText = marked('[data-sentry-component="AccountValueWithSpotlight"]')?.innerText;
      valueText ??= firstLeaf(f => nameOf(f) === 'AccountValueWithSpotlight');
    }
    let priceNumericText=priceText;
    for(const node of el.querySelectorAll('[data-sentry-component="NumberSizeableText"]')){
      if(!visible(node)||node.innerText.trim()!==priceText?.trim())continue;
      const leaves=[...node.querySelectorAll('span')].filter(n=>!n.children.length&&visible(n));
      for(let i=1;i<leaves.length-1;i++){
        const before=leaves.slice(0,i).map(n=>n.innerText).join(''),countText=leaves[i].innerText,after=leaves.slice(i+1).map(n=>n.innerText).join('');
        const style=node.ownerDocument.defaultView.getComputedStyle;
        if(/0\.0$/.test(before)&&/^\d{1,2}$/.test(countText)&&Number(countText)>0&&Number(countText)<=64&&/^\d+$/.test(after)&&parseFloat(style(leaves[i]).fontSize)<parseFloat(style(leaves[i-1]).fontSize)){
          priceNumericText=before.replace(/0\.0$/,'0.'+'0'.repeat(Number(countText)))+after;break;
        }
      }
    }
    return { priceText, priceNumericText, balanceText, valueText };
  }
  const occurrences = new Map();
  const rows = [];
  for (const [index, el] of rowHosts.entries()) {
    const domId = el.dataset.testid;
    const domOccurrence = occurrences.get(domId) ?? 0;
    occurrences.set(domId, domOccurrence + 1);
    const item = readItem(el);
    if (!item) continue;
    rows.push({
      item, index, domIndex:domIndices.get(el), bindingKey:JSON.stringify([item.type,...['id','stockId','listingId','assetId','symbol','networkId','network','address','contractAddress','name','dappId','url','settingRoute','settingsTab','sectionName'].map(k=>item.payload[k]),item.payload.account?.id,item.payload.indexedAccount?.id,item.payload.token?.networkId,item.payload.token?.address]), domId, domOccurrence, text: el.innerText, ...rowFields(el, item.type),
      hasBadge: [...el.querySelectorAll('[data-sentry-component*="Badge"]')].some(visible),
      hasImage: [...el.querySelectorAll('img,[role="img"]:not(svg),[data-sentry-component*="Avatar"],[data-sentry-component="Token"],[data-sentry-component="ImageV2"],[data-sentry-component="Image"],[data-sentry-component="DAppIcon"]')].some(visible),
    });
  }
  // A ListItem host can also have a nested instrumented result host. Only
  // collapse containment; sibling rows with the same identity stay distinct.
  const matches = new Map(rows.map(row => [rowHosts[row.index], row]));
  const wrappers = new Set(); // Keep the actionable outer row and its icon/cells.
  for (const [el, child] of matches) {
    for (let parent = el.parentElement; parent && parent !== root; parent = parent.parentElement) {
      const outer = matches.get(parent);
      if (outer && outer.item.type === child.item.type && JSON.stringify(outer.item.payload) === JSON.stringify(child.item.payload)) wrappers.add(child);
    }
  }
  return rows.filter(row => !wrappers.has(row));
}
