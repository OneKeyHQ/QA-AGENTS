import test from "node:test";
import assert from "node:assert/strict";
import {
  historyIntersection,
  fillKey,
  assertUniqueFillKeys,
  historyFilterIdentity,
  spotTradeSnapshot,
  assertSpotTradeView,
} from "../history-oracle.mjs";
const rows = [
  ["BTC", "B"],
  ["xyz:BTC", "B"],
  ["BTC", "A"],
  ["@1", "B"],
  ["@2", "A"],
].map(([coin, side], i) => ({ coin, side, tid: i }));
test("intersection retains exact DEX identity and raw buy-side semantics", () => {
  assert.deepEqual(
    historyIntersection(rows, {
      type: "perp",
      side: "long",
      market: "xyz:BTC",
    }).map(fillKey),
    ["tid:1"],
  );
  assert.deepEqual(historyIntersection(rows, { side: "long" }).map(fillKey), [
    "tid:0",
    "tid:1",
    "tid:3",
  ]);
});
test("current market follows exact active coin; fixed market remains fixed", () => {
  assert.deepEqual(
    historyIntersection(rows, { market: "active" }, "xyz:BTC").map(fillKey),
    ["tid:1"],
  );
  assert.deepEqual(
    historyIntersection(rows, { market: "BTC" }, "xyz:BTC").map(fillKey),
    ["tid:0", "tid:2"],
  );
});
test("spot aggregation spans quote currencies without dropping full raw identity", () => {
  assert.deepEqual(
    historyIntersection(rows, { market: "spot:BTC" }, "BTC", {
      "@1": "BTC/USDC",
      "@2": "BTC/USDH",
    }).map(fillKey),
    ["tid:3", "tid:4"],
  );
  assert.throws(
    () => historyIntersection(rows, { market: "spot:BTC" }),
    /metadata/,
  );
});
test("duplicate identities fail, distinct identical-looking trades remain", () => {
  assert.throws(() => assertUniqueFillKeys([rows[0], rows[0]]), /Duplicate/);
  assert.deepEqual(assertUniqueFillKeys([rows[0], rows[1]]), [
    "tid:0",
    "tid:1",
  ]);
});
test("restore compares absent and undefined market equally, retaining concrete market and side differences", () => {
  const before = { type: "all", side: "all" };
  assert.deepEqual(
    historyFilterIdentity({ ...before, market: undefined }),
    before,
  );
  assert.notDeepEqual(
    historyFilterIdentity({ ...before, market: "active" }),
    before,
  );
  assert.notDeepEqual(
    historyFilterIdentity({ ...before, market: "BTC" }),
    before,
  );
  assert.notDeepEqual(
    historyFilterIdentity({ ...before, side: "short" }),
    before,
  );
  assert.deepEqual(historyFilterIdentity({ ...before, market: "BTC" }), {
    ...before,
    market: "BTC",
  });
});

test("distinct dust conversions reuse tid=0 without becoming duplicate fills",()=>{
 const a={tid:0,dir:'Spot Dust Conversion',coin:'@142',time:1,oid:1,side:'A',px:'10',sz:'1',hash:'0x0'};
 const b={...a,coin:'@150',time:2,oid:2};
 assert.equal(assertUniqueFillKeys([a,b]).length,2);
 assert.throws(()=>assertUniqueFillKeys([a,a]),/Duplicate/);
});

for (const zeroId of [true, false]) {
  test(`OK-70487: ${zeroId ? "zero" : "positive"} IDs, repeated fill and new market 3→4→4`, () => {
    const trades = [1, 2, 3, 4].map((i) => ({
      tid: zeroId ? 0 : i,
      hash: "0x" + "0".repeat(64),
      dir: "Spot Dust Conversion",
      coin: `@${i}`,
      time: 1700000000000 + i,
      oid: i * 3,
      side: "A",
      px: "1",
      sz: "0.1",
      closedPnl: "0",
    }));
    const raw = [...trades.slice(0, 3), { ...trades[2] }];
    for (const size of [3, 4, 4]) {
      const history = trades.slice(0, size).reverse();
      const expected = spotTradeSnapshot(raw);
      assert.equal(expected.zeroDust, zeroId ? size : 0);
      assertSpotTradeView(expected, history, String(size));
      assert.throws(() => assertSpotTradeView(expected, history.slice(0, 1), "1"), /条数/);
      assert.throws(() => assertSpotTradeView(expected, [...history, history[0]], String(size)), /Duplicate/);
      assert.throws(() => assertSpotTradeView(expected, history, "1"), /总交易次数/);
      history[0] = { ...history[0], time: 1 };
      assert.throws(() => assertSpotTradeView(expected, history, String(size)), /明细/);
      raw.push({ ...trades[3] });
    }
  });
}

test("OK-70487: only finite spot fills contribute to the portfolio total", () => {
  const expected = spotTradeSnapshot([
    { coin: "@1", tid: 1, closedPnl: "0" },
    { coin: "BTC/USDC", tid: 2, closedPnl: "-4" },
    { coin: "BTC", tid: 3, closedPnl: "0" },
    { coin: "@4", tid: 4, closedPnl: "NaN" },
  ]);
  assertSpotTradeView(expected, [], "2");
  assert.throws(() => assertSpotTradeView(expected, [], "2.0"), /整数/);
});
