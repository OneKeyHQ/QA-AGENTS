import test from "node:test";
import assert from "node:assert/strict";
import { assertLedgerView, ledgerTableProjection } from "../account-history-oracle.mjs";

// The same read-only projection is sent by projectReactAll to the browser.
// Construct its minimal committed table and row props, not a fake backend.
function project({ data = [], rendered = data, loading = false, text = "12:34:56\n".repeat(rendered.length), page = 1,
  name = "PerpAccountList" } = {}) {
  const table = {
    memoizedProps: {
      data,
      currentListPage: page,
      pageSize: 2,
      emptyMessage: "暂无记录",
      listLoading: loading,
      listViewDebugRenderTrackerProps: { name },
    },
  };
  return ledgerTableProjection({
    return: table,
    stateNode: { nodeType: 1, innerText: text },
    child: rendered.reduceRight((sibling, update) => ({
      memoizedProps: { update, columnConfigs: [] },
      sibling,
    }), null),
  });
}

test("OK-70488: only the account table may settle and loading is not empty", () => {
  assert.equal(project({ name: "PerpTradesHistoryList" }), null);
  assert.throws(() => assertLedgerView(project({ loading: true })), /持续加载/);
  assert.throws(() => assertLedgerView(project({ loading: true, text: "暂无记录" })), /持续加载/);
  assert.throws(() => assertLedgerView(project()), /空态/);
  assert.equal(assertLedgerView(project({ text: "暂无记录" })), "empty");
});

test("OK-70488: an error requires a retry prompt, mutually exclusive with empty", () => {
  assert.equal(assertLedgerView(project({ text: "加载失败\n重试" })), "error");
  assert.throws(() => assertLedgerView(project({ text: "请求超时" })), /重试入口/);
  assert.throws(() => assertLedgerView(project({ text: "加载失败\n重试\n暂无记录" })), /无记录/);
  assert.throws(() => assertLedgerView(project({ text: "暂无记录\n重试" })), /残留/);
});

test("OK-70488: verify visible records, duplicate snapshots, stale retry and row order", () => {
  const deposit = { hash: "0x01", delta: { type: "deposit" } };
  const data = [deposit];
  assert.equal(assertLedgerView(project({ data })), "records");
  assert.throws(() => assertLedgerView(project({ data, text: "" })), /时间单元格/);
  assert.throws(() => assertLedgerView(project({ data, text: "12:34:56\n重试" })), /残留/);
  assert.throws(() => assertLedgerView(project({ data, text: "12:34:56\n暂无记录" })), /移除空态/);
  assert.throws(() => assertLedgerView(project({ data: [deposit, { ...deposit }] })), /重复/);
  assert.throws(() => assertLedgerView(project({ data, rendered: [] })), /渲染行/);
  const records = [...data, { hash: "0x02" }, { hash: "0x03" }];
  assert.equal(assertLedgerView(project({
    data: records, page: 2, rendered: [records[2]],
  })), "records");
  assert.throws(() => assertLedgerView(project({
    data: records, rendered: [records[1], records[0]],
  })), /渲染行/);
});
