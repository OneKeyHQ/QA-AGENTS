// OK-38137: public queries only. Do not assume the phone owns any specific asset.
export const tabs = {
  all: ['All', '全部'], accounts: ['Accounts', '账户'], stocks: ['Stocks', '股票'],
  tokens: ['Tokens', '代币'], perps: ['Perps', '合约'], assets: ['My assets', '我的资产'],
  dapps: ['dApps', 'DApps'], settings: ['Settings', '设置'], help: ['Help center', '帮助中心'],
};

const quote = (tab, words, symbol, name) => words.map(word => ({ word, tab, symbol, name }));
// The active network / index fallback is an independent test input, not inferred
// from the result being checked. Only enable these fixtures on prepared phones.
export function fixtureQueries(env = process.env) {
  const chain = env.MOBILE_SEARCH_EVM_SYMBOL?.trim();
  if (chain && !/^[A-Z0-9]{2,12}$/.test(chain)) throw Error('MOBILE_SEARCH_EVM_SYMBOL 应为预期网络代码');
  return {
    evm: chain ? [{ word: '0x5618207d27d78f09f61a5d92190d58c453feb4b7', chain, exclude: [] }] : [],
    assets: env.MOBILE_SEARCH_USDT === '1'
      ? ['USDT', 'usdt', 'Tether', '0xdac17f958d2ee523a2206206994597c13d831ec7'].map(word => ({ word, tab: 'assets' }))
      : [],
  };
}
const fixtures = fixtureQueries();
export const SEARCH_CASES = [
  { id: 'MOBILE-SEARCH-001', name: '首页入口、分类顺序与带词切换', kind: 'tabs' },
  { id: 'MOBILE-SEARCH-002', name: '多链新地址识别及错误地址排除', params: [
    { word: '1MPnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ', chain: 'BTC', exclude: ['KAS', 'Kaspa'], bch: true },
    { word: 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1', chain: 'TRX', exclude: ['NEO', 'Neo N3'] },
    { word: '9mAFNvcLLy1DiK7iEoAAFHvABAiV8ZHRo42VUTBRd273', chain: 'SOL', exclude: [] },
    ...fixtures.evm,
    { word: '1MPnERb1u3iGgnjuBxnjiGF', invalid: true },
    { word: '1mpnERb1u3iGgnjuBxnjiGF5orr9FcHqNJ', invalid: true },
  ] },
  { id: 'MOBILE-SEARCH-003', name: '股票：代码、大小写及公司名称', params: [
    ...quote('stocks', ['AAPL', 'aapl', 'Apple'], 'AAPL', /^Apple\b/i),
    ...quote('stocks', ['TSLA'], 'TSLA', /^Tesla\b/i),
  ] },
  { id: 'MOBILE-SEARCH-004', name: '代币：同一行核对代码、名称和行情', params: [
    ...quote('tokens', ['BTC', 'btc'], 'BTC', /^Bitcoin$/i),
    ...quote('tokens', ['Ethereum', 'eth'], 'ETH', /^Ethereum$/i),
  ] },
  { id: 'MOBILE-SEARCH-005', name: '合约：代码、前缀与杠杆报价', params: [
    ...quote('perps', ['eth', 'et'], 'ETH', /^Ethereum$/i),
    ...quote('perps', ['Tsla'], 'TSLA', /Tesla/i),
  ] },
  ...(fixtures.assets.length ? [{ id: 'MOBILE-SEARCH-006', name: '我的资产：当前账户 USDT 代码、名称和合约', params: fixtures.assets }] : []),
  { id: 'MOBILE-SEARCH-007', name: 'dApps、模糊匹配与网站拼写', params: [
    ...['baidu.com', 'googl.com', 'https://www.baidu.com', 'safe.global'].map(word => ({
      word, tab: 'dapps', url: new URL(word.includes('://') ? word : `https://${word}`).href,
    })),
    ...['uniswap', 'Jupiter', 'Venus', 'uni', 'jup', 'swap'].map(word => ({ word, tab: 'dapps' })),
  ] },
  { id: 'MOBILE-SEARCH-008', name: '帮助中心：当前语言的文章标题与摘要', kind: 'help' },
  { id: 'MOBILE-SEARCH-009', name: '设置：语言入口及所属偏好分类', kind: 'settings' },
  { id: 'MOBILE-SEARCH-010', name: '换词、清空、特殊字符、长文本及关闭重开', kind: 'input' },
];

export const edges = ['   ', '@#$%', 'XYZZZ999', ' ETH', 'ETH ', ' ETH ', '比特ETH', 'ETH比特',
  '备份backup', 'backup😂', '😂', 'x'.repeat(256), 'x'.repeat(1024)];
