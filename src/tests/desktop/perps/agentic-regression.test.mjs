import {desktopConfigRequestHeaders} from '../../shared/perps/desktop-config-headers.mjs';
// Formal Desktop scenario-skill entry. Original case IDs remain nested evidence,
// never duplicate Dashboard registrations or inflate manual coverage.
import {runAgenticRegression,REGRESSION_ID} from '../../shared/perps/agentic-regression.mjs';
import {runNonOrderCLI} from '../../shared/perps/non-order-ui.mjs';
import {runPreconditions} from '../../helpers/preconditions.mjs';
export const platform='desktop';
export const displayName='AI非下单回归';
export const testCases=[{id:REGRESSION_ID,name:'Perps非下单场景AI编排、原断言与恢复',fn:page=>runAgenticRegression(page)}];
let preReport;
export async function setup(page){await desktopConfigRequestHeaders(page);preReport??=await runPreconditions(page,[REGRESSION_ID]);if(!preReport.canRun)throw Error('Perps前置失败，禁止进入AI队列');return preReport;}
export const run=()=>runNonOrderCLI({testCases,setup,platform});
if(process.argv[1]&&import.meta.url===`file://${process.argv[1]}`)run().then(r=>process.exit(r.status==='passed'?0:1)).catch(e=>{console.error(e);process.exit(1);});
