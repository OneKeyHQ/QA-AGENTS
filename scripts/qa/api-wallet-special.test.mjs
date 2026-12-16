import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS, NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';
import { specialCases, nftListCase } from '../../src/tests/api/modules/wallet-special.mjs';

export const displayName = '钱包域名、地址标签、只读估费与解析、NFT 列表';
const baseline = [20,21,22,23].map(n=>specialCases.find(tc=>tc.id==='API-WALLET-0'+n));
const [ens,badges,gas,parse] = baseline;
const {evm} = ACCOUNTS;
const address = '0x' + 'ab'.repeat(20);
const nft = nftListCase('API-WALLET-888','evm--1','Ethereum',address);
const verify = (tc,data,status='failed') => {
  const result = tc.check({code:0,data});
  assert.equal(result.status,status,tc.id + ' ' + result.reason);
  assert.doesNotMatch(result.reason,/private|0x[0-9a-f]{40}/i);
};

test('only two POSTs, each bound to the same unsigned zero-value self sample', () => {
  assert.deepEqual(specialCases.filter(c=>c.method!=='GET').map(c=>c.id),['API-WALLET-022','API-WALLET-023']);
  assert.deepEqual(baseline.map(c=>[c.id,c.method,c.path,c.sourceIds]),[
    ['API-WALLET-020','GET','/wallet/v1/account/resolve-name',[7211346,4333676]],
    ['API-WALLET-021','GET','/wallet/v1/account/badges',[]],
    ['API-WALLET-022','POST','/wallet/v1/account/estimate-fee',[4333665]],
    ['API-WALLET-023','POST','/wallet/v1/account/parse-transaction',[7590462,6916478]],
  ]);
  assert.deepEqual(ens.query,{networkId:'evm--1',name:'vitalik.eth'});
  assert.deepEqual(badges.query,{networkId:'evm--1',fromAddress:evm,toAddress:NETWORKS.ethereum.usdc});
  for (const tc of [gas,parse]) {
    assert.deepEqual(tc.query,{networkId:'evm--1',accountAddress:evm,
      encodedTx:{chainId:1,from:evm,to:evm,value:'0x0',data:'0x'}});
    assert.throws(()=>{tc.query.encodedTx.value='0x1';}, TypeError);
  }
  for (const tc of [...specialCases,nft]) {
    assert.equal(tc.module,'wallet');
    for (const body of [null,{code:0,data:null},{code:1,data:{}},{code:0,data:{networkId:'evm--56'}}]) {
      assert.equal(tc.check(body).status,'failed');
    }
  }
});

test('ETH name resolution verifies subtype and non-zero EVM address without pinning a mutable destination', () => {
  const names=[{subtype:'eth',value:address}];
  verify(ens,{names,shownSymbol:'ETH'},'passed');
  verify(ens,{names,showSymbol:'ETH'},'passed');
  for (const bad of [[],[null],[{subtype:'sol',value:address}],[{subtype:'eth',value:'private'}],
    [{subtype:'eth',value:'0x'+'0'.repeat(40)}]]) verify(ens,{names:bad,shownSymbol:'ETH'});
  verify(ens,{names,shownSymbol:42});
});

test('USDC contract tags validate optional fields, user interaction enum and target echoes', () => {
  const data={badges:[{type:'info',label:'USDC'}],isScam:false,isContract:true,isCex:false,
    interacted:'2',label:'',cexLabel:''};
  verify(badges,data,'passed');
  for (const patch of [{isScam:'false'},{isContract:false},{isCex:1},{badges:[{}]},
    {interacted:'3'},{interacted:1},{fromAddress:'private'},{toAddress:'private'},{label:42}]) {
    verify(badges,{...data,...patch});
  }
});

test('ETH fees require the expected currency and valid EIP-1559 tiers, including tiny decimal differences', () => {
  const legacy={gasLimit:'21000',gasPrice:'0.7'};
  const tier={gasLimit:'21000',maxFeePerGas:'1.000000000000000001',maxPriorityFeePerGas:'0'};
  const data={nativeSymbol:'ETH',nativeDecimals:18,feeSymbol:'Gwei',feeDecimals:9,baseFee:'0.1',
    isEIP1559:true,gas:[legacy],gasEIP1559:[tier,{...tier,maxPriorityFeePerGas:tier.maxFeePerGas}]};
  verify(gas,data,'passed');
  for (const patch of [{nativeSymbol:'BNB'},{nativeDecimals:9},{feeDecimals:18},{baseFee:'NaN'},
    {isEIP1559:false},{gasEIP1559:[]},{gas:[{...legacy,gasPrice:'-1'}]}]) verify(gas,{...data,...patch});
  for (const patch of [{gasLimit:'0'},{gasLimit:'0.1'},{maxPriorityFeePerGas:'1.000000000000000002'},
    {maxFeePerGas:null},{maxPriorityFeePerGas:'-1'}]) verify(gas,{...data,gasEIP1559:[tier,{...tier,...patch}]});
});

test('transaction parsing checks both account identities and rejects an approval for the transfer sample', () => {
  const to={address:evm.toLowerCase(), name:'', labels:null, isContract:false, riskLevel:0};
  const data={accountAddress:evm,type:'send',display:{components:[]},isConfirmationRequired:false,parsedTx:{to}};
  verify(parse,data,'passed');
  for (const patch of [{accountAddress:'private'},{type:'approveToken'},{display:[]},
    {isConfirmationRequired:'false'},{parsedTx:{}},{parsedTx:{to:{...to,address:'private'}}},
    {parsedTx:{to:{...to,riskLevel:'1'}}}]) verify(parse,{...data,...patch});
});

test('NFT identity combines collection and item. Empty lists skip only after envelope and scope validation', () => {
  assert.equal(nft.path,'/wallet/v1/account/nft/list');
  assert.deepEqual(nft.query,{networkId:'evm--1',accountAddress:address,limit:'20'});
  assert.deepEqual(nft.sourceIds,[4328324]);
  const item={collectionAddress:address,collectionName:'',collectionSymbol:'',collectionType:'ERC-721',
    itemId:'0',amount:'1',riskLevel:0,metadata:{}};
  verify(nft,{data:[item,{...item,itemId:'1'}]},'passed');
  verify(nft,{data:[]},'skipped');
  verify(nft,{data:[],networkId:'evm--10'});
  verify(nft,{data:[],accountAddress:'private'});
  verify(nft,{data:[item,{...item,collectionAddress:address.toUpperCase()}]});
  for (const patch of [{collectionAddress:''},{itemId:''},{amount:'0'},{amount:'-1'},
    {networkId:'evm--56'},{riskLevel:'0'},{metadata:'private'}]) verify(nft,{data:[{...item,...patch}]});
  const sol=nftListCase('API-WALLET-889','sol--101','Solana','Account');
  verify(sol,{data:[{...item,collectionAddress:'SolABC'},{...item,collectionAddress:'SolAbc'}]},'passed');
  verify(sol,{data:[],accountAddress:'account'});
});

test('Solana may identify an NFT by collectionAddress alone without weakening other networks', () => {
  const sol=nftListCase('API-WALLET-037','sol--101','Solana','Account');
  const item={collectionAddress:'SolABC',collectionName:'NFT',collectionSymbol:'NFT',
    collectionType:'SPL',amount:'1',riskLevel:0,metadata:{}};
  verify(sol,{data:[item,{...item,collectionAddress:'SolAbc',itemId:null}]},'passed');
  verify(sol,{data:[item,{...item,itemId:null}]});
  for (const patch of [{collectionAddress:''},{itemId:''},{itemId:1},{amount:'0'},{metadata:[]}]) {
    verify(sol,{data:[{...item,...patch}]});
  }
  verify(nft,{data:[{...item,collectionAddress:address,collectionType:'ERC-721'}]});
});
