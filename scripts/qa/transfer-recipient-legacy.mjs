// Isolated decisions on synthetic preview readings. No transfer factory,
// app session, signer or network. These probes do not validate address syntax.
import { JSDOM } from 'jsdom';
import { readCosmosPreview } from '../../src/tests/desktop/transfer/cosmos/preview-ui.mjs';
import { verifyReceipt } from '../../src/tests/shared/transfer/generative/receipt.mjs';
import { checkPreview, legacyCases } from './transfer-legacy-probe.mjs';
import { profiles } from './transfer-profiles.mjs';

async function decision(read) {
  try {
    await read();
    return {status:'passed', reason:''};
  } catch (error) {
    // An invalid harness or dependency error must not count as a detection.
    if (error.name !== 'Error' && error.name !== 'AssertionError') throw error;
    return {status:error.blocked ? 'blocked' : 'failed', reason:error.message};
  }
}

// Exercise the existing passive DOM reader with an isolated, visible
// TxConfirmation fixture. Assign values as text, preserving literal Memo.
async function cosmos(expected, actual) {
  const {window} = new JSDOM(`
    <section data-testid="APP-Modal-Screen">
      <div data-testid="tx-confirmation-body">
        <div data-testid="transfer-tx-amount"><img src="data:,atom">-0.000001 ATOM</div>
        <div data-testid="transfer-tx-action">
          <div><span>From</span><div><span id="from"></span></div></div>
          <div><span>To</span><div><span id="to"></span></div></div>
          <div><span>Network</span><span>Cosmos</span></div>
        </div>
        <div id="note"><span>Memo</span><span id="memo"></span></div>
      </div>
      <div data-testid="send-fee-container">0.001 ATOM</div>
      <button data-testid="send-confirm-button">Confirm</button>
    </section>`, {runScripts:'outside-only'});
  try {
    window.Element.prototype.getBoundingClientRect = () => ({width:50,height:20,right:50,bottom:20});
    const field = id => window.document.getElementById(id);
    field('from').textContent = actual.from;
    field('to').textContent = actual.to ?? '';
    if (actual.memo) field('memo').textContent = actual.memo;
    else field('note').remove();
    const page = {evaluate: async fn => window.eval('(' + fn.toString() + ')')()};
    await readCosmosPreview(page, {
      token:'ATOM', network:'Cosmos', recipientAddress:expected.to, senderAddress:expected.from,
      timeout:0, proof:{icon:'data:,atom', memo:expected.memo},
    });
  } finally {
    window.close();
  }
}

// The software wallet helper reads an aggregate string. Its caller rejects
// on a thrown mismatch. The six-row pilot checks the dedicated fields instead.
export async function probeLegacyRecipient({chain, expected, actual}) {
  if (!['cosmos','evm','tron'].includes(chain) || !expected?.to || !actual)
    throw new TypeError('Expected a chain, synthetic recipient reference and preview reading');
  const from = expected.from ?? (chain === 'cosmos' ? 'cosmos1' + 'q'.repeat(38) : 'fixture-sender');
  const ref = {...expected, from};
  const row = {from, ...actual};
  if (chain === 'cosmos') {
    return {ordinary:null, controlled:await decision(() => cosmos(ref, row))};
  }
  if (expected.memo) throw new TypeError('EVM and Tron fixtures have no Memo input');
  const id = chain === 'evm' ? 'EVM-001' : 'TRON-002';
  const tc = legacyCases[id];
  const t = profiles.find(p => p.id === id);
  const allText = [tc.network, 'Send', '-' + tc.amount, tc.token, 'From', row.from, 'To', row.to,
    'Fee', t.fee, t.feeToken, row.memo].join(' ');
  const page = {evaluate: async () => ({allText:allText.slice(0,3000), visibleTexts:[]})};
  const ordinary = await decision(() => checkPreview(page, {...tc, recipientAddress:ref.to}));
  const controlled = await decision(() => verifyReceipt(
    {...t, from:row.from, to:row.to, memo:row.memo}, {...t, from, to:ref.to, memo:ref.memo}));
  return {ordinary, controlled};
}
