import { blocked, reserveUnits, toUnits, verifyPreview } from '../../../shared/transfer/cosmos/checks.mjs';
import { getConfiguredAccount } from '../../../helpers/accounts.mjs';
import { waitForAccountPair, readAvailableBalance, readCosmosPreview } from './preview-ui.mjs';

// The legacy picker accepts partial labels. Only the three guarded Desktop
// cases use the exact wallet/account pair shared with the preview module.
export async function selectVerifiedRecipient(page, strategy, lookup = getConfiguredAccount) {
  const from = lookup(strategy.sender);
  const to = lookup(strategy.recipient);
  if ([from,to].some(a => a.source !== 'runtime-config')) {
    throw blocked('须在 Dashboard 明确配置两个测试账户');
  }
  const form = page.locator('[data-testid="APP-Modal-Screen"]:visible [data-testid="send-recipient-amount-form"]:visible');
  const names = ({walletName,accountName}) => ({walletName,accountName});
  try {
    await form.locator('[data-testid="send-recipient-quick-account-tab"]:visible').click({timeout:3000});
    const configured = {primary:names(from),secondary:names(to)};
    const matches = await waitForAccountPair(form, configured);
    const [senderAddress] = matches.primary;
    const [address] = matches.secondary;
    if (matches.primary.length !== 1 || matches.secondary.length !== 1 || address === senderAddress ||
        ![senderAddress,address].every(a => /^[a-z0-9]+1[a-z0-9]{20,}$/.test(a))) {
      throw blocked('无法唯一核对两个钱包账户及其地址');
    }
    await form.locator('[data-testid="send-recipient-item-' + address + '"]:visible').click({timeout:3000});
    return {address,senderAddress,label:to.accountName};
  } catch (error) {
    if (error.blocked || error.message === '__STOP_REQUESTED__') throw error;
    throw blocked('未能安全选择目标账户');
  }
}

// Called on the editable amount page, before switching to the read-only receipt.
// Only the three Desktop scenarios covered by the pilot call this hook.
export async function preparePreviewCheck(page, { token, network, amount }, recipientAddress, senderAddress) {
  if (!recipientAddress || !senderAddress) throw blocked('未取得钱包内收付款账户完整地址');
  const decimals = token === 'CRO' ? 8 : 6;
  const balance = amount === 'Max' ? toUnits(await readAvailableBalance(page,token),decimals) : undefined;
  return async () => {
    const receipt = await readCosmosPreview(page,{token,network,recipientAddress,senderAddress});
    const reserve = amount === 'Max' ? reserveUnits(token,receipt.fee,decimals) : undefined;
    verifyPreview(receipt,{amount,balance,reserve,decimals});
    return network + ' / ' + token + '，转出 ' + receipt.amount + '，网络费 ' + receipt.fee + '，收款地址一致';
  };
}
