'use strict';
(() => {
 const $=id=>document.getElementById(id),fa=n=>Number(n||0).toLocaleString('fa-IR');
 const api=window.lml,invoke=async(method,data={})=>{if(!api?.invoke)throw Error('این فقط پیش‌نمایش رابط است.');return api.invoke(method,data);};
 const errorText=e=>String(e?.message||'عملیات انجام نشد.').replace(/^.*?Error:\s*/,'').slice(0,220);
 const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el;};
 const button=(label,cls,handler)=>{const el=text('button',label,cls);el.type='button';el.addEventListener('click',handler);return el;};
 let regionNames;try{regionNames=new Intl.DisplayNames(['fa'],{type:'region'});}catch{}
 const countryName=code=>{try{return regionNames?.of(code)||code;}catch{return code;}};
 // Country flag of the scanned or tested address.
 const flagFor=code=>{
  const box=document.createElement('span');box.className='lab-flag';
  if(/^[A-Z]{2}$/.test(code||'')){
   const img=document.createElement('img');img.src=`assets/flags/${code.toLowerCase()}.svg`;img.alt=code;
   img.addEventListener('error',()=>{box.replaceChildren();box.textContent='◌';});box.append(img);
   box.title=`${countryName(code)} · ${code}`;
  }else{box.textContent='◌';box.title='کشور مشخص نیست';}
  return box;
 };
 function updateCountry(select,items){
  const previous=select.value,codes=[...new Set(items.map(r=>r.countryCode).filter(c=>/^[A-Z]{2}$/.test(c||'')))].sort();
  const signature=codes.join(',');if(select.dataset.signature===signature)return;
  select.dataset.signature=signature;select.replaceChildren(new Option('همهٔ کشورها',''),new Option('نامشخص','unknown'),...codes.map(c=>new Option(`${countryName(c)} · ${c}`,c)));
  select.value=previous;if(select.selectedIndex<0)select.value='';
 }

 // --- scanners ---------------------------------------------------------------
 // Two scanners are offered: the LML fast scanner, which is the user's own
 // in-process implementation, and the SenPai scanner by MatinSenPai. The other
 // independent engines were removed, so their state and their IPC calls are
 // gone.
 const descriptions={
  lml:['LML Scan · اسکنر سریع','اسکنر بومی برنامه: تا رسیدن به تعداد درخواستی نتیجهٔ سالم ادامه می‌دهد، گواهی HTTPS را خودش بررسی می‌کند و پرچم کشور هر IP را نشان می‌دهد.']};
 let senpaiRunning=false;
 // An error stays visible until the next scan starts; a re-render never hides it.
 let statusError='';
 let fast={running:false,engine:'lml',results:[],status:'idle',message:'',tested:0,total:0,found:0},fastRevision=-1;
 function acceptFast(v){if(!v||!Array.isArray(v.results))return;if(Number.isFinite(v.revision)&&v.revision<fastRevision)return;if(Number.isFinite(v.revision))fastRevision=v.revision;fast=v;renderExtra();}
 function changeEngine(){
  const engine=$('lab-scanner-engine').value,isSenpai=engine==='senpai';
  $('lab-senpai-view').classList.toggle('hidden',!isSenpai);
  $('lab-lml-view').classList.toggle('hidden',isSenpai);
  if(!isSenpai){
   const [title,description]=descriptions[engine]||descriptions.lml;
   $('lab-scanner-title').textContent=title;$('lab-scanner-description').textContent=description;
  }
  renderExtra();
 }
 function renderExtra(){
  const engine=$('lab-scanner-engine').value;
  const isSenpai=engine==='senpai';
  const rows=!isSenpai?(fast.results||[]):[];
  $('lab-scanner-engine').disabled=!!fast.running||senpaiRunning;
  if(isSenpai)return;
  $('lab-status').textContent=statusError||(fast.message||'آمادهٔ شروع اسکن.');
  $('lab-progress').textContent=fast.total?`${fa(fast.tested)} از ${fa(fast.total)} آزمون · ${fa(rows.length)} نتیجهٔ تأییدشده`:'';
  $('lab-count-label').textContent=`${fa(rows.length)} مورد`;
  $('lab-start').disabled=!!fast.running||senpaiRunning;
  $('lab-stop').classList.toggle('hidden',!fast.running);
  $('lab-copy-all').disabled=!!fast.running||!rows.length;
  $('lab-apply').disabled=!!fast.running||!rows.some(r=>r.kind==='cdn');
  const target=$('lab-results-list');target.replaceChildren();
  if(!rows.length)target.append(text('p',fast.running?'در حال اسکن؛ نتیجهٔ تأییدشده اینجا ظاهر می‌شود.':'هنوز نتیجهٔ تأییدشده‌ای وجود ندارد.'));
  for(const r of rows.slice(0,1000)){
   const row=document.createElement('div');row.className='lab-row';
   row.append(flagFor(r.countryCode));
   const d=document.createElement('div');d.className='lab-details';d.dir='ltr';
   const place=r.countryCode?`${countryName(r.countryCode)} · ${r.countryCode}`:'مکان نامشخص';
   d.append(text('strong',`${r.ip}:${r.port}`),text('small',`CDN · ${r.colo||'—'} · ${place}`));
   const ping=text('span',`${fa(r.latency)} ms`,'lab-ping');ping.dir='ltr';
   row.append(d,ping);target.append(row);
  }
 }
 const labOptions=()=>({engine:'lml',count:Number($('lab-count').value),workers:Number($('lab-workers').value),timeout:Number($('lab-timeout').value),domain:$('lab-domain').value,targets:$('lab-targets').value});
 $('lab-scanner-engine').addEventListener('change',changeEngine);
 $('lab-start').addEventListener('click',async()=>{
  statusError='';
  try{acceptFast(await invoke('fastScanStart',labOptions()));}catch(e){statusError=errorText(e);renderExtra();}
 });
 $('lab-stop').addEventListener('click',async()=>{
  try{acceptFast(await invoke('fastScanStop'));}catch(e){statusError=errorText(e);renderExtra();}
 });
 $('lab-copy-all').addEventListener('click',async()=>{
  const rows=(fast.results||[]);
  try{
   const r=await invoke('fastScanCopy',{ids:rows.map(x=>x.id)});
   $('lab-status').textContent=`${fa(r.count)} نتیجه کپی شد.`;
  }catch(e){statusError=errorText(e);renderExtra();}
 });
 $('lab-apply').addEventListener('click',async()=>{
  const rows=(fast.results||[]);
  const ids=rows.filter(x=>x.kind==='cdn'&&/^\d+\.\d+\.\d+\.\d+:443$/.test(x.id||'')).slice(0,10).map(x=>x.id);
  try{
   const r=await invoke('lmlProfileApply',{ids});
   $('lab-status').textContent=`${fa(r.applied||0)} IP به پروفایل تمیز افزوده شد.`;
  }catch(e){statusError=errorText(e);renderExtra();}
 });
 $('lab-profile-clear').addEventListener('click',async()=>{
  try{await invoke('lmlProfileClear');$('lab-status').textContent='پروفایل تمیز پاک شد.';}catch(e){statusError=errorText(e);renderExtra();}
 });
 $('lab-cache').addEventListener('click',async()=>{
  try{
   const status=await invoke('fastScanStatus');
   const rows=status?.cached?.count||0;
   $('lab-status').textContent=rows?`${fa(rows)} IP از کش آخرین اسکن این دستگاه موجود است. برای استفاده، همان اسکن را دوباره اجرا کن یا از پروفایل تمیز استفاده کن.`:'کش خالی است.';
  }catch(e){statusError=errorText(e);renderExtra();}
 });
 api?.onSenpai?.(v=>{senpaiRunning=!!v?.running;renderExtra();});
 api?.onFastScanner?.(acceptFast);
 void invoke('fastScanStatus').then(acceptFast).catch(()=>{});
 changeEngine();
})();
