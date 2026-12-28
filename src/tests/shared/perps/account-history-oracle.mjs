import assert from "node:assert/strict";

// OK-70488. Read the active account table only. Do not expose hashes or other
// financial data in timeout diagnostics, even for a large account.
export function ledgerTableProjection(start) {
  let container;
  for (let f = start; f; f = f.return) {
    if (f.stateNode?.nodeType === 1) container = f.stateNode;
    const props = f.memoizedProps;
    if (props?.listViewDebugRenderTrackerProps?.name !== "PerpAccountList")
      continue;
    const { data, listLoading, currentListPage, pageSize = 20 } = props;
    const hashes = data.map((r) => r.hash).filter((hash) => hash && hash !== "0x");
    const offset = (currentListPage - 1) * pageSize;
    const page = data.slice(offset, offset + pageSize);
    const rendered = [];
    const stack = [start];
    while (stack.length) {
      const node = stack.pop();
      const row = node.memoizedProps;
      if (node !== start && node.sibling) stack.push(node.sibling);
      if (row?.update && Array.isArray(row.columnConfigs)) {
        rendered.push(row.update);
        continue;
      }
      if (node.child) stack.push(node.child);
    }
    const text = container.innerText;
    const lines = text.split("\n").map((line) => line.trim());
    return {
      loading: listLoading,
      count: data.length,
      duplicate: new Set(hashes).size !== hashes.length,
      pageMatches: rendered.length === page.length &&
        rendered.every((update, i) => update === page[i]),
      rendered: rendered.length,
      // Each Desktop AccountRow has one HH:mm:ss cell, independent of locale.
      visibleTimes: (text.match(/\b\d{2}:\d{2}:\d{2}\b/gu) ?? []).length,
      empty: Boolean(props.emptyMessage) && lines.includes(props.emptyMessage),
      error: /加载失败|查询失败|请求超时|获取记录失败|failed to load|timed out/iu.test(text),
      retry: lines.some((line) => /^(重试|重新加载|Retry|Try again)$/iu.test(line)),
    };
  }
  return null;
}

export function assertLedgerView(state) {
  assert.equal(state.loading, false, "账户历史持续加载或缺少加载状态");
  assert.equal(state.duplicate, false, "账户历史存在重复交易哈希");
  assert.equal(state.pageMatches, true, "当前页账本记录与实际渲染行不一致");
  assert.equal(state.visibleTimes, state.rendered, "账本行数与可见时间单元格不一致");
  if (state.error) {
    assert.ok(state.retry, "加载失败后原页应显示重试入口");
    assert.ok(!state.empty, "账户历史失败不能同时显示无记录");
    return "error";
  }
  assert.ok(!state.retry, "加载成功后不应残留重试入口");
  if (state.count === 0) {
    assert.ok(state.empty, "无历史记录时必须显示当前表格空态");
    return "empty";
  }
  assert.ok(!state.empty && state.rendered > 0, "有记录时应显示数据行并移除空态");
  return "records";
}
