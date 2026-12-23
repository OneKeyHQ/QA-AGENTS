// Offline fixtures, never defaults for a wallet. Values in snapshot/quote
// are integer strings, in each asset's own units. Prices are synthetic USD.
const juno = { network:'Juno', key:'juno', token:'JUNO', decimals:6, policy:'reserve',
  numerator:'3', denominator:'2', parts:{fee:'1001'}, balance:'2000000', price:'2' };
const bnb = { network:'BNB Chain', key:'56', token:'BNB', decimals:18, policy:'gas',
  parts:{gasLimit:'21000',gasPrice:'1000000000'}, price:'600' };
const polygon = { network:'Polygon', key:'137', token:'POL', decimals:18, policy:'cap',
  parts:{gasLimit:'21000',base:'30000000000',tip:'2000000000'}, price:'1' };
const optimism = { network:'Optimism', key:'10', token:'ETH', decimals:18, policy:'split',
  parts:{l1:'12000000000000',l2:'3000000000000'}, price:'3200' };
const base = { network:'Base', key:'8453', token:'ETH', decimals:18, policy:'split',
  parts:{l1:'4000000000000',l2:'2000000000000'}, price:'3200' };
const arbitrum = { network:'Arbitrum', key:'42161', token:'ETH', decimals:18, policy:'inclusive',
  parts:{total:'9000000000000',l1:'3000000000000'}, price:'3200' };
const tron = { network:'Tron', key:'tron', token:'TRX', decimals:6, policy:'resource',
  parts:{bandwidth:'280',covered:'180',unitPrice:'1000',activated:true,activation:'1000000'},
  balance:'20000000', price:'1' };

function profile(id, {key,parts,balance='1000000000000000000',...chain}, {peer,contract}={}) {
  const networkId = 'fixture:' + key;
  const native = networkId + '/native';
  const quote = Object.freeze({version:1,to:'fixture-A',...parts,...contract?.parts});
  const fixed = Object.freeze({balance:contract ? '12345678' : balance, gas:balance, quote});
  return Object.freeze({
    ...chain,id,networkId,from:'fixture-sender',source:'synthetic',scenarioVersion:1,
    ruleVersion:'max-' + key + '-v1',step:'1',amount:'Max',type:'preview',
    assetId:contract ? networkId + '/contract/' + contract.token : native,
    feeAssetId:native,feeToken:chain.token,feeDecimals:chain.decimals,
    feeMode:contract ? 'separate' : 'native',fixed,
    ...(peer && {peer}), ...(contract && {token:contract.token,decimals:contract.decimals,price:'1'}),
  });
}

const usdc = {token:'USDC',decimals:6};
export const maxProfiles = Object.freeze([
  profile('COSMOS-L31', juno),
  profile('EVM-002', bnb),
  profile('EVM-008', polygon),
  profile('EVM-010', polygon, {peer:'EVM-014',contract:{...usdc,parts:{gasLimit:'65000'}}}),
  profile('EVM-011', optimism, {peer:'EVM-013'}),
  profile('EVM-013', base, {peer:'EVM-011'}),
  profile('EVM-014', base, {peer:'EVM-010',contract:{...usdc,parts:{l2:'6500000000000'}}}),
  profile('EVM-015', arbitrum),
  profile('TRON-004', tron),
]);
