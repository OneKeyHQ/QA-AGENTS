import assert from 'node:assert/strict';
// Desktop spot mounts one active-side button. Read both real sides through the
// public side toggle, and restore it; never click the order button itself.
export async function readBboPriceSides({read,selectSide,poll,coin}) {
  const initial=await poll(read,vs=>vs.length>0&&vs.every(s=>s.coin===coin),'BBO canonical instrument committed');
  const spot=initial[0].spot;assert.ok(initial.every(s=>s.spot===spot),'One BBO instrument mode');
  const ready=vs=>vs.every(s=>s.coin===coin&&s.spot===spot&&s.priceError===null&&Number(s.price)>0&&s.books.length===1);
  if(!spot){
    const sides=await poll(read,vs=>vs.length===2&&ready(vs),'Both perpetual BBO sides and raw quotes ready');
    assert.deepEqual(sides.map(s=>s.side).sort(),['long','short']);return sides;
  }
  assert.equal(initial.length,1,'One active Desktop spot side');
  const original=initial[0].side;assert.ok(['long','short'].includes(original));
  const sides=[];let primary;
  try {
    for(const side of ['long','short']){
      await selectSide(side);
      const values=await poll(read,vs=>vs.length===1&&vs[0].side===side&&ready(vs),`Spot ${side} BBO and raw quote ready`);
      sides.push(values[0]);
    }
    assert.deepEqual(sides.map(s=>s.side),['long','short']);return sides;
  }catch(e){primary=e;throw e;}
  finally {
    try {
      await selectSide(original);
      await poll(read,vs=>vs.length===1&&vs[0].coin===coin&&vs[0].spot===true&&vs[0].side===original,'Original Desktop spot side restored');
    }catch(e){throw Object.assign(new Error(`恢复BBO现货买卖方向: ${e.message}${primary?`; 原异常: ${primary.message}`:''}`,{cause:e}),{fatalRestore:true});}
  }
}
