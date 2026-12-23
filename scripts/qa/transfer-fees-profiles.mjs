// Local policy fixtures, never a price feed or a wallet configuration.
// Transfer amounts and fee balances are decimal strings. Each resource's
// rate is in fee base units per unit of the resource.
import { encodeRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';

const bnb = {chain:'evm',network:'BNB Chain',key:'56',feeToken:'BNB',feeDecimals:18,
  decimals:18,step:'1',quote:{baseFee:'0.00015'}};
const tron = {chain:'tron',network:'Tron',key:'tron',feeToken:'TRX',feeDecimals:6,
  decimals:6,step:'1',quote:{
    energy:Object.freeze({required:'30000',available:'28000',rate:'100'}),
    bandwidth:Object.freeze({required:'320',available:'200',rate:'1000'}),
  }};

function profile(id,{key,quote,...chain},token,amount,rule) {
  const networkId = 'fixture:'+key;
  const address = octet=>encodeRecipient(chain,new Uint8Array(20).fill(octet));
  const fixed = Object.freeze({
    from:address(0x43),to:address(0xb7),day:'D1',used:0,value:amount,
    balance:'10',gas:'10',quote:Object.freeze({version:1,...quote}),
  });
  return Object.freeze({
    ...chain,...rule,id,token,networkId,assetId:networkId+'/contract/'+token,
    feeAssetId:networkId+'/native',amount,type:'preview',fixed,
    source:'synthetic',ruleVersion:'fees-'+key+'-v1',scenarioVersion:1,
  });
}

export const feeProfiles = Object.freeze([
  profile('EVM-005',bnb,'USD1','0.000001',{policy:'always',peer:'EVM-006'}),
  profile('EVM-006',bnb,'USDT','0.1',{policy:'quota',threshold:'0.1',limit:2,peer:'EVM-005'}),
  profile('TRON-001',tron,'USDT','0.0002',{policy:'resources'}),
]);
