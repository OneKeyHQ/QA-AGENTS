// A perp-only assertion must not fetch or depend on unrelated spot contexts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {marketCatalog} from './market-identity.mjs';
import {perpMarketOracle,spotMarketOracle,eligibleSpotMarkets} from './public-market-oracle.mjs';
export async function loadSearchMarketWindow(primary,config,{perps=perpMarketOracle,spots=spotMarketOracle}={}) {
  assert.ok(['永续合约','现货'].includes(primary),'Independent search asset scope required');
  if(primary==='永续合约'){const catalog=marketCatalog(await perps(config.hip3Dexs??[]),[],{});return {catalog,eligible:catalog};}
  const names=JSON.parse(readFileSync(new URL('./data/spot-display-names.json',import.meta.url))).names;
  const markets=await spots();
  return {catalog:marketCatalog([],markets,names),eligible:marketCatalog([],eligibleSpotMarkets(markets),names)};
}

export async function loadSearchMarketCatalog(primary,config,options) {
  return (await loadSearchMarketWindow(primary,config,options)).eligible;
}
