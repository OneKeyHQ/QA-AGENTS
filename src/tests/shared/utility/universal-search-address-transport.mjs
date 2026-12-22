// Observe/intercept only address validation, never wallet writes or signatures.
import assert from 'node:assert/strict';
const paths=new Set(['/wallet/v1/account/validate-address','/wallet/v1/account/validate-address-batch']);
export function matchesAddressValidation(request,query){
 try{const url=new URL(request.url());if(!paths.has(url.pathname))return false;let address=url.searchParams.get('accountAddress');if(address===null){const body=request.postDataJSON?.();address=body?.accountAddress;}return typeof address==='string'&&address===query.trim();}catch{return false;}
}
export async function routeAddressValidationFault(page,mode,{query}){
 assert.ok(['abort','timeout'].includes(mode),'Supported validation fault');assert.equal(typeof query,'string');
 const pattern='**/wallet/v1/account/validate-address*';let hits=0;
 const handler=async route=>{if(!matchesAddressValidation(route.request(),query)){await route.fallback();return;}hits++;await route.abort(mode==='timeout'?'timedout':'failed');};
 await page.route(pattern,handler);
 return {get hits(){return hits;},async restore(){await page.unroute(pattern,handler);}};
}
export function observeAddressValidation(page,query){
 const seen=new WeakSet(),pending=new Set();let requests=0,responses=0,successes=0;
 const onRequest=request=>{if(matchesAddressValidation(request,query)){seen.add(request);requests++;}};
 const onResponse=response=>{if(!seen.has(response.request()))return;responses++;const work=(async()=>{try{if(response.ok()){const body=await response.json();if(body.code===0)successes++;}}catch{/* unreadable responses cannot prove recovery */}})();pending.add(work);void work.finally(()=>pending.delete(work));};
 page.on('request',onRequest);page.on('response',onResponse);
 return {async snapshot(){await Promise.all([...pending]);return {requests,responses,successes};},dispose(){page.off('request',onRequest);page.off('response',onResponse);}};
}
