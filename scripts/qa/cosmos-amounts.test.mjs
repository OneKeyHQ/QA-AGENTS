import test from 'node:test';
import assert from 'node:assert/strict';

const checks = () => import('../../src/tests/shared/transfer/cosmos/checks.mjs');

test('未批准或精度不符的预留口径不能误算，按最小单位向上取整', async () => {
  const { reserveUnits } = await checks();
  const terms = JSON.stringify({AKT:{ratio:'1.2',decimals:6,source:'fixture-v1'}});
  assert.throws(() => reserveUnits('AKT','0.1',6,''),{blocked:true});
  assert.throws(() => reserveUnits('AKT','0.1',8,terms),{blocked:true});
  assert.throws(() => reserveUnits('JUNO','0.1',6,terms),{blocked:true});
  assert.equal(reserveUnits('AKT','0.000001',6,terms),2n);
  assert.equal(reserveUnits('AKT','0.000010',6,terms),12n);
});

test('金额按最小单位对账，超出 JS 安全整数仍能区分相邻金额', async () => {
  const { toUnits, formatUnits, assertAmount, maxUnits } = await checks();
  assert.equal(toUnits('9007199254.740993', 6), 9007199254740993n);
  assert.equal(formatUnits(9007199254740993n, 6), '9007199254.740993');
  assert.equal(formatUnits(10n, 0), '10');
  assert.equal(formatUnits(1000n, 6), '0.001');
  assert.equal(toUnits('0.0010000', 6), 1000n);
  for (const x of ['1.0000001', '1e-8', '1,2', '1.', '0.1 AKT', '-1', '', '0.00…', 1.1]) {
    assert.throws(() => toUnits(x, 6));
  }
  assert.throws(() => assertAmount('9007199254.740993', '9007199254.740992', 6));
  assert.throws(() => maxUnits(10n, -1n));
  for (const [balance, expected] of [[9n,0n],[10n,0n],[11n,1n]]) {
    assert.equal(maxUnits(balance,10n),expected);
  }
});

test('预览金额不一致应阻止后续动作，缺少独立预期不能通过', async () => {
  const { verifyPreview } = await checks();
  const row = { amount:'0.001', fee:'0.00001' };
  const expected = { amount:'0.001', decimals:6 };
  assert.doesNotThrow(() => verifyPreview(row,expected));
  assert.throws(() => verifyPreview({...row, amount:'0.002'},expected),
    {expected:'0.001',actual:'0.002'});
  assert.throws(() => verifyPreview({...row,amount:'0'}, {amount:'0'}));
  assert.throws(() => verifyPreview(row,{amount:'Max'}),{blocked:true});
  assert.throws(() => verifyPreview({...row,fee:''}, expected),{blocked:true});
  for (const fee of ['NaN', '0.0000001', '0.1…']) {
    assert.throws(() => verifyPreview({...row,fee}, expected));
  }
  assert.throws(() => verifyPreview({...row,amount:'0.000009'},
    {amount:'Max',balance:20n,reserve:12n,decimals:6}));
  assert.doesNotThrow(() => verifyPreview({...row,amount:'0.000008'},
    {amount:'Max',balance:20n,reserve:12n,decimals:6}));
});

test('预览探索固定种子可复现，合法输入有上限，事件只允许预览域', async () => {
  const { previewAmounts,previewPaths,toUnits }=await checks();
  assert.deepEqual(previewAmounts({balance:4n,reserve:4n}),[]);
  const args = {balance:100000n,reserve:50n,seed:71};
  const amounts=previewAmounts(args);
  assert.deepEqual(amounts,previewAmounts(args));
  assert.ok(amounts.length > 0 && amounts.length <= 5);
  assert.ok(amounts.every(x=>toUnits(x)>0n && toUnits(x)<=99950n));
  const paths=previewPaths(71);
  assert.deepEqual(paths,previewPaths(71));
  assert.ok(paths.length>0 && paths.length<=3);
  for (const path of paths) {
    assert.equal(path[0],'preview');
    assert.equal(path.at(-1),'cancel');
    assert.ok(path.every(op=>['preview','fee','back','cancel'].includes(op)));
  }
});
