import test from 'node:test';import assert from 'node:assert/strict';
import {scenarioPermission,loadAgenticCatalog} from '../agentic-catalog.mjs';
test('public-only batch cannot obtain position, account, remote-setting or final-submit skills',()=>{
 assert.equal(scenarioPermission('form-boundaries','PERPS-DESKTOP-FORM-001',['D08-33']),'submission');
 assert.equal(scenarioPermission('form-boundaries','PERPS-DESKTOP-FORM-001',['D08-16']),'public');
 assert.equal(scenarioPermission('bbo-boundaries','PERPS-DESKTOP-BBO-002',['D01-45']),'account');
 assert.equal(scenarioPermission('limit-preview-boundaries','PERPS-DESKTOP-LIMIT-PREVIEW-001',['D12-45']),'account');
 assert.equal(scenarioPermission('input-validation','PERPS-FORM-013'),'account');
 assert.equal(scenarioPermission('dust-settings','PERPS-SETTINGS-002'),'remote-setting');
 assert.equal(scenarioPermission('chart-validation-boundaries','X',['D12-76']),'submission');
 assert.throws(()=>scenarioPermission('unreviewed','X'),/Unreviewed/);
});
test('catalog points at real executable functions and preserves excluded original IDs instead of dropping them',async()=>{
 const c=await loadAgenticCatalog(null,{modules:['form-boundaries','input-validation','dust-settings','chart-validation-boundaries']});
 assert.ok(c.tasks.length>0);assert.ok(c.tasks.every(t=>typeof t.run==='function'&&t.permission==='public'));
 assert.ok(c.excluded.some(t=>t.manualIds.includes('D08-33')));
 assert.ok(c.excluded.some(t=>t.sourceId==='PERPS-FORM-013'));
 assert.ok(c.excluded.some(t=>t.sourceId==='PERPS-SETTINGS-002'));
 assert.equal(new Set([...c.tasks,...c.excluded].map(t=>t.id)).size,c.tasks.length+c.excluded.length);
 await assert.rejects(loadAgenticCatalog(null,{modules:['../../unsafe']}),/Unknown module/);
});

test('targeted reruns narrow the reviewed skills and cannot authorize an excluded setting',async()=>{
 const c=await loadAgenticCatalog(null,{modules:['bbo-boundaries'],skills:['PERPS-DESKTOP-BBO-001__D01-20']});assert.equal(c.tasks.length,1);
 await assert.rejects(loadAgenticCatalog(null,{modules:['dust-settings'],skills:['PERPS-SETTINGS-002']}),/unauthorized/);
 await assert.rejects(loadAgenticCatalog(null,{skills:[]}),/selection/);
});
