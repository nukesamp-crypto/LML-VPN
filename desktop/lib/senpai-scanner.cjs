'use strict';
// Genuine SenPai Scanner v1.1.1 scanjob behind a bounded, no-shell bridge.
const fs=require('node:fs/promises'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process');
const {sha256}=require('./thefeed.cjs');
const {isPublicIP}=require('./config-probe.cjs');
const SENPAI_SHA256='81f8c95fa1234b3d0c267f45a016778f90d7456e092a01fa2a8d7f6cb78559a8';
const MAX_RESULTS=20000;
const int=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
function scannerOptions(raw={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('تنظیمات اسکنر معتبر نیست.');
 const allowed=['count','workers','timeoutMs','ports','targets','topN','minSpeed','speedSize','gentle','requireWS','neighborScan','antiDpi','directOnly'];
 if(Object.keys(raw).some(k=>!allowed.includes(k)))throw Error('گزینهٔ ناشناخته در تنظیمات اسکنر.');
 const {count,workers,timeoutMs,ports,topN,minSpeed,speedSize}=raw;
 if(!int(count,1,20000)||!int(workers,1,200)||!int(timeoutMs,1000,60000)||!int(topN,0,20000))throw Error('تعداد، هم‌زمانی یا زمان انتظار نامعتبر است.');
 if(!Array.isArray(ports)||!ports.length||ports.length>6||ports.some(p=>!int(p,1,65535))||new Set(ports).size!==ports.length)throw Error('حداکثر شش پورت معتبر و متفاوت وارد کن.');
 if(typeof raw.targets!=='string'||raw.targets.length>400000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw.targets))throw Error('فهرست هدف معتبر نیست.');
 if(typeof minSpeed!=='number'||!Number.isFinite(minSpeed)||minSpeed<0||minSpeed>1000||!int(speedSize,131072,10485760))throw Error('تنظیمات سرعت نامعتبر است.');
 for(const field of ['gentle','requireWS','neighborScan','directOnly'])if(typeof raw[field]!=='boolean')throw Error('یکی از گزینه‌های اسکن معتبر نیست.');
 const a=raw.antiDpi,keys=['enabled','finalmask','fingerprint','alpn','cipherSuites'];
 if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!keys.includes(k))||typeof a.enabled!=='boolean')throw Error('تنظیمات Anti-DPI معتبر نیست.');
 for(const [k,max] of [['finalmask',8192],['fingerprint',100],['alpn',500],['cipherSuites',4096]])if(typeof a[k]!=='string'||a[k].length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(a[k]))throw Error('تنظیمات Anti-DPI معتبر نیست.');
 if(a.enabled){try{const mask=JSON.parse(a.finalmask);if(!mask||typeof mask!=='object'||Array.isArray(mask))throw Error();}catch{throw Error('Finalmask باید JSON معتبر باشد.');}}
 return {count,workers,timeoutMs,ports:[...ports],targets:raw.targets,topN,minSpeed,speedSize,gentle:raw.gentle,requireWS:raw.requireWS,neighborScan:raw.neighborScan,directOnly:raw.directOnly,antiDpi:{enabled:a.enabled,finalmask:a.finalmask,fingerprint:a.fingerprint,alpn:a.alpn,cipherSuites:a.cipherSuites}};
}
function safeNumber(value,min,max,fallback=0){return typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:fallback;}
function keyOf(ip,port){return net.isIP(ip)===6?`[${ip}]:${port}`:`${ip}:${port}`;}
class SenpaiScanner {
 constructor({binDir,dataDir,onChange=()=>{},devBinary=null,spawnProcess=spawn,hash=sha256,stopGraceMs=4500,killWaitMs=3000}){
  this.binDir=binDir;this.work=path.join(dataDir,'senpai-scan-tmp');this.resumeDir=path.join(dataDir,'senpai-resume');this.resumeFile=path.join(this.resumeDir,'scan-state.json');this.resumeMeta=path.join(this.resumeDir,'profile.json');this.onChange=onChange;this.devBinary=devBinary;this.spawn=spawnProcess;this.hash=hash;
  this.stopGraceMs=stopGraceMs;this.killWaitMs=killWaitMs;
  this.proc=null;this.exit=null;this.starting=null;this.stopJob=null;this.cleanupJob=Promise.resolve();this.gen=0;this.revision=0;this.rows=new Map();this.closed=false;this.pushTimer=null;
  this.state={running:false,status:'idle',phase:0,tested:0,total:0,healthy:0,speedDone:0,speedTotal:0,canResume:false,message:'برای شروع، تنظیمات را انتخاب کن.'};this.directOnly=false;
 }
 snapshot(){return {...this.state,results:[...this.rows.values()].sort((a,b)=>a.latency-b.latency||a.id.localeCompare(b.id)).slice(0,MAX_RESULTS).map(r=>({...r}))};}
 publish(patch={}){if(this.pushTimer){clearTimeout(this.pushTimer);this.pushTimer=null;}Object.assign(this.state,patch,{revision:++this.revision});this.onChange(this.snapshot());}
 publishSoon(patch={}){Object.assign(this.state,patch);if(this.pushTimer)return;this.pushTimer=setTimeout(()=>{this.pushTimer=null;if(!this.closed)this.publish();},150);this.pushTimer.unref?.();}
 cleanup(){this.cleanupJob=this.cleanupJob.catch(()=>{}).then(()=>fs.rm(this.work,{recursive:true,force:true})).catch(()=>{});return this.cleanupJob;}
 async readResume(){
  const [state,meta]=await Promise.all([fs.lstat(this.resumeFile),fs.lstat(this.resumeMeta)]);
  if(!state.isFile()||state.isSymbolicLink()||state.size<=0||state.size>64*1024*1024||!meta.isFile()||meta.isSymbolicLink()||meta.size<=0||meta.size>32768)throw Error('فایل ادامهٔ اسکن معتبر نیست.');
  return scannerOptions(JSON.parse(await fs.readFile(this.resumeMeta,'utf8')));
 }
 async refreshResume(){let canResume=false;try{await this.readResume();canResume=true;}catch{}if(this.state.canResume!==canResume)this.publish({canResume});return this.snapshot();}
 async status(){return this.refreshResume();}
 async discardResume(){if(this.proc||this.exit||this.starting||this.stopJob)throw Error('ابتدا اسکن فعلی را متوقف کن.');await fs.rm(this.resumeDir,{recursive:true,force:true});this.publish({canResume:false});return this.snapshot();}
 start(raw){return this.launch(raw,false);}
 speed(raw){return this.launch(raw,true);}
 resume(){
  if(this.closed)throw Error('اسکنر بسته شده است.');
  if(this.proc||this.exit||this.starting||this.stopJob)throw Error('ابتدا اسکن فعلی را متوقف کن.');
  const gen=++this.gen;const job=(async()=>{let options;try{options=await this.readResume();}catch{throw Error('ادامهٔ اسکن ذخیره‌شده در دسترس نیست.');}options.action='resume';return this._start(options,gen);})();this.starting=job;
  job.then(()=>{if(this.starting===job)this.starting=null;},()=>{if(this.starting===job)this.starting=null;});return job;
 }
 launch(raw,speed){
  if(this.closed)throw Error('اسکنر بسته شده است.');
  if(this.proc||this.exit||this.starting||this.stopJob)throw Error('ابتدا اسکن فعلی را متوقف کن.');
  const options=scannerOptions(raw);if(!speed&&options.directOnly&&!options.targets.trim())throw Error('برای آزمون مستقیم، فهرست IP را وارد کن.');options.action=speed?'speed':'scan';
  if(speed){
   const rows=this.snapshot().results;const selected=options.topN?rows.slice(0,options.topN):rows;
   if(!selected.length)throw Error('برای آزمون سرعت ابتدا IP پاسخ‌گو پیدا کن.');
   options.candidates=selected.map(r=>({ip:r.ip,port:r.port}));
  }
  const gen=++this.gen;const job=this._start(options,gen);this.starting=job;
  job.then(()=>{if(this.starting===job)this.starting=null;},()=>{if(this.starting===job)this.starting=null;});return job;
 }
 async _start(options,gen){
  if(options.action!=='speed')this.rows.clear();this.directOnly=options.action!=='speed'&&options.directOnly;this.publish({running:true,status:'starting',phase:0,tested:0,total:0,healthy:0,speedDone:0,speedTotal:0,canResume:false,message:'در حال آماده‌سازی SenPai Scanner…'});
  try{
   const exe=this.devBinary||path.join(this.binDir,'senpai-scanner.exe');
   if(!this.devBinary && await this.hash(exe)!==SENPAI_SHA256)throw Error('فایل اسکنر آسیب دیده یا تغییر کرده است؛ نصب را بررسی کن.');
   if(gen!==this.gen||this.closed)throw Error('اسکن لغو شد.');
   await this.cleanup();await fs.mkdir(this.work,{recursive:true,mode:0o700});
   if(gen!==this.gen||this.closed)throw Error('اسکن لغو شد.');
   if(options.action==='scan'){
    // A new scan replaces the old IP-only snapshot. Never store the pasted
    // target text or any config; upstream saves only the resolved IP pool.
    await fs.rm(this.resumeDir,{recursive:true,force:true});await fs.mkdir(this.resumeDir,{recursive:true,mode:0o700});
    const {action,candidates,...profile}=options;profile.targets='';
    await fs.writeFile(this.resumeMeta,JSON.stringify(profile),{mode:0o600,flag:'wx'});
   }
   if(gen!==this.gen||this.closed)throw Error('اسکن لغو شد.');
   const child=this.spawn(exe,[],{cwd:this.work,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,TMP:this.work,TEMP:this.work,TMPDIR:this.work}});
   this.proc=child;let buffer='',ended=false,failed=false,resolveExit;
   const exited=new Promise(resolve=>{resolveExit=resolve;});this.exit=exited;
   const finish=()=>{
    if(ended)return;ended=true;
    // Keep ownership until the OS has actually closed the process. In
    // particular, never remove its private work directory or start a new scan
    // merely because a terminate signal was sent.
    if(this.proc===child)this.proc=null;
    const stopping=this.state.status==='stopping',reported=this.state.status==='error';
    if(stopping||this.state.running)this.publish({running:false,status:stopping?'stopped':'error',message:stopping?'اسکن متوقف شد.':reported?this.state.message:(failed?'اجرای اسکنر ممکن نشد.':'اسکنر پیش از پایان متوقف شد.')});
    void (async()=>{try{await this.cleanup();await this.refreshResume();}finally{if(this.exit===exited)this.exit=null;resolveExit();}})();
   };
   child.stderr?.on('data',()=>{}); // Never expose paths or raw helper diagnostics.
   child.stdin?.on('error',()=>{});child.stdout?.on('error',()=>{});
   child.stdout?.setEncoding('utf8');child.stdout?.on('data',chunk=>{
    if(this.proc!==child)return;
    buffer+=chunk;if(buffer.length>1_000_000){try{child.kill('SIGKILL');}catch{}return;}
    let at;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);if(line.length>300000)continue;try{this.handle(JSON.parse(line));}catch{}}
   });
   // Node follows a spawn error with close; waiting for close also handles
   // later errors without falsely declaring a still-running child stopped.
   child.once('error',()=>{failed=true;});child.once('close',finish);
   // Options and targets are passed on stdin, never through process arguments.
   child.stdin.write(JSON.stringify(options)+'\n');
   if(gen!==this.gen){try{child.stdin.write('{"stop":true}\n');}catch{}this.publish({status:'stopping',message:'در حال توقف اسکن…'});}
   else this.publish({status:'scanning',message:options.action==='speed'?'آزمون سرعت مستقیم در حال انجام است…':'اسکن SenPai در حال انجام است…'});
   return this.snapshot();
  }catch(e){
   await this.cleanup();this.publish({running:false,status:gen!==this.gen?'stopped':'error',message:gen!==this.gen?'اسکن متوقف شد.':(e?.message||'راه‌اندازی اسکنر ممکن نشد.')});throw e;
  }
 }
 handle(m){
  if(!m||typeof m!=='object'||!this.proc)return;
  // Once cancellation is requested, late batches or errors must not undo
  // the user's stop intent or revive the progress display.
  if(this.state.status==='stopping'&&m.type!=='done')return;
  if(m.type==='phase'){this.publish({phase:int(m.phase,1,2)?m.phase:0});return;}
  if(m.type==='stats'){this.publish({tested:Math.max(this.state.tested,safeNumber(m.tested,0,123000)),healthy:Math.max(this.state.healthy,safeNumber(m.healthy,0,123000)),total:safeNumber(m.total,0,123000)});return;}
  if(m.type==='results'&&Array.isArray(m.rows)){
   for(const r of m.rows.slice(0,100)){
    const ip=typeof r?.ip==='string'?r.ip:'',port=r?.port;
    if(!isPublicIP(ip)||!int(port,1,65535)||!Number.isFinite(r.latency)||r.latency<0||r.latency>120000)continue;
    const id=keyOf(ip,port);if(!this.rows.has(id)&&this.rows.size>=MAX_RESULTS)continue;
    const old=this.rows.get(id)||{};
    this.rows.set(id,{...old,id,ip,port,latency:Math.max(1,Math.round(r.latency)),loss:safeNumber(r.loss,0,100),jitter:safeNumber(r.jitter,0,120000),colo:/^[A-Z0-9-]{1,12}$/.test(r.colo||'')?r.colo:'',ws:r.ws===true});
   }
   this.publishSoon();return;
  }
  if(m.type==='direct-speed'){
   const ip=typeof m.ip==='string'?m.ip:'',port=m.port,id=keyOf(ip,port);let row=this.rows.get(id);
   if(!row&&this.directOnly&&m.success===true&&isPublicIP(ip)&&int(port,1,65535)&&Number.isFinite(m.latency)&&m.latency>0&&this.rows.size<MAX_RESULTS){
    row={id,ip,port,latency:Math.max(1,Math.round(m.latency)),loss:null,jitter:null,colo:'',ws:false};
   }
   if(row&&isPublicIP(ip))this.rows.set(id,{...row,speedTested:true,speedSuccess:m.success===true,throughput:safeNumber(m.bytesPerSecond,0,1e12)});
   this.publishSoon({speedDone:Math.max(this.state.speedDone,safeNumber(m.done,0,123000)),speedTotal:safeNumber(m.total,0,123000)});return;
  }
  if(m.type==='error'){
   const msg={input:'تنظیمات اسکنر معتبر نیست.',targets:'هدف عمومی معتبری پیدا نشد؛ آدرس‌های محلی مجاز نیستند.', 'scan-failed':'اجرای اسکن یا آزمون سرعت مستقیم ناموفق بود.',resume:'فایل ادامهٔ اسکن نامعتبر است؛ اسکن تازه‌ای شروع کن.'}[m.code]||'اسکنر خطا گزارش کرد.';
   this.publish({status:'error',message:msg});return;
  }
  if(m.type==='done'){
   const cancelled=m.cancelled===true||this.state.status==='stopping',failed=m.failed===true||this.state.status==='error';
   this.publish({running:false,status:cancelled?'stopped':failed?'error':'complete',message:cancelled?'اسکن متوقف شد.':failed?this.state.message:'اسکن به پایان رسید.'});
  }
 }
 async stop(){
  if(this.stopJob)return this.stopJob;
  const job=(async()=>{
   ++this.gen;const startup=this.starting;
   if(!this.proc&&startup){this.publish({status:'stopping',message:'در حال توقف اسکن…'});await startup.catch(()=>{});}
   const child=this.proc;if(!child){if(this.exit)await this.exit;if(this.state.running)this.publish({running:false,status:'stopped',message:'اسکن متوقف شد.'});return this.snapshot();}
   this.publish({status:'stopping',message:'در حال توقف اسکن…'});
   try{child.stdin.write('{"stop":true}\n');}catch{}
   const exited=this.exit;
   const waitForClose=async ms=>{
    let timer;const done=await Promise.race([exited.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),ms);})]);clearTimeout(timer);return done;
   };
   if(!await waitForClose(this.stopGraceMs)){
    try{child.kill('SIGKILL');}catch{}
    if(!await waitForClose(this.killWaitMs)){
     // Leave the process and work directory owned: do not claim success or
     // allow a new scan to reuse files while a helper might still be alive.
     this.publish({running:true,status:'stopping',message:'توقف اسکنر کامل نشد؛ برنامه را ببند و دوباره اجرا کن.'});
     throw Error('توقف اسکنر کامل نشد؛ برنامه را ببند و دوباره اجرا کن.');
    }
   }
   await this.cleanup();return this.snapshot();
  })();this.stopJob=job;try{return await job;}finally{if(this.stopJob===job)this.stopJob=null;}
 }
 async close(){this.closed=true;await this.stop();}
 endpoints(mode='all',id=''){
  const rows=this.snapshot().results;
  if(mode==='one'){if(typeof id!=='string')throw Error('IP انتخاب نشده است.');return rows.filter(r=>r.id===id).map(r=>r.id);}
  if(mode==='top20')return rows.slice(0,20).map(r=>r.id);
  if(mode==='all')return rows.map(r=>r.id);
  throw Error('نوع خروجی IP نامعتبر است.');
 }
 eligible(ids=null){
  const wanted=Array.isArray(ids)?new Set(ids):null;
  return this.snapshot().results.filter(r=>net.isIP(r.ip)===4&&r.port===443&&(!wanted||wanted.has(r.id))).slice(0,100);
 }
}
module.exports={SenpaiScanner,scannerOptions,SENPAI_SHA256,MAX_RESULTS};
