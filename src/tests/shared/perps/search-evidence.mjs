import assert from "node:assert/strict";
import { aliasMatches } from "./search-alias-oracle.mjs";

// Expected sets come from independent raw market metadata, never the rendered
// list or its own derived/filter state. Empty matches are legitimate.
export function assertPerpSearchResultSet(catalog, results, query, config) {
  const universe = catalog.filter((r) => !r.spot);
  assert.ok(
    universe.length > 0,
    "Independent perpetual market catalog required",
  );
  const q = query.trim().slice(0, 64).toLowerCase();
  const expected = universe
    .filter(
      (r) =>
        r.coin.toLowerCase().includes(q) || aliasMatches(r.coin, q, config),
    )
    .map((r) => r.coin)
    .sort();
  assert.ok(
    results.every((r) => !r.spot),
    "Perp search cannot contain spot rows",
  );
  assert.deepEqual(
    results.map((r) => r.coin).sort(),
    expected,
    "Rendered full search set must equal independent market metadata/config intersection",
  );
}

// Caller resolves React's committed branch before invoking this projection.
// Return the owner's primitive string hook states; do not guess a hook index or
// accept a matching string from an unrelated component.
export function projectSelectorStringStates(start) {
  for (let f = start; f; f = f.return) {
    const name = f.type?.name || f.type?.displayName;
    if (name !== "BasePerpTokenSelectorContent") continue;
    const values = [];
    for (let h = f.memoizedState, i = 0; h && i < 500; h = h.next, i++) {
      if (typeof h.memoizedState === "string") values.push(h.memoizedState);
    }
    return values;
  }
  throw Error("Committed BasePerpTokenSelectorContent owner unavailable");
}

export async function withSearchPageErrors(page, check) {
  const errors = [];
  const observe = (error) => errors.push(error.message);
  page.on("pageerror", observe);
  try {
    const result = await check();
    assert.deepEqual(
      errors,
      [],
      "Search flow must not emit an uncaught page error",
    );
    return result;
  } finally {
    page.off("pageerror", observe);
  }
}

// Only All is fixed. Every other category (including Hot/New) comes from the
// published catalog. Normalize invalid rows/IDs independently from the UI.
export function expectedSearchCategories(serverTabs) {
  const reserved = new Set(["favorites", "all", "perps", "spot"]);
  const seen = new Set();
  const categories = [{ tabId: "perps", name: "全部", tokens: [] }];
  for (const raw of serverTabs ?? []) {
    const tabId = raw?.tabId?.trim(),
      name = raw?.name?.trim();
    if (!tabId || !name) continue;
    const identity = tabId.toLowerCase();
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (!reserved.has(identity))
      categories.push({
        tabId,
        name,
        tokens: [
          ...new Set(
            Array.isArray(raw.tokens)
              ? raw.tokens.map((t) => t.trim()).filter(Boolean)
              : [],
          ),
        ],
      });
  }
  return categories;
}

// Manual search §§1/3/6: a keyword searches the whole selected asset type;
// clearing it restores that category. Compare canonical identities, not labels.
export function assertSelectorResultSet(catalog, results, {primary, secondary, query, config}) {
  assert.ok(['永续合约','现货'].includes(primary), `Unsupported search scope ${primary}`);
  const spot = primary === '现货';
  const universe = catalog.filter(r => r.spot === spot);
  assert.ok(universe.length > 0, `Independent ${primary} catalog required`);
  const q = query.trim().slice(0,64).toLowerCase();
  let expected = universe;
  if (q) expected = universe.filter(r => spot
    ? [r.name, r.base, `${r.base}/${r.quote}`].some(value => value?.toLowerCase().includes(q))
    : r.coin.toLowerCase().includes(q) || aliasMatches(r.coin,q,config));
  else if (!spot && secondary !== '全部') {
    const category = expectedSearchCategories(config.tokenSelectorTabs).find(t => t.name === secondary);
    assert.ok(category, `Independent configured category required: ${secondary}`);
    expected = universe.filter(r => category.tokens.includes(r.coin));
  }
  assert.ok(results.every(r => r.spot === spot), `${primary} cannot contain another asset type`);
  assert.deepEqual(results.map(r=>r.coin).sort(), expected.map(r=>r.coin).sort(),
    `Full ${primary}/${secondary ?? '-'} result set for ${JSON.stringify(query)}`);
  return expected.map(r=>r.coin);
}

// Only inputs to this assertion belong to its stability window. A changing
// Hot category cannot invalidate an unrelated typed query or the All catalog.
export function searchConfigIdentity(config,{primary,secondary,query}) {
  return JSON.stringify({
    hip3Dexs:primary==='永续合约'?config.hip3Dexs:undefined,
    aliases:primary==='永续合约'&&query.trim()?config.tokenSearchAliases:undefined,
    category:primary==='永续合约'&&!query.trim()&&secondary!=='全部'
      ?expectedSearchCategories(config.tokenSelectorTabs).find(t=>t.name===secondary):undefined,
  });
}

// Diagnostic only: prove that the raw sorting/eligibility snapshot and the
// independent public response describe the same sample. It never supplies the
// expected rows; those still come from independent market metadata.
export function projectSpotSearchSnapshot(start) {
  for(let f=start;f;f=f.return) {
    if((f.type?.name||f.type?.displayName)!=='BasePerpTokenSelectorContent')continue;
    const candidates=[];
    for(let h=f.memoizedState,n=0;h&&n<3000;h=h.next,n++) {
      const value=h.memoizedState;
      if(!value||typeof value!=='object'||Array.isArray(value))continue;
      const entries=Object.entries(value);
      if(entries.length&&entries.every(([,v])=>v&&typeof v==='object')&&
        entries.some(([,v])=>'dayNtlVlm'in v&&'markPx'in v))
        candidates.push(entries.map(([coin,v])=>({coin,dayNtlVlm:v.dayNtlVlm??null})));
    }
    if(candidates.length!==1)throw Error('Unique raw spot search snapshot unavailable');
    return candidates[0];
  }
  throw Error('Committed spot search owner unavailable');
}
export function assertSpotSearchWindow({catalog,eligible,snapshot,query}) {
  const q=query.trim().slice(0,64).toLowerCase();
  const matches=r=>[r.name,r.base,`${r.base}/${r.quote}`].some(v=>v?.toLowerCase().includes(q));
  const relevant=snapshot.filter(r=>catalog.some(c=>c.coin===r.coin));
  assert.ok(relevant.length>0&&relevant.every(r=>Number.isFinite(Number(r.dayNtlVlm))&&Number(r.dayNtlVlm)>=0),'Readable raw spot snapshot volumes required');
  const volumes=new Map(snapshot.map(r=>[r.coin,Number(r.dayNtlVlm)]));
  assert.equal(volumes.size,snapshot.length,'Unique raw spot snapshot identities required');
  const hasVolume=catalog.some(r=>volumes.get(r.coin)>0);
  const applied=catalog.filter(r=>matches(r)&&(!hasVolume||volumes.get(r.coin)>=1000)).map(r=>r.coin).sort();
  const independent=eligible.filter(matches).map(r=>r.coin).sort();
  if(JSON.stringify(applied)!==JSON.stringify(independent))throw Object.assign(
    Error('Raw applied spot volume snapshot and independent eligibility window differ; no product verdict'),
    {code:'PERPS_SAMPLE_UNAVAILABLE',failureCategory:'sample',expected:independent,actual:applied});
}

export function projectFavoriteSearchPreferences(start) {
  const names={perpTokenFavoritesPersistAtom:'perps',spotTokenFavoritesPersistAtom:'spots'};
  for(let f=start;f;f=f.return) {
    if((f.type?.name||f.type?.displayName)!=='BasePerpTokenSelectorContent')continue;
    const result={};
    for(let h=f.memoizedState,n=0;h&&n<3000;h=h.next,n++) {
      const value=h.memoizedState,key=names[value?.[2]?.name];if(!key)continue;
      const favorites=value[0]?.favorites;
      if(!Array.isArray(favorites)||favorites.some(v=>typeof v!=='string')||new Set(favorites).size!==favorites.length)throw Error('Readable unique persisted favorite identities required');
      if(result[key]&&JSON.stringify(result[key])!==JSON.stringify(favorites))throw Error('Favorite preference bindings disagree');
      result[key]=favorites;
    }
    if(!result.perps||!result.spots)throw Error('Both persisted favorite modes required');
    return result;
  }
  throw Error('Committed favorite selector owner unavailable');
}
export function assertFavoriteSearchResultSet(catalog,results,query,preferences,config) {
  const q=query.trim().slice(0,64).toLowerCase();
  const wanted=new Set([...preferences.perps.map(c=>'perp:'+c),...preferences.spots.map(c=>'spot:'+c)]);
  const key=r=>`${r.spot?'spot':'perp'}:${r.coin}`;
  for(const coin of wanted)if(catalog.filter(r=>key(r)===coin).length!==1)throw Object.assign(Error('Saved favorite lacks a unique independent market identity'),{code:'PERPS_SAMPLE_UNAVAILABLE'});
  const expected=catalog.filter(r=>wanted.has(key(r))&&(!q||(r.spot
    ?[r.name,r.base,`${r.base}/${r.quote}`].some(v=>v?.toLowerCase().includes(q))
    :r.coin.toLowerCase().includes(q)||aliasMatches(r.coin,q,config)))).map(key).sort();
  assert.deepEqual(results.map(key).sort(),expected,'Full favorite results equal persisted identities joined with independent metadata and matching rules');
  return expected;
}
