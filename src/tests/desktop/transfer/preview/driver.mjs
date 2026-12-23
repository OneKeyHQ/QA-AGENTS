// Desktop, single-network, ordinary transfers only. Reuse the guarded Cosmos
// interactions and home audit; no wallet selector or transaction actions.
import {setTimeout as delay} from 'node:timers/promises';
import {toUnits, blocked} from '../../../shared/transfer/generative/amounts.mjs';
import {requireSample, verify} from '../../../shared/transfer/generative/model.mjs';
import {normalizeRecipient} from '../../../shared/transfer/generative/recipient.mjs';
import {createHomeAudit} from '../cosmos/preview-audit.mjs';
import {createFields} from '../cosmos/preview-fields.mjs';
import {createPreviewUI} from '../cosmos/preview-ui.mjs';

const options={timeout:1200};

// The segmented control is optional. SendAmountInput renders a border on
// the active segment and a help action on the private route. Never toggle it.
function publicOnly() {
  const shown=selector=>[...document.querySelectorAll(selector)].filter(el=>
    el.getBoundingClientRect().width && !el.closest('[hidden],[aria-hidden="true"]'));
  const unexpected=['private-send-','sig-confirm-similar-address-','sig-confirm-msg-',
    'sig-confirm-batch-','sig-confirm-approve-','sig-confirm-task-queue','sig-confirm-dapp-site-mark',
    'sig-confirm-fee-sponsored-','address-input-cex-deposit-warning'];
  if (shown(unexpected.map(id=>'[data-testid^="'+id+'"]').join(',')).length) return false;
  const modes=shown('[data-testid^="send-mode-"]');
  if (modes.length && (modes.length!==2 || !['public','private'].every(mode=>{
    const button=modes.find(el=>el.dataset.testid==='send-mode-'+mode);
    return button && getComputedStyle(button).borderTopWidth===(mode==='public'?'1px':'0px');
  }))) return false;
  return shown('[data-testid="send-hex-data-input"],[data-testid="send-memo-textarea"],[data-testid="send-note-textarea"]')
    .every(el=>(el.matches('input,textarea')?el:el.querySelector('input,textarea'))?.value==='');
}

function bind(t,stop) {
  const {networkId,contract}=t;
  const chain=networkId.split('--')[0];
  const normalize=value=>typeof value==='string' && value.startsWith(chain==='evm'?'0x':'T')
    ? normalizeRecipient({chain},value) : null;
  const from=normalize(t.from), to=normalize(t.to);
  requireSample(from && to && from!==to,'缺少获准的两组不同账户地址');
  requireSample(t.icon && /^(evm--(56|137|10|42161)|tron--0x2b6653dc)$/.test(networkId) &&
    (contract==='' || chain==='evm' && /^0x[0-9a-f]{40}$/.test(contract)) &&
    t.assetId===networkId+(contract?'/contract/'+contract:'/native') &&
    t.feeAssetId===networkId+'/native' && t.feeMode===(contract?'separate':'native') &&
    (contract?t.token!==t.feeToken:t.token===t.feeToken && t.decimals===t.feeDecimals),
  '缺少本批可核对的资产、合约或费用身份');
  async function until(guard,probe,message) {
    const end=Date.now()+4000;
    do {
      await guard();
      if (await probe()) return;
      await delay(80);
    } while (Date.now()<end);
    throw blocked(message);
  }
  async function filterAsset(modal,row,guard) {
    if (!contract) return;
    // Send matches a full contract. Require an empty intermediate result
    // so a stale, unfiltered ticker cannot be selected during debounce.
    const search=modal.locator('input[placeholder="Search symbol or contract address"]:visible,'+
      'input[placeholder="搜索代币符号或合约地址"]:visible,input[placeholder="搜尋代幣符號或合約地址"]:visible');
    const rows=modal.locator('[data-testid^="asset-selector-token-item-"]:visible');
    await until(guard,async()=>await search.count()===1 && await rows.count(),'无法核对单网络币种搜索框');
    requireSample(await search.inputValue(options)==='','币种选择页已有搜索条件');
    for (const term of [contract.slice(0,-1),contract]) {
      await guard();
      stop();
      await search.fill(term,options);
      await until(guard,async()=>await search.inputValue(options)===term &&
        (term===contract ? await rows.count()===1 && await row.count()===1 : !await rows.count()),
      '无法按完整合约唯一定位目标资产');
    }
  }
  // Quick-select may skip the address step. Enter only the matched account's
  // full address and check the readback before allowing Next.
  async function enterRecipient(form,address,guard) {
    const field=form.locator(':is(input,textarea)[data-testid="send-recipient-input"]:visible,'+
      '[data-testid="send-recipient-input"] :is(input,textarea):visible');
    await guard();
    requireSample(await field.count()===1 && await field.inputValue(options)==='' &&
      await field.isEditable(options),'收款地址已有输入或不可编辑');
    await guard();
    stop();
    await field.fill(address,options);
    await guard();
    verify(normalize(await field.inputValue(options))===to,'选中的收款地址不符');
  }
  function assertPair(sender,recipient) {
    verify(normalize(sender)===from && normalize(recipient)===to,'收付地址与获准账户不符');
  }
  return {networkId,filterAsset,enterRecipient,assertPair};
}

export function createDesktopPreviewDriver(page,t,stop=()=>{}) {
  const {network,token,feeToken,assetId,decimals,feeDecimals,accounts}=t;
  const units=value=>toUnits(value,decimals);
  const fees=value=>toUnits(value,feeDecimals);
  const balance=units(t.available), gas=fees(t.gas), fee=fees(t.fee);
  const binding=bind(t,stop);
  requireSample(fee>0n || t.allowZeroFee===true && token==='TRX' && t.networkId==='tron--0x2b6653dc',
    '零费用缺少独立核实的 TRX 规则');
  async function check() {
    await audit.check();
    requireSample(await page.evaluate(publicOnly),'检测到私密转账、额外数据或未知模式，停止预览');
  }
  const ui=createPreviewUI(page,accounts,stop,{network,token,feeToken,check},binding);
  const audit=createHomeAudit(page,{guard:ui.guard,stop,token,network,accountName:accounts.primary.accountName,
    feeToken,decimals,feeDecimals},binding.networkId);
  const fields=createFields(page,{guard:ui.guard,stop,precision:decimals});
  let state='idle';
  async function open() {
    const {balances}=await audit.begin();
    state='open';
    requireSample(units(balances[token])===balance && fees(balances[feeToken])===gas,
      '首页余额与独立基线不符或显示精度不足');
    const available=await ui.open({fresh:true,proof:{icon:t.icon}});
    requireSample(units(available)===balance,'发送页可用余额与独立基线不符');
    return {balance,gas};
  }
  async function checkAmount(expected) {
    await ui.guard();
    const amount=page.locator('input[data-testid="send-amount-input"]:visible,[data-testid="send-amount-input"] input:visible');
    requireSample(await amount.count()===1,'无法核实当前金额输入');
    verify(units(await amount.inputValue(options))===units(expected),'编辑页金额发生变化');
  }
  async function observe({input},op='preview') {
    requireSample(op==='preview' && units(input)>0n && units(input)+(t.contract?0n:fee)<=balance && gas>=fee,
      '本次输入或余额不足以支持普通预览');
    await checkAmount(input);
    const receipt=await ui.showPreview();
    await ui.guard();
    verify(units(receipt.amount)===units(input),'预览转出金额不符');
    // The current EVM fee editor disappears when the service pays the fee.
    // Tron does not expose fee tiers.
    requireSample(t.chain==='tron' || receipt.level,'无法确认本次 EVM 自付网络费用');
    requireSample(fees(receipt.fee)===fee,'网络费用与本批独立报价不符');
    return false;
  }
  async function finish(cleanup=false) {
    requireSample(state==='open','没有本次打开的预览');
    state='closing';
    if (cleanup) await ui.restore();
    else await ui.cancel();
    await audit.end();
    await fields.clean();
    state='idle';
  }
  return {token,assetId,decimals,step:BigInt(t.step),open,observe,
    enter:fields.enter,negative:fields.negative,reject:(text,kind)=>fields.reject(kind,text),
    fiat:text=>fields.fiat(text,{...t.fiat,token}),
    async back(input) { await ui.back(); await checkAmount(input); },
    cancel:()=>finish(),
    async close() {
      try {
        stop();
        requireSample(state!=='closing','取消或首页复核未完成，停止操作');
        if (state==='open') await finish(true);
        await ui.home();
      } finally { await audit.close(); }
    },
  };
}
