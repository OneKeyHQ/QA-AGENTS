import fc from 'fast-check';
import { chapters } from '../../src/tests/desktop/transfer/cosmos/preview-chapters.mjs';
import { memoPlan } from '../../src/tests/desktop/transfer/cosmos/preview-memo-model.mjs';
import { checksumEvm, encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { profiles } from './transfer-profiles.mjs';

// The IDs are references into existing examples, never executable transfer IDs.
const cosmos = chapters.flatMap(c => c.rows).filter(r => [27,28,33,66,67,71].includes(r.line));
function cosmosProfile({network, token, line, memo = '', amount}) {
  const prefix = {Akash:'akash', Cosmos:'cosmos', Osmosis:'osmo'}[network];
  const networkId = 'fixture:' + prefix;
  const feeToken = prefix === 'osmo' ? 'OSMO' : token;
  return {id:'COSMOS-L' + line, network, networkId, prefix, token, chain:'cosmos', memo,
    amount, available:'10', decimals:6, fee:'0.001', feeDecimals:6, feeToken,
    assetId:networkId + '/' + token, feeAssetId:networkId + '/' + feeToken};
}
const filled = octet => new Uint8Array(20).fill(octet);
export const recipientProfiles = Object.freeze([
  ...cosmos.map(cosmosProfile),
  ...profiles.map(t => ({...t, chain:t.network === 'Tron' ? 'tron' : 'evm', memo:''})),
].map(t => Object.freeze({...t, from:encodeRecipient(t,filled(0x43)), to:encodeRecipient(t,filled(0xb7)),
  ruleVersion:'recipient-1', scenarioVersion:1, source:'synthetic',
  // The invalid-amount examples use an explicit positive correction only in
  // this recipient exercise. Their original negative cases still run separately.
  previewAmount:t.amount && t.amount !== '0' ? t.amount : '0.001',
})));

const open = {op:'open'}, back = {op:'back'}, cancel = {op:'cancel'}, preview = {op:'preview'};
const attempt = {op:'tryNext'}, erase = {op:'erase'};
const memo = (value,mode = 'type') => ({op:'memo', value, mode});
const address = (value,mode,kind,normalized = value) => ({op:'address', value, mode, kind, normalized});
const invalid = (value,kind,mode) => [address(value,mode,kind,null), attempt];
export function fixedRecipient(t) {
  return [open, address(t.to,'contact','fixed'), ...(t.memo ? [memo(t.memo)] : []), preview, cancel];
}

// Expectations are assigned by construction rather than by the form's parser.
function cases(t, bytes) {
  const a = encodeRecipient(t,bytes);
  const other = bytes.slice();
  other[10] ^= 1;
  const b = encodeRecipient(t,other);
  const hex = Buffer.from(bytes).toString('hex');
  if (t.chain === 'cosmos') {
    const wrong = encodeRecipient({...t,prefix:t.prefix === 'osmo' ? 'cosmos' : 'osmo'}, bytes);
    return {a,b, alias:address(a.toUpperCase(),'paste','uppercase'),
      bad:[[wrong,'other-prefix'],[encodeRecipient(t,bytes.slice(1)),'payload-19'],
        [a[0].toUpperCase()+a.slice(1),'mixed-case'],[changeEnd(a),'checksum']]};
  }
  if (t.chain === 'tron') {
    return {a,b, alias:address('41'+hex,'paste','alternate-hex',a),
      bad:[[changeEnd(a),'checksum'],['42'+hex,'other-prefix'],['0x'+hex,'other-chain'],
        [a.slice(0,9)+'0'+a.slice(10),'alphabet']]};
  }
  const checked = checksumEvm(hex);
  const foreign = encodeRecipient({chain:'tron'}, bytes);
  // Keep two letters of different case after flipping one checksummed letter.
  // A known mixed-case fixture also covers all-numeric generated tails.
  const known = checksumEvm('abcdefabcdefabcdefabcdefabcdefabcdefabcd');
  const swapped = known[2] === 'A' ? 'a' : 'A';
  return {a,b, alias:address(checked,'paste','checksum-case',a),
    bad:[['0x'+hex.slice(0,12)+'g'+hex.slice(13),'alphabet'],[foreign,'other-chain'],
      [known.slice(0,2)+swapped+known.slice(3),'checksum']]};
}
const changeEnd = s => s.slice(0,-1) + (s.endsWith('q') ? 'p' : 'q');

export function recipientPlans(t) {
  const hasMemo = t.chain === 'cosmos';
  const arbitrary = fc.record({
    payload:fc.uint8Array({minLength:20, maxLength:20}),
    flip:fc.boolean(), position:fc.integer({min:3,max:29}),
    digits:fc.integer({min:0,max:99999}), repeat:fc.boolean(),
    note:hasMemo ? memoPlan(28) : fc.constant(null),
    short:hasMemo ? memoPlan(66) : fc.constant(null),
  });
  function select(draw, round) {
    const bytes = draw.payload.slice();
    bytes.set([0xab,0xcd,0xef]);
    const {a,b,alias,bad} = cases(t,bytes);
    const typed = address(a,'type','A'), pasted = address(b,'paste','B');
    const contact = address(a,'contact','A');
    const mode = draw.flip ? 'paste' : 'type';
    if (round === 0) {
      const negatives = [
        [a.slice(0,-1),'short'], [a+'1','long'],
        [a.slice(0,draw.position)+'\u200b'+a.slice(draw.position),'invisible'],
        [a.slice(0,6)+'…'+a.slice(-4),'ellipsized'], ['','clear'], ...bad,
      ];
      if (draw.flip) negatives.reverse();
      const self = t.chain === 'tron' ? [address(t.from,'paste','self'), attempt] : [];
      return [open, typed, preview, back,
        ...negatives.flatMap(([v,k],i) => invalid(v,k,i % 2 ? 'type' : 'paste')), ...self,
        ...(t.chain === 'evm' ? [address(a.slice(2),mode,'raw-hex',a)] : []),
        alias, {op:'lookup'}, pasted, {op:'resolve'}, preview, back,
        ...(draw.repeat ? [typed] : []), contact, preview, cancel];
    }
    // A stale recipient result can also arrive in a newly opened form.
    const start = [open, contact, {op:'lookup'}, ...(hasMemo ? [memo('旧值')] : []),
      cancel, open, pasted, {op:'resolve'}];
    if (!hasMemo) return [...start, preview, back, ...invalid('','clear',mode),
      typed, preview, back, pasted, preview, cancel];
    const short = draw.short.expected, full = draw.note.expected;
    const numeric = String(draw.digits).padStart(5,'0');
    return [...start, memo(numeric,mode), preview, back,
      memo('é / e\u0301 / 文🚀','paste'), ...(draw.repeat ? [memo(' A & <B> ')] : []),
      memo(short), memo(short+'é','paste'), attempt, erase,
      memo(full,'paste'), preview, back, memo(full+'a'), attempt, erase,
      // 509 bytes plus a four-byte character. Erase a *whole* code point.
      memo('中'.repeat(169)+'é🚀','paste'), attempt, erase,
      // Fixing only one bad field must not enable the other invalid field.
      memo(full+'b'), attempt, ...invalid('','clear',mode), memo(''), attempt,
      pasted, preview, back,
      memo('改'+numeric), ...invalid('','clear',mode), typed, preview, cancel];
  }
  return {arbitrary,select};
}
