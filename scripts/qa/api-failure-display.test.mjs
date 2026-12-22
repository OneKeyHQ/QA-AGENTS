import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { failureDetails, renderOverview } from '../../src/tests/api/report-visual.mjs';

export const displayName = '接口失败详情展示';
const counts = { total: 1, passed: 0, skipped: 0, failed: 1, blocked: 0 };
const helpers = {
  modules: { market: 'Market', swap: 'Swap' },
  statuses: { passed: '通过', skipped: '跳过', failed: '失败', blocked: '阻塞' },
  phase: r => r.sent ? '构建' : '查询',
  channelName: key => key,
  envLabel: () => '生产',
  names: new Map([['case-1', '行情查询']]),
  totals: () => counts,
  local: () => '2026-12-14 10:00:00',
};
const row = { id: 'case-1', scope: 'market', status: 'failed', reason: '字段类型不符', http: 200, ms: 10 };
const trace = { method: 'GET', path: '/market/list', query: { limit: '20' }, status: 200, ms: 0 };

test('a failure is discoverable below the preview without projecting traces onto the front page', async () => {
  const body = '{"amount": 987654321987654321, "code": 422}';
  const failure = { ...row, panelReason: 'actual-panel-message', failureTraces: [{ ...trace, body }] };
  const html = await renderOverview({ groups: [], rows: [failure], counts, notes: [], missing: [], start: 0, end: 0 }, helpers);
  const doc = JSDOM.fragment(html);
  const preview = doc.querySelector('article');
  const details = preview.nextElementSibling;
  assert.equal(details.className, 'failures');
  assert.match(details.firstElementChild.textContent, /失败详情.*1/);
  assert.doesNotMatch(preview.textContent, /case-1|actual-panel-message|987654321|\/market\/list|limit/);
  assert.equal(doc.querySelectorAll('details[open]').length, 0);
  assert.equal(details.querySelectorAll('.failure-case').length, 1);
  assert.match(details.querySelector('.failure-case summary').textContent, /Market.*行情查询.*case-1/);
  assert.match(details.textContent, /生产.*查询/);
  assert.match(details.textContent, /字段类型不符/);
  assert.match(details.textContent, /actual-panel-message/);
  const [params, response] = details.querySelectorAll('pre code');
  assert.deepEqual(JSON.parse(params.textContent), trace.query);
  assert.equal(response.textContent, body);
  assert.match(details.textContent, /HTTP 200.*0 ms/);
  assert.match(details.nextElementSibling.firstElementChild.textContent, /模块统计/);
});

test('multi-request diagnostics retain order and distinguish empty, missing and truncated responses', () => {
  const failureTraces = [
    { ...trace, status: 'TIMEOUT', note: '连接超时' },
    { ...trace, status: 502, body: '' },
    { ...trace, status: 400, body: 'rejected\nraw partial', note: '响应已截断' },
  ];
  const doc = JSDOM.fragment(failureDetails([{ ...row, failureTraces }], helpers));
  const traces = doc.querySelectorAll('.failure-trace');
  assert.equal(traces.length, 3);
  assert.match(traces[0].textContent, /第 1 次请求.*TIMEOUT[\s\S]*连接超时/);
  assert.doesNotMatch(traces[0].textContent, /响应体为空/);
  assert.match(traces[1].textContent, /第 2 次请求.*HTTP 502[\s\S]*响应体为空/);
  assert.match(traces[2].textContent, /第 3 次请求.*HTTP 400[\s\S]*rejected\nraw partial[\s\S]*响应已截断/);
});

test('legacy failures retain their own context and do not borrow responses from nonfailed rows', () => {
  const others = ['passed', 'blocked', 'skipped'].map(status => ({
    ...row, status, failureTraces: [{ ...trace, body: 'unrelated' }],
  }));
  assert.equal(failureDetails(others, helpers), '');
  const old = { ...row, sent: true, scope: 'swap', channel: 'example', id: 'swap-2', panelReason: '未返回交易' };
  const doc = JSDOM.fragment(failureDetails([...others, row, old], helpers));
  assert.equal(doc.querySelectorAll('.failure-case').length, 2);
  assert.match(doc.lastElementChild.lastElementChild.textContent, /构建[\s\S]*未返回交易[\s\S]*HTTP 200.*未保存响应原文/);
  assert.doesNotMatch(doc.textContent, /unrelated|undefined|NaN/);
});

test('diagnostics render untrusted response, request and label text without active markup', () => {
  const attack = '</code></pre><img src=x onerror="fake()"><script>x()</script>&\'';
  const failureTraces = [{ ...trace, body: attack, method: attack, path: attack, query: { [attack]: attack }, note: attack }];
  const doc = JSDOM.fragment(failureDetails([{
    ...row, id: attack, reason: attack, panelReason: attack, firstReason: attack, failureTraces,
  }], helpers));
  assert.equal(doc.querySelectorAll('img,script,[onerror]').length, 0);
  const [params, response] = doc.querySelectorAll('pre code');
  assert.equal(response.textContent, attack);
  assert.equal(JSON.parse(params.textContent)[attack], attack);
});
