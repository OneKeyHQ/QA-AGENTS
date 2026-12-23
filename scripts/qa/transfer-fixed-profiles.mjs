// Display amounts and quotes are synthetic decimal strings. Only step and
// minimum are expressed in principal base units. No live asset resolution.
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';

function profile(id,network,key,token,amount,{prefix,memo='',decimals=6,feeToken=token,
  feeDecimals=decimals,fee='0.001',price='1',step='1',minimum=step,peer}={}) {
  const chain = prefix ? 'cosmos' : 'evm';
  const networkId = 'fixture:' + key, native = networkId + '/native';
  const same = feeToken === token;
  const address = b => encodeRecipient({chain,prefix},new Uint8Array(20).fill(b));
  return Object.freeze({
    id,network,networkId,chain,...(prefix && {prefix}),token,amount,decimals,memo,
    memoLimit:prefix ? 512 : 0,feeToken,feeDecimals,feeAssetId:native,
    assetId:same ? native : networkId + '/contract/' + token,
    feeMode:same ? 'native' : 'separate',from:address(0x43),to:address(0xb7),
    price,minimum,step,...(peer && {peer}),source:'synthetic',scenarioVersion:1,
    ruleVersion:'fixed-' + key + '-v1',type:amount === '0' ? 'invalid-amount' : 'preview',
    fixed:Object.freeze({balance:'10',gas:same ? '10' : '1',fee,version:1}),
  });
}

export const fixedProfiles = Object.freeze([
  profile('COSMOS-L32','Osmosis','osmosis-1','OSMO','0.01',{prefix:'osmo',memo:'onekey'}),
  profile('COSMOS-L34','Secret Network','secret-4','SCRT','0.0001',{prefix:'secret',fee:'0.0008'}),
  profile('COSMOS-L35','Celestia','celestia','TIA','0.0002',{prefix:'celestia',price:'5'}),
  // The original chapter expects same-asset display units. Do not infer a
  // production fee symbol from the synthetic BABY quote (preset feeMeta UBBN).
  profile('COSMOS-L36','Babylon Genesis','bbn-1','BABY','1',{prefix:'bbn',memo:'👌'}),
  profile('EVM-009','Polygon','137','USDC','0.000001',{
    feeToken:'POL',feeDecimals:18,fee:'0.00208',peer:'base-usdc'}),
  profile('EVM-012','Optimism','10','OP','0',{
    decimals:18,feeToken:'ETH',fee:'0.000015',price:'2'}),
  profile('EVM-016','Arbitrum','42161','ARB','0.0001',{
    decimals:18,feeToken:'ETH',fee:'0.000009',peer:'EVM-012'}),
]);

// Base is a second selection within the Polygon trace, never a new case.
const base = profile('base-usdc','Base','8453','USDC','0.000001',{
  feeToken:'ETH',feeDecimals:18,fee:'0.0000105'});
export const peerFor = t => t.peer === base.id ? base : fixedProfiles.find(p=>p.id === t.peer);
