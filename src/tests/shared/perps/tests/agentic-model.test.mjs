import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgentDecider } from '../agentic-model.mjs';

const request={goal:'中文搜索',remaining:['ZH'],state:{pickerOpen:false},limits:{remainingMs:1000}};
test('bridge passes current public state to the caller and accepts only the matching reply',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'perps-ai-'));
  try {
    const decision={actions:[{skill:'search_perp',args:{query:'比特'}}],finish:false};
    const decide=createAgentDecider({directory,env:{PERPS_AGENT_PROVIDER:'bridge'},log:line=>{
      const path=line.slice('AI_REQUEST '.length),message=JSON.parse(readFileSync(path,'utf8'));
      assert.deepEqual(message.request,request);
      assert.equal(statSync(path).mode & 0o777,0o600);
      writeFileSync(message.replyPath,JSON.stringify({requestId:message.requestId,decision}));
    }});
    assert.deepEqual(await decide(request),decision);
  } finally {rmSync(directory,{recursive:true,force:true});}
});
test('bridge refuses a reply from another run and never invents a fallback decision',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'perps-ai-'));
  try {
    const decide=createAgentDecider({directory,env:{},log:line=>{
      const message=JSON.parse(readFileSync(line.slice('AI_REQUEST '.length),'utf8'));
      writeFileSync(message.replyPath,JSON.stringify({requestId:'another-run',decision:{actions:[]}}));
    }});
    await assert.rejects(decide(request),/identity mismatch/);
    await assert.rejects(createAgentDecider({directory,env:{},log:()=>{}})({...request,limits:{remainingMs:1}}),/unavailable within budget/);
  } finally {rmSync(directory,{recursive:true,force:true});}
});
test('provider configuration errors do not silently use a canned planner',async()=>{
  assert.throws(()=>createAgentDecider({env:{PERPS_AGENT_PROVIDER:'unknown'}}),/Unsupported/);
  await assert.rejects(createAgentDecider({env:{PERPS_AGENT_PROVIDER:'openai'}})(request),/requires/);
});
