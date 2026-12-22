import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../../docs/skills/scripts/inject/performance-collector.js', import.meta.url), 'utf8');

function page(entries = {}, fail = '', legacy = false) {
  const observers = new Map();
  class PerformanceObserver {
    static supportedEntryTypes = ['largest-contentful-paint', 'first-input', 'layout-shift'];
    constructor(callback) { this.callback = callback; }
    observe({ type, entryTypes }) {
      const name = type ?? entryTypes[0];
      if (fail === name) throw Error('unsupported');
      observers.set(name, this.callback);
    }
  }
  if (legacy) delete PerformanceObserver.supportedEntryTypes;
  const performance = {
    timing: { navigationStart: 10, domInteractive: 42, domContentLoadedEventEnd: 0, loadEventEnd: 0 },
    getEntriesByType: type => entries[type] ?? [],
  };
  const window = {};
  runInNewContext(script, { window, performance, PerformanceObserver });
  return { read: window.__performanceMetrics, emit: (name, ...records) => observers.get(name)({ getEntries: () => records }) };
}

test('观察器注册失败、未完成加载和未测量指标不算达标', () => {
  const { coreWebVitals, loading, network } = page({}, 'layout-shift').read();
  assert.deepEqual({ ...coreWebVitals }, { lcp: null, fid: null, cls: null });
  assert.deepEqual({ ...loading }, { fcp: null, domContentLoaded: null, loadComplete: null, tti: null, tbt: null });
  assert.equal(network.total, 0);
  for (const key of ['failureRate', 'redirects', 'p50', 'p90', 'p95']) assert.equal(network[key], null, key);
});

test('未公布支持类型时保留实际收到的记录，不推测静默观察器可用', () => {
  const { read, emit } = page({}, '', true);
  emit('largest-contentful-paint', { renderTime: 1700 });
  emit('first-input', { startTime: 1, processingStart: 86 });
  assert.deepEqual({ ...read().coreWebVitals }, { lcp: 1700, fid: 85, cls: null });
});

test('真实零值保留，后续输入不能覆盖首次零延迟', () => {
  const { read, emit } = page({
    navigation: [{ startTime: 0, domContentLoadedEventEnd: 75, loadEventEnd: 90 }],
    paint: [{ name: 'first-contentful-paint', startTime: 0 }],
  });
  emit('largest-contentful-paint', { startTime: 1700 });
  emit('first-input', { startTime: 5, processingStart: 5 });
  emit('first-input', { startTime: 10, processingStart: 15 });
  emit('layout-shift', { value: 0.1, hadRecentInput: true });
  assert.deepEqual({ ...read().coreWebVitals }, { lcp: 1700, fid: 0, cls: 0 });
  assert.deepEqual({ ...read().loading }, { fcp: 0, domContentLoaded: 75, loadComplete: 90, tti: null, tbt: null });
  emit('layout-shift', { value: 0.2, hadRecentInput: false });
  assert.equal(read().coreWebVitals.cls, 0.2);
});

test('非法计时和大小不能按零或负值上报', () => {
  const { read, emit } = page({ resource: [{ name: 'a.js', duration: NaN }] });
  emit('first-input', { startTime: 10, processingStart: 5 });
  emit('largest-contentful-paint', { renderTime: Infinity });
  const { coreWebVitals, resources, network } = read();
  assert.equal(coreWebVitals.fid, null);
  assert.equal(coreWebVitals.lcp, null);
  assert.deepEqual({ ...resources.js }, { count: 1, totalSize: null, totalTime: null });
  assert.equal(network.p90, null);
});

test('缺状态码不推定成功，完整样本才能计算失败率和跳转数', () => {
  const resource = [{ name: 'a.js', duration: 0, transferSize: 0, responseStatus: 500 }, { name: 'b.css', duration: 0 }];
  const { read } = page({ resource });
  for (const status of [undefined, 0, 600]) {
    resource[1].responseStatus = status;
    assert.equal(read().network.failureRate, null);
    assert.equal(read().network.redirects, null);
  }
  resource[1].responseStatus = 302;
  assert.equal(read().network.failureRate, 50);
  assert.equal(read().network.redirects, 1);
  assert.equal(read().network.p90, 0);
  assert.equal(read().resources.js.totalSize, 0);
  resource[0].responseStatus = 200;
  resource[1].responseStatus = 304;
  assert.equal(read().network.failureRate, 0);
  assert.equal(read().network.redirects, 0);
});
