// A self-contained, read-only page.evaluate callback for the SignatureConfirm
// route. Use only rendered rows, never input state, React internals or storage.
export function signatureSnapshot() {
  const visible = el => {
    if (!el || el.closest('[hidden],[aria-hidden="true"]')) return false;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 &&
      style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  };
  const all = (root,selector) => [...root.querySelectorAll(selector)].filter(visible);
  const only = items => items.length === 1 ? items[0] : null;
  const id = (root,name) => root && only(all(root,'[data-testid="'+name+'"]'));
  const raw = node => node?.innerText ?? node?.textContent ?? '';
  const text = node => raw(node).replace(/\s+/g,' ').trim();
  const children = node => node ? [...node.children].filter(visible) : [];
  const modals = all(document,'[data-testid="APP-Modal-Screen"]');
  if (modals.length > 1 || all(document,[
    'input[type=password]','[role=alertdialog]','[role=dialog]',
    '[data-testid="password-input"]','[data-testid="verifying-password"]',
    '[data-testid="dialog-confirm-btn"]','[data-testid="dialog-header-close"]',
    '[data-testid="dialog-bounded-close"]','[data-testid="sig-confirm-tx-risk-checkbox"]',
    '[data-testid="sig-confirm-similar-address-dialog"]',
  ].join(',')).length) return {unsafe:true};

  const modal = only(modals);
  const body = id(modal,'tx-confirmation-body');
  const details = id(body,'sig-confirm-tx-details');
  const actions = id(modal,'sig-confirm-tx-actions');
  const confirm = id(actions,'page-footer-confirm');
  if (!details || !confirm || !/^(确认|確認|Confirm)$/i.test(text(confirm))) return null;

  // ServiceSignatureConfirm.buildDecodedTxs and shared/utils/txActionUtils
  // prepend Network and Account address. Address.tsx places local badges in
  // the third child, separate from the full, sometimes highlighted address.
  const rows = children(details);
  const row = regex => only(rows.filter(r => visible(r.children[0]) && regex.test(text(r.children[0]))));
  const sender = row(/^(账户地址|帳戶地址|Account address|从|從|From)$/i);
  const recipient = row(/^(至|到|To)$/i);
  const networkRow = row(/^(网络|網路|網絡|Network)$/i);
  const asset = row(/^(资产|資產|Asset)$/i);
  if (![sender,recipient,networkRow,asset].every(r=>visible(r?.children[1]))) return null;
  const address = r => {
    const value = r.children[1].children[0];
    return visible(value) ? text(value) : '';
  };
  const labels = r => visible(r.children[2])
    ? children(r.children[2]).map(text).filter(Boolean) : [];
  const network = networkRow.children[1].lastElementChild;
  if (!visible(network)) return null;

  // Assets.tsx wraps a single token in two extra stacks when local display
  // components are grouped. A second transfer cannot be ignored.
  let item = asset.children[1];
  if (children(item).length === 1) item = only(children(only(children(item))));
  const parts = children(item);
  if (parts.length !== 2) return null;
  const quantity = parts[1].firstElementChild?.firstElementChild;
  if (!visible(quantity)) return null;
  const values = children(quantity).map(text);
  if (values.length !== 3 || !/^[+\-−]$/.test(values[0]) ||
      !/^\d+(?:\.\d+)?$/.test(values[1]) || !/^[A-Za-z][A-Za-z0-9]{0,14}$/.test(values[2])) return null;

  // Token.tsx renders the network overlay as a sibling of the primary image.
  // React Native Web can expose the same source on img and its background.
  const primary = parts[0].firstElementChild;
  const icons = new Set();
  if (visible(primary)) {
    for (const el of [primary,...all(primary,'img,[role="img"],[style*="background-image"]')]) {
      const uri = el.currentSrc || el.src || getComputedStyle(el).backgroundImage?.match(/^url\(["']?(.+?)["']?\)$/)?.[1];
      if (uri) icons.add(uri);
    }
  }

  // ExtraInfoCosmos is a sibling of TxConfirmDetails, not a child. Reject
  // rendered markup; compare literal text without trimming or Unicode changes.
  const siblings = children(details.parentElement);
  const memos = siblings.filter(el => visible(el.children[0]) && text(el.children[0]) === 'Memo/Tag/Note');
  if (memos.length > 1) return null;
  const note = memos[0]?.children[1];
  if (memos.length && (!visible(note) || note.children.length || memos[0].children.length !== 2)) return null;

  // TxFeeInfo.tsx has no testID on its wrapper. The standard native fee is
  // the first text of the row immediately below the estimated fee header.
  // Sponsored, discounted and extra fee rows need separate evidence.
  const feeLabel = only(all(actions,'span').filter(el=>!el.children.length &&
    /^(预估网络费用|預估網路費用|Est\. network fee)$/i.test(text(el))));
  const header = feeLabel?.parentElement;
  const feeRows = children(header?.parentElement);
  if (feeRows.length !== 2 || feeRows[0] !== header) return null;
  const quote = feeRows[1].firstElementChild;
  const fee = text(quote);
  const symbol = /^\d+(?:\.\d+)?\s+([A-Za-z][A-Za-z0-9]{0,14})$/.exec(fee)?.[1];
  const quoteParts = children(feeRows[1]);
  if (!visible(quote) || !symbol || quoteParts.length > 2 ||
      (quoteParts[1] && !/^\(.*\)$/.test(text(quoteParts[1])))) return null;
  const level = id(header,'sig-confirm-fee-selector-trigger');

  // TxConfirmAlert precedes the details. A memo containing the same words
  // must never count as evidence that the current network fee is insufficient.
  const warnings = siblings.slice(0,siblings.indexOf(details))
    .map(node=>/(?:([A-Za-z0-9]+)\s*不足以支付[网網][络絡路][费費]用|Insufficient (\S+) for network fees)/i.exec(text(node)))
    .filter(Boolean);
  if (warnings.length > 1 || warnings.some(m=>(m[1] || m[2])!==symbol)) return null;
  return {
    disabled:confirm.matches(':disabled,[aria-disabled="true"]'),
    insufficient:warnings.length===1,
    amount:values[0]+values[1]+' '+values[2],
    icons:icons.size===1 ? [...icons] : [],
    from:address(sender),to:address(recipient),network:text(network),
    labels:{from:labels(sender),to:labels(recipient)},
    memo:note ? raw(note) : null,fee,level:text(level),
  };
}
