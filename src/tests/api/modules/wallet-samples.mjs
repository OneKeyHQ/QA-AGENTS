// 仅用于只读查询的公开测试地址。静态摘录地址簿样本，避免在 API 注册时加载 UI 用例。
import { ACCOUNTS } from '../swap/data/fixtures.mjs';

// 同一账户在对应的中继链和 Asset Hub 上使用相同 SS58 前缀，两个 Bifrost 网络也共用前缀。
const polkadot = '15Zv9wuuj921BLAVX3iKxHN32gZS21hA4KsA3YsWkc79brEu';
const kusama = 'H9EfvziVimTVSyRL7UNi5ttKer28NxCSCyRGvA7gKJ8APBy';
const bifrost = '13LniXhyH1TKPiTWdd5Tou2uxyXs2FMyXebqczMgUHM3hHF3';

export const walletSamples = Object.freeze({
  'aptos--1': ACCOUNTS.aptos,
  'sol--101': ACCOUNTS.sol,
  'sui--mainnet': ACCOUNTS.sui,
  'ton--mainnet': ACCOUNTS.ton,
  'tron--0x2b6653dc': ACCOUNTS.tron,

  // src/tests/shared/utility/address-book-add.mjs
  'ada--0': 'addr1qyr8t5k9g7ggfsmfqwkf5gjcxtpag0xjkyctvnx0ljv8cxe0y0g30qkd85njeekrwsfxvt44z3r5drtgywdwnx0a8p5sak4p7t',
  'algo--4160': '7ZVKIHADZGRZJ7A52B7DZTOP4JXAOPK2M2FQTXK3D3T3A2HFOPUOGKGAVM',
  'bch--0': 'bitcoincash:qz6kmmtek6vvly474p65cz9n77xfd9tykutafetr5k',
  'btc--0': 'bc1qjclx3t2ykepvcqegx8tmn3nwd5ahsswenrvd90',
  'cfx--1029': 'cfx:aapggywhe9bbab6g7swd9m6r0491g6z3ejup0bkug7',
  'doge--0': 'D5UJ81u33vJBco3fMZxpaHrSrbwCyMejcY',
  'fil--314': 'f1qx24etmdkfpaqrxm5daj2cfe6ymu4eh5mbyamyy',
  'kaspa--kaspa': 'kaspa:qpyzj30sk5jvrh0n6zxwgy8w7h3dnxxgy5yc5jz3eusp7g55wxcx6kcp6hhc9',
  'ltc--0': 'ltc1q5qzknn7arkxvwf53cy6dnjvx8w9ty5u4ujmprk',
  'near--0': 'd7be27229b157122eae4e1329fabe67272dcb4ba186378f5f788f245cc1c10d2',
  'nervos--mainnet': 'ckb1qyq9qqyurg2k9w8dvn8d62lsf89ca69rqv5qnwd9dc',
  'neurai--0': 'NQGSM97dYfWXZtHu6zfN7kQwZcMz8wdbwq',
  'nexa--0': 'nexa:nqtsq5g5e47yv33ek75g5j234acq43u8damwre2mp3zc2trf',
  'stellar--mainnet': 'GAQUNZIB7ICDY7YLKLZAQCUH4ROLHKOU7NAIPWGCFLW5SJZ6HPXRDFZ3',
  'xrp--0': 'r9D1JTDPkWTZ9qfezpALSi2aiTytQ58Zy6',
  'cosmos--akashnet-2': 'akash1l65dl2stwxk4w9gf0vt2mnxhst48ygyse55t6g',
  'cosmos--bbn-1': 'bbn18uw4gruff6mnd8h7r07vqfzcs8x5jn5a2n4nzs',
  'cosmos--celestia': 'celestia1l65dl2stwxk4w9gf0vt2mnxhst48ygys99guel',
  'cosmos--cosmoshub-4': 'cosmos1l65dl2stwxk4w9gf0vt2mnxhst48ygys50evrj',
  'cosmos--crypto-org-chain-mainnet-1': 'cro1l65dl2stwxk4w9gf0vt2mnxhst48ygysv534lr',
  'cosmos--fetchhub-4': 'fetch1l65dl2stwxk4w9gf0vt2mnxhst48ygys8jsgp9',
  'cosmos--juno-1': 'juno1l65dl2stwxk4w9gf0vt2mnxhst48ygysza6hyw',
  'cosmos--noble-1': 'noble18uw4gruff6mnd8h7r07vqfzcs8x5jn5a4w3298',
  'cosmos--osmosis-1': 'osmo1l65dl2stwxk4w9gf0vt2mnxhst48ygysu52u4q',
  'cosmos--secret-4': 'secret1uu09g5ejglen930u3j9q9tkcz7z7uxaua4kmql',
  'dot--astar': 'aWDSucvebPdxdBp3i7SqnhAG7GuHvqm12dp7y624t5b1Xex',
  'dot--hydration': '14AjRXbXzdSZ7GNcsat49pHZ8L759FokqrX4ZL5WQt26WemL',
  'dot--asset-hub': polkadot,
  'dot--polkadot': polkadot,
  'dot--kusama-assethub': kusama,
  'dot--kusama': kusama,
  'dot--bifrost': bifrost,

  // app-monorepo 中的 ALPH Vault、Nostr、XMR 单元测试，BenFen 通用搜索样本。
  'alph--mainnet': '192bWu4Ce7TxSrEMjmRfaDZUvXPGxrvc6ApDk6RVgXzXk',
  'bfc--mainnet': '0x60e800a8839a86be1ca6c0b17ecb10f2a2af8b3b7c5f212bbeb64471c4f00bd8',
  'nostr--0': 'npub14z67293ur4u82nwey2dyyprl8l6tq6denp59srdrhwg4jc88a8vq9hws35',
  'xmr--0': '45vw7EY1nYs66nCedDxS9hYptSP2PnnQwezJ4WmGsNFFKAKXMDWSEspFUKBD6UCivUB5LGW2vXoX8D3DjzhrFuoZSoDcYPN',

  // app-monorepo 的 networkDetectUtils.ts 中 SCDO 和 Neo N3 的地址示例。
  'scdo--net1': '1S01d8519174ea4064b80eae48fae0f6f50521eff1',
  'neo--3': 'NaRAttMCnmEUBhHUQXtWnNgZyKaoifxx1q',

  // app-monorepo 428cbae14a 的 liveRpc.probe.test.ts（MAINNET_ACCOUNT）与
  // zcash/sdkZcash/unifiedAddress.test.ts（观察账户只接受透明 t1 地址）。
  'starknet--mainnet': '0x4678eb497e96599c92b45f342c2bd284321fe219c60a9b6293d80f0fbfa61b5',
  'zec--0': 't1WRWGW7AW7Eu7b1stddJwuSwhAWXYX3UDX',
});
