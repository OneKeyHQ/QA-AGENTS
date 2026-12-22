// 页面加载前注入，使用 window.__performanceMetrics() 读取当前样本。
(() => {
  if (typeof window === 'undefined' || window.__performanceMetrics) return;

  const valid = value => Number.isFinite(value) && value >= 0;
  const reading = value => valid(value) ? value : null;
  const vitals = { lcp: null, fid: null, cls: null };
  window.__coreWebVitals = vitals;

  function observe(type, update) {
    try {
      // 不支持的类型可能被浏览器静默忽略，不能据此推断 CLS 为零。
      const supported = PerformanceObserver.supportedEntryTypes;
      if (supported && !supported.includes(type)) return false;
      const observer = new PerformanceObserver(list => update(list.getEntries()));
      observer.observe(supported ? { type, buffered: true } : { entryTypes: [type] });
      return Boolean(supported);
    } catch (error) {
      console.warn(type, error);
      return false;
    }
  }

  observe('largest-contentful-paint', entries => {
    const last = entries[entries.length - 1];
    if (!last) return;
    const fallback = last.renderTime === 0 && last.loadTime != null ? last.loadTime : last.renderTime ?? last.loadTime;
    vitals.lcp = reading(last.startTime ?? fallback);
  });
  observe('first-input', ([first]) => {
    if (first && vitals.fid === null && valid(first.processingStart) && valid(first.startTime)) {
      vitals.fid = reading(first.processingStart - first.startTime);
    }
  });
  let shiftTotal = 0;
  const observingShifts = observe('layout-shift', entries => {
    for (const entry of entries) {
      if (!entry.hadRecentInput && shiftTotal !== null) {
        shiftTotal = valid(entry.value) ? shiftTotal + entry.value : null;
      }
      vitals.cls = shiftTotal;
    }
  });
  if (observingShifts) vitals.cls = shiftTotal;

  function collectLoadingMetrics() {
    const navigation = performance.getEntriesByType('navigation')[0] ?? performance.timing;
    const start = navigation?.navigationStart ?? navigation?.startTime;
    function elapsed(key) {
      const end = navigation?.[key];
      return valid(start) && valid(end) && end > 0 ? reading(end - start) : null;
    }
    const paint = performance.getEntriesByType('paint').find(e => e.name === 'first-contentful-paint');
    return {
      fcp: reading(paint?.startTime),
      domContentLoaded: elapsed('domContentLoadedEventEnd'),
      loadComplete: elapsed('loadEventEnd'),
      // 未采集可交互窗口和完整长任务序列，不能以 DOM 时间或 0 代替。
      tti: null,
      tbt: null
    };
  }

  function getResourceType(url) {
    if (/\.(js|mjs)$/i.test(url)) return 'js';
    if (/\.css$/i.test(url)) return 'css';
    if (/\.(jpg|jpeg|png|gif|webp|svg)$/i.test(url)) return 'image';
    return 'other';
  }

  function collectResourceMetrics(resources) {
    function add(total, value) {
      return valid(total) && valid(value) ? total + value : null;
    }
    const stats = {};
    for (const type of ['js', 'css', 'image', 'other']) {
      stats[type] = { count: 0, totalSize: null, totalTime: null };
    }
    for (const resource of resources) {
      const group = stats[getResourceType(resource.name)];
      group.totalSize = add(group.count ? group.totalSize : 0, resource.transferSize);
      group.totalTime = add(group.count ? group.totalTime : 0, resource.duration);
      group.count++;
    }
    return stats;
  }

  function collectNetworkMetrics(resources) {
    const durations = resources.map(r => r.duration).filter(valid).sort((a, b) => a - b);
    const percentile = p => durations[Math.floor(durations.length * p)] ?? null;
    const statuses = resources.map(r => r.responseStatus).filter(s => Number.isInteger(s) && s >= 100 && s <= 599);
    const complete = statuses.length > 0 && statuses.length === resources.length;
    return {
      total: resources.length,
      statusKnown: statuses.length,
      p50: percentile(0.5),
      p90: percentile(0.9),
      p95: percentile(0.95),
      failureRate: complete ? statuses.filter(s => s >= 400).length / statuses.length * 100 : null,
      redirects: complete ? statuses.filter(s => s === 301 || s === 302).length : null
    };
  }

  window.__performanceMetrics = () => {
    const resources = performance.getEntriesByType('resource');
    return {
      coreWebVitals: { ...vitals },
      loading: collectLoadingMetrics(),
      resources: collectResourceMetrics(resources),
      network: collectNetworkMetrics(resources),
      runtime: {
        memoryUsed: reading(performance.memory?.usedJSHeapSize),
        memoryTotal: reading(performance.memory?.totalJSHeapSize),
        memoryLimit: reading(performance.memory?.jsHeapSizeLimit)
      },
      timestamp: Date.now()
    };
  };
})();
