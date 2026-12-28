'use strict';
// Classification is search metadata only: it never changes any task snapshot/results.
window.QARunCategory=(()=>{
 const models=['Mini','Classic','Classic 1S','Pure','Touch','Pro','Pro2','Neo','Other'];
 const uiModels=models.filter(m=>m!=='Neo').map(m=>m==='Pro2'?'Pro2/Neo':m);
 const labels={app:'APP',hw:'HW',unclassified:'未分类',Other:'其他'};
 const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const validModels=values=>models.filter(m=>Array.isArray(values)&&(values.includes(m)||(['Pro2','Neo'].includes(m)&&values.includes('Pro2/Neo'))));
 const displayModels=values=>uiModels.filter(m=>m==='Pro2/Neo'?values.some(x=>['Pro2','Neo'].includes(x)):values.includes(m));
 function infer(text){
  const t=String(text??'').normalize('NFKC');const found=[];
  const patterns=[['Mini',/\bmini\b/i],['Classic 1S',/(?:classic\s*1s|\b1s\b)/i],['Classic',/\bclassic\b(?!\s*1s)/i],['Pure',/\bpure\b/i],['Touch',/\btouch\b/i],['Pro2',/\bpro\s*2\b/i],['Pro',/\bpro\b(?!\s*2)/i],['Neo',/\bneo\b/i]];
  for(const [model,re] of patterns)if(re.test(t))found.push(model);
  if(found.length||/(?:\bHW\b|硬件|固件)/i.test(t))return {run_category:'hw',hardware_models:validModels(found),inferred:true};
  if(/\bAPP\b|客户端|软件钱包/i.test(t))return {run_category:'app',hardware_models:[],inferred:true};
  return {run_category:'unclassified',hardware_models:[],inferred:true};
 }
 function get(run){
  if(!['app','hw','unclassified'].includes(run?.run_category))return infer(run?.title);
  let values=run.hardware_models;try{if(typeof values==='string')values=JSON.parse(values)}catch{values=[]}
  return {run_category:run.run_category,hardware_models:run.run_category==='hw'?validModels(values):[],inferred:false};
 }
 function label(run){const v=get(run);return labels[v.run_category]+(v.hardware_models.length?' · '+displayModels(v.hardware_models).map(m=>labels[m]||m).join(' / '):'')}
 function matches(run,category,model){const v=get(run);return (!category||v.run_category===category)&&(!model||(v.run_category==='hw'&&(model==='Pro2/Neo'?v.hardware_models.some(m=>['Pro2','Neo'].includes(m)):v.hardware_models.includes(model))))}
 function categoryOptions(selected='',all=false){return (all?'<option value="">全部分类</option>':'')+['app','hw','unclassified'].map(k=>'<option value="'+k+'" '+(selected===k?'selected':'')+'>'+labels[k]+'</option>').join('')}
 function modelOptions(selected=''){return '<option value="">全部型号</option>'+uiModels.map(k=>'<option value="'+k+'" '+(selected===k?'selected':'')+'>'+safe(labels[k]||k)+'</option>').join('')}
 function fields(prefix,run){
  const v=get(run||{});return '<div class="runClassification"><label>任务分类<select id="'+prefix+'Category">'+categoryOptions(v.run_category)+'</select></label><fieldset id="'+prefix+'Models" class="hardwareModels" '+(v.run_category==='hw'?'':'hidden')+'><legend>硬件型号（可多选）</legend><div>'+uiModels.map(k=>'<label><input type="checkbox" value="'+safe(k)+'" '+(displayModels(v.hardware_models).includes(k)?'checked':'')+'>'+safe(labels[k]||k)+'</label>').join('')+'</div></fieldset></div>';
 }
 function bind(prefix){const c=document.getElementById(prefix+'Category'),m=document.getElementById(prefix+'Models');if(!c||!m)return;c.onchange=()=>{m.hidden=c.value!=='hw'};}
 function read(prefix){const category=document.getElementById(prefix+'Category').value;return {run_category:category,hardware_models:category==='hw'?validModels([...document.querySelectorAll('#'+prefix+'Models input:checked')].map(x=>x.value)):[]}}
 function same(a,b){return a.run_category===b.run_category&&JSON.stringify(validModels(a.hardware_models))===JSON.stringify(validModels(b.hardware_models))}
 return {get,label,matches,categoryOptions,modelOptions,fields,bind,read,same,models};
})();
