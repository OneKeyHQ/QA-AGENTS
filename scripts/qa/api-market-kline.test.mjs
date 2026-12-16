import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../../src/tests/api/modules/market-kline.mjs';
import { NETWORKS } from '../../src/tests/api/swap/data/fixtures.mjs';

export const displayName = 'Market K 线周期和收盘边界';
const seconds = {'1m':60,'5m':300,'15m':900,'30m':1800,'1H':3600,'4H':14400,
  '1D':86400,'1W':604800,'1M':null};
const compact = t => ({t,o:1.01,h:1.02,l:0.99,c:1,v:0});
const point = time => ({time,open:'1',high:'1.0000000000000000001',low:'0.99',close:'1.0',volume:'0.0'});
const check = (tc,q,points,expected='failed',extra={}) => {
  const result=tc.check({code:0,data:{points,total:points.length,...extra}},q);
  assert.equal(result.status,expected,tc.name+' '+result.reason);
};

test('Market follows the nine client periods with stable IDs, closed windows and exact input identity', t => {
  const now=Date.parse('2024-03-01T00:00:00Z');
  t.mock.timers.enable({apis:['Date'],now});
  const usdc=cases.filter(({query})=>query.networkId===NETWORKS.solana.id && query.tokenAddress===NETWORKS.solana.usdc);
  assert.deepEqual(usdc.map(c=>c.query.interval),Object.keys(seconds));
  assert.deepEqual(usdc.map(c=>c.id),['013','015','016','017','003','019','023','025','026']
    .map(id=>'API-MARKET-'+id));
  for(const tc of cases) {
    const q=tc.query, width=seconds[q.interval];
    assert.deepEqual(tc.sourceIds,[7554032]);
    assert.equal(tc.path,'/utility/v2/market/token/kline');
    assert.ok(q.networkId && q.tokenAddress && Object.hasOwn(seconds,q.interval));
    assert.ok(+q.timeTo < now/1000 && +q.timeFrom < +q.timeTo);
    const first=+q.timeFrom;
    const last=width ? +q.timeTo+1-width : Date.parse('2024-02-01T00:00:00+08:00')/1000;
    if(!width) {
      assert.equal(first,Date.parse('2023-03-01T00:00:00+08:00')/1000);
      assert.equal(+q.timeTo-last+1,29*86400);
    }
    check(tc,q,[compact(first),compact(last)],'passed');
    check(tc,q,[point(first),point(last)],'passed');
    check(tc,q,[compact(last),compact(first)]);
    check(tc,q,[compact(first),compact(first)]);
    check(tc,q,[compact(first-1)]);
    check(tc,q,[compact(+q.timeTo+1)]);
    check(tc,q,[compact(first),compact(first+1)]);
    check(tc,q,[],'skipped');
    assert.match(tc.check({code:0,data:{points:[],total:0}},q).reason,new RegExp(q.interval+' '));
    check(tc,q,[],'failed',{total:1});
    check(tc,q,[compact(first)],'failed',{interval:'wrong'});
    check(tc,q,[compact(first)],'failed',{networkId:'wrong-network'});
    check(tc,q,[compact(first)],'failed',{tokenAddress:'other'});
    check(tc,q,[compact(first)],'failed',{total:0});
    check(tc,q,[compact(first),point(last)]);
    for (const code of ['0',500,null]) {
      assert.equal(tc.check({code,data:{points:[compact(first)],total:1}},q).status,'failed');
    }
  }
  const tc=cases.find(c=>c.query.interval==='1m');
  const saved=tc.query;
  t.mock.timers.tick(86400000);
  assert.notEqual(tc.query.timeFrom,saved.timeFrom);
  check(tc,saved,[compact(+saved.timeFrom)],'passed');
  check(tc,tc.query,[compact(+saved.timeFrom)]);
});

test('UTC and UTC+8 boundaries are valid independently, never mixed or shifted by an hour', () => {
  for (const interval of ['1D','1W','1M']) {
    const tc=cases.find(c=>c.query.interval===interval);
    const q={...tc.query,timeFrom:'1700000000',timeTo:'1750000000'};
    const first=Date.UTC(2024,1,1)/1000;
    const last=interval==='1M'? Date.UTC(2024,2,1)/1000 : first+seconds[interval];
    for (const shift of [0,28800]) check(tc,q,[compact(first-shift),compact(last-shift)],'passed');
    check(tc,q,[compact(first+3600)]);
    check(tc,q,[compact(first-28800),compact(last)]);
  }
});

test('malformed and imprecise OHLCV are rejected, including mixed encodings and one decimal unit over high', () => {
  const tc=cases.find(c=>c.query.interval==='1H');
  const q=tc.query, first=+q.timeFrom;
  check(tc,q,[compact(first),compact(first+7200)],'passed');
  check(tc,q,[{...point(first),close:'1.0000000000000000002'}]);
  for (const patch of [{t:first*1000},{time:first},{o:0},{c:0},{v:-1},{l:0},{h:1},{h:Infinity},{o:'1'},{c:NaN}]) {
    check(tc,q,[{...compact(first),...patch}]);
  }
  for(const patch of [{low:'0.000'},{close:'1e0'},{open:0.99},{volume:'-1'},{high:'1.0',open:'1.00000000000000001'}]) {
    check(tc,q,[{...point(first),...patch}]);
  }
});
