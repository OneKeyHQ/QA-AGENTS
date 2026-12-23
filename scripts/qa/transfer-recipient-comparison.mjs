// Paired observations only. A missing capability in an older test is not a
// failed probe. Only previously executable decisions are compared here.
import { pathToFileURL } from 'node:url';
import { verifyRecipient } from '../../src/tests/shared/transfer/generative/recipient.mjs';
import { probeLegacyRecipient } from './transfer-recipient-legacy.mjs';
import { recipientProfiles } from './transfer-recipient-plans.mjs';

export async function compareRecipientChecks() {
  const rows = [];
  for (const id of ['COSMOS-L28','EVM-001','TRON-002']) {
    const {chain,from,to,memo} = recipientProfiles.find(t=>t.id===id);
    const before = {from,to,memo:''};
    const cases = [
      ['correct','passed',before,before],
      ['wrong','failed',before,{...before,to:from}],
      ['middle','failed',before,{...before,to:to.slice(0,12)+(to[12]==='7'?'6':'7')+to.slice(13)}],
      ['truncated','blocked',before,{...before,to:to.slice(0,6)+'…'+to.slice(-4)}],
      ['residue','failed',before,{...before,memo:'上一笔 001'}],
    ];
    if (chain === 'cosmos') {
      const full = {from,to,memo};
      cases.push(['full','passed',full,full],
        ['changed','failed',full,{...full,memo:memo.slice(0,-2)+'🙂'}],
        ['unreadable','blocked',full,{...full,memo:null}]);
    }
    for (const [name,wanted,expected,actual] of cases) {
      const {ordinary,controlled} = await probeLegacyRecipient({chain,expected,actual});
      let current = 'passed';
      try { verifyRecipient(actual,expected); }
      catch (error) {
        if (error.name !== 'Error') throw error;
        current = error.blocked ? 'blocked' : 'failed';
      }
      rows.push({id,name,wanted,ordinary:ordinary?.status ?? null,previous:controlled.status,
        current,expected,actual});
    }
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = await compareRecipientChecks();
  console.log(JSON.stringify(rows,null,2));
  if (rows.some(r=>r.current !== r.wanted)) process.exitCode = 1;
}
