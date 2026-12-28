// Independent record identity and filter oracle. Uses full raw coin, never base
// display names for DEX perpetuals. Spot market aggregation requires metadata.
import assert from "node:assert/strict";
export const fillKey = (f) =>
  f.tid !== undefined && f.dir !== "Spot Dust Conversion"
    ? `tid:${f.tid}`
    : JSON.stringify([f.tid, f.hash, f.oid, f.time, f.coin, f.side, f.px, f.sz]);
export const isSpotCoin = (coin) => coin.startsWith("@") || coin.includes("/");
// Absence and undefined both mean no market restriction. Preserve every
// concrete value and every other key so real restore mismatches still fail.
export function historyFilterIdentity(filters) {
  const { market, ...rest } = filters;
  return market === undefined ? rest : { ...rest, market };
}
export function historyIntersection(
  fills,
  { type = "all", side = "all", market },
  activeCoin,
  spotNames = {},
) {
  return fills.filter((f) => {
    const spot = isSpotCoin(f.coin);
    let marketMatch =
      market === undefined ||
      (market === "active" && f.coin === activeCoin) ||
      (market === f.coin && !spot);
    if (market?.startsWith("spot:") && spot) {
      const pair =
        spotNames[f.coin] ?? (f.coin.includes("/") ? f.coin : undefined);
      if (!pair) throw Error(`Missing spot pair metadata for ${f.coin}`);
      marketMatch = market === `spot:${pair.split("/")[0]}`;
    }
    return (
      (type === "all" || spot === (type === "spot")) &&
      (side === "all" || f.side === (side === "long" ? "B" : "A")) &&
      marketMatch
    );
  });
}
export function assertUniqueFillKeys(fills) {
  const keys = fills.map(fillKey);
  if (new Set(keys).size !== keys.length)
    throw Error("Duplicate trade identities");
  return keys;
}

// OK-70487: the REST response precedes the app's history merge. The two screens
// share the merged data, so comparing them to each other would miss lost fills.
const isDust = (f) => f.dir === "Spot Dust Conversion";
export function spotTradeSnapshot(raw) {
  assert.ok(Array.isArray(raw), "Raw fills array required");
  const trades = new Map();
  for (const fill of raw) {
    if (fill.coin.startsWith("#") || !isSpotCoin(fill.coin)) continue;
    if (String(fill.closedPnl ?? "").trim() === "" ||
        !Number.isFinite(Number(fill.closedPnl))) continue;
    trades.set(fillKey(fill), fill);
  }
  const dust = [...trades.values()].filter(isDust);
  return {
    keys: [...trades.keys()].sort(),
    dustKeys: dust.map(fillKey).sort(),
    zeroDust: dust.filter((f) => f.tid === 0 && /^0x0+$/iu.test(f.hash)).length,
  };
}

export function assertSpotTradeView(expected, history, totalText) {
  // History omits TWAP slices. Only the dust subset must match exactly there.
  assertUniqueFillKeys(history);
  const actual = history.filter(isDust).map(fillKey).sort();
  assert.equal(actual.length, expected.dustKeys.length, "碎币兑换历史条数");
  assert.ok(actual.every((key, i) => key === expected.dustKeys[i]),
    "碎币兑换市场、时间和订单明细应与原始记录一致");
  assert.match(totalText, /^\d+$/u, "总交易次数必须为整数");
  assert.equal(Number(totalText), expected.keys.length, "全部现货总交易次数");
}
