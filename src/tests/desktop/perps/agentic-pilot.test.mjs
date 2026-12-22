import {desktopConfigRequestHeaders} from '../../shared/perps/desktop-config-headers.mjs';
// Approved Desktop public-search/local-favorite AI pilot. No trading operations.
import { runPerpsAgenticPilot,PILOT_ID } from '../../shared/perps/agentic-pilot.mjs';
import { decoratePerpsCases } from '../../shared/perps/execution-evidence.mjs';
import { runNonOrderCLI } from '../../shared/perps/non-order-ui.mjs';
import { runPreconditions } from '../../helpers/preconditions.mjs';
export const platform='desktop';
export const displayName='AI搜索与收藏试点';
export const testCases=decoratePerpsCases([{id:PILOT_ID,name:'AI协调中文搜索、BTC收藏重开与取消',fn:page=>runPerpsAgenticPilot(page)}]);
let preReport;
export async function setup(page){await desktopConfigRequestHeaders(page);preReport??=await runPreconditions(page,[PILOT_ID]);if(preReport.canRun===false)throw Error('AI试点前置阻塞，禁止继续操作UI');return preReport;}
export const run=()=>runNonOrderCLI({testCases,setup,platform});
if(process.argv[1] && import.meta.url===`file://${process.argv[1]}`)run().then(r=>process.exit(r.failed?1:0)).catch(e=>{console.error(e);process.exit(1);});
