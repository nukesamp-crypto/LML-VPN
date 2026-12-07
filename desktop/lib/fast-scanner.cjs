'use strict';
// LML native clean-IP scanner.
//
// The bundled helper scanners stop as soon as their own probe budget ends, so
// "100" could return 33 usable addresses. This scanner keeps probing until the
// requested number of verified results is reached (or a hard budget is spent),
// validates every candidate with a real certificate-validating HTTPS request,
// and reports the country of each address through the bundled GeoIP data.
//
// Speed comes from seeding the queue with the real edge addresses of the
// target name: the name is resolved over DNS-over-HTTPS, and the addresses it
// returns are validated first. Only when those are not enough the scanner
// widens the search to the neighbouring addresses of the same /24 blocks and
// to random addresses of the Cloudflare edge space.
//
// Everything runs in-process: no shell, no helper binary, no external
// dependency. Rows are labelled with the LML profile so no third-party
// channel name is ever shown to the user.
const fs=require('node:fs/promises'),path=require('node:path'),net=require('node:net'),https=require('node:https'),tls=require('node:tls');
const {randomInt}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {GeoCountry}=require('./country.cjs');
const {isPublicIP}=require('./config-probe.cjs');
const {safeHost}=require('./config-links.cjs');
const {CleanResolver}=require('./clean-dns-proxy.cjs');

// Cloudflare IPv4 edge space: clean addresses for SNI fronting.
const SOURCES=Object.freeze(['104.16.0.0/12','104.24.0.0/14','172.64.0.0/13','162.158.0.0/15','188.114.96.0/20','190.93.240.0/20','198.41.128.0/17','162.159.0.0/16']);
const MAX_ROWS=1000;
const int=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
function cidrToRange(value){
 const [host,bitsRaw]=value.split('/'),bits=Number(bitsRaw);
 if(net.isIP(host)!==4||!Number.isInteger(bits)||bits<8||bits>30)throw new Error('بازهٔ پیش‌فرض نامعتبر است.');
 const n=host.split('.').reduce((a,v)=>(a*256+Number(v))>>>0,0),size=2**(32-bits),base=Math.floor(n/size)*size;
 return {base,size};
}
const RANGES=SOURCES.map(cidrToRange);
function toIP(value){return [24,16,8,0].map(n=>(value>>>n)&255).join('.');}
function randomIP(){const range=RANGES[randomInt(RANGES.length)];return toIP(range.base+randomInt(range.size));}
function parseTargets(raw){
 const text=String(raw||'');
 if(text.length>200000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw new Error('فهرست IP معتبر نیست.');
 const items=text.split(/[\s,;]+/).filter(Boolean);
 if(items.length>5000)throw new Error('حداکثر ۵۰۰۰ IP وارد کن.');
 const out=[];
 for(const item of items){
  const ip=item.split('/')[0];
  if(net.isIP(ip)!==4||!isPublicIP(ip))throw new Error('فقط IPv4 عمومی مجاز است؛ هر آدرس را جداگانه وارد کن.');
  out.push(ip);
 }
 return [...new Set(out)];
}
function options(raw={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('تنظیمات اسکنر معتبر نیست.');
 const count=Number(raw.count),workers=Number(raw.workers),timeout=Number(raw.timeout);
 if(!int(count,1,MAX_ROWS))throw new Error('تعداد نتیجهٔ دلخواه بین ۱ تا ۱۰۰۰ باشد.');
 if(!int(workers,1,100))throw new Error('هم‌زمانی بین ۱ تا ۱۰۰ باشد.');
 if(!int(timeout,1,15))throw new Error('زمان انتظار بین ۱ تا ۱۵ ثانیه باشد.');
 const domain=safeHost(String(raw.domain||'www.cloudflare.com').trim());
 if(net.isIP(domain))throw new Error('نام دامنه معتبر وارد کن.');
 return {count,workers,timeout,domain,targets:parseTargets(raw.targets)};
}
// One certificate-validating HTTPS request. Headers are enough; no body is
// downloaded and nothing about the response is stored.
function probe(ip,domain,timeout){
 return new Promise(resolve=>{
  const started=performance.now();let done=false,req,timer;
  const finish=value=>{if(done)return;done=true;clearTimeout(timer);resolve(value);};
  // A hard deadline: a blackholed address must not hold a worker slot for
  // twice the requested timeout.
  timer=setTimeout(()=>{try{req?.destroy();}catch{}finish(null);},timeout*1000);timer.unref?.();
  try{
   req=https.get({host:ip,port:443,servername:domain,path:'/',method:'GET',agent:false,rejectUnauthorized:true,checkServerIdentity:(_name,cert)=>tls.checkServerIdentity(domain,cert),headers:{Host:domain,'User-Agent':'Mozilla/5.0 (compatible; LML-Scan/1.0)','Accept':'*/*'},timeout:timeout*1000},res=>{
    const ray=String(res.headers['cf-ray']||''),match=ray.match(/-([A-Z]{3})$/i);
    const ok=res.statusCode>=200&&res.statusCode<400&&!!match;
    res.destroy();
    finish(ok?{latency:Math.max(1,Math.round(performance.now()-started)),colo:match[1].toUpperCase()}:null);
   });
   req.on('timeout',()=>{req.destroy();finish(null);});
   req.on('error',()=>finish(null));
  }catch{finish(null);}
 });
}
// The addresses of the same /24 block as a working edge usually answer too.
function neighbours(ip,count=24){
 const n=ip.split('.').reduce((a,v)=>(a*256+Number(v))>>>0,0);
 const base=Math.floor(n/256)*256;
 const out=[];
 for(let i=1;i<=count&&i<256;i++){
  const candidate=toIP((base+i)>>>0);
  if(isPublicIP(candidate))out.push(candidate);
 }
 return out;
}
class FastScanner{
 constructor({geoipFile,geo=null,dataDir=null,onChange=()=>{},probeFn=probe,now=()=>Date.now(),resolver=null}){
  this.geo=geo||new GeoCountry(geoipFile);
  this.dataDir=dataDir;this.onChange=onChange;this.probeFn=probeFn;this.now=now;
  this.resolver=resolver||new CleanResolver({timeout:3000});
  this.cacheFile=dataDir?path.join(dataDir,'lml-scan','clean-ips.json'):null;
  this.rows=[];this.job=null;this.abort=null;this.generation=0;this.revision=0;this.closed=false;
  this.state={running:false,status:'idle',engine:'lml',tested:0,total:0,found:0,target:0,elapsed:0,message:'اسکنر سریع LML آماده است.'};
 }
 snapshot(){return {...this.state,revision:this.revision,results:this.rows.map(x=>({...x})).sort((a,b)=>a.latency-b.latency)};}
 publish(patch={}){Object.assign(this.state,patch);this.revision++;if(!this.closed)this.onChange(this.snapshot());}
 async cacheRead(){
  if(!this.cacheFile)return null;
  try{
   const raw=JSON.parse(await fs.readFile(this.cacheFile,'utf8'));
   if(!Array.isArray(raw?.rows))return null;
   const rows=raw.rows.filter(r=>r&&isPublicIP(r.ip)&&int(r.port,1,65535)&&Number.isFinite(r.latency)).slice(0,MAX_ROWS);
   return {rows,at:Number(raw.at)||0};
  }catch{return null;}
 }
 async cacheWrite(rows){
  if(!this.cacheFile)return;
  try{
   await fs.mkdir(path.dirname(this.cacheFile),{recursive:true,mode:0o700});
   const payload=JSON.stringify({at:this.now(),rows:rows.slice(0,200).map(r=>({ip:r.ip,port:r.port,latency:r.latency,colo:r.colo||'',countryCode:r.countryCode||''}))});
   await fs.writeFile(this.cacheFile,payload,{mode:0o600});
  }catch{}
 }
 async status(){
  const cached=await this.cacheRead();
  return {...this.snapshot(),cached:cached?{count:cached.rows.length,at:cached.at}:null};
 }
 start(raw){
  if(this.closed)throw new Error('اسکنر بسته شده است.');
  if(this.job)throw new Error('ابتدا اسکن فعلی را متوقف کن.');
  const opts=options(raw);
  this.abort=new AbortController();this.rows=[];const gen=++this.generation;const signal=this.abort.signal;
  const started=performance.now();
  this.publish({running:true,status:'starting',tested:0,total:0,found:0,target:opts.count,elapsed:0,message:'اسکن سریع LML آغاز شد…'});
  const job=this.run(opts,signal,gen,started).catch(()=>{
   if(gen===this.generation&&!signal.aborted)this.publish({running:false,status:'error',message:'اسکن سریع انجام نشد؛ اتصال شبکه را بررسی کن.'});
  }).finally(()=>{if(this.job===job)this.job=null;});
  this.job=job;return this.snapshot();
 }
 // Real edge addresses of the target name, resolved over DNS-over-HTTPS.
 async seeds(domain){
  const names=[domain,'www.cloudflare.com','cloudflare.com','cdnjs.cloudflare.com','speed.cloudflare.com','blog.cloudflare.com','api.cloudflare.com','workers.dev','pages.dev','dash.cloudflare.com','developers.cloudflare.com','1.1.1.1','discord.com','cdn.discordapp.com'];
  const found=new Set();
  try{
   const resolver=new CleanResolver({timeout:2500});
   const answers=await Promise.all(names.map(name=>resolver.resolve(name).catch(()=>null)));
   for(const answer of answers)if(answer&&isPublicIP(answer))found.add(answer);
  }catch{}
  return [...found];
 }
 async run(opts,signal,gen,started){
  const explicit=opts.targets.length?[...opts.targets]:[];
  const seen=new Set(explicit);
  const queue=[];
  const push=ip=>{if(!ip||seen.has(ip))return false;seen.add(ip);queue.push(ip);return true;};
  for(const ip of explicit)queue.push(ip);
  const deadline=opts.count*6+8000;      // probe budget
  const timeLimit=opts.count*220+15000;  // wall clock budget
  let tested=0,seeded=false,widened=false;
  const pushResult=async(ip,result)=>{
   const countryCode=await this.geo.lookup(ip).catch(()=>'');
   const row={id:`${ip}:443`,ip,port:443,latency:result.latency,colo:result.colo||'',countryCode:countryCode||'',kind:'cdn',source:'LML',label:'LML'};
   this.rows.push(row);
   if(gen===this.generation&&!signal.aborted)this.publish({found:this.rows.length,elapsed:Math.round(performance.now()-started)});
  };
  const worker=async()=>{
   while(gen===this.generation&&!signal.aborted&&this.rows.length<opts.count){
    let ip;
    if(queue.length)ip=queue.shift();
    else{
     if(tested>=deadline||performance.now()-started>timeLimit)return;
     if(!seeded){
      // First: the real edge addresses of the target name.
      seeded=true;
      for(const seed of await this.seeds(opts.domain))push(seed);
      if(queue.length)continue;
     }
     if(!widened&&this.rows.length){
      // Second: the neighbouring addresses of blocks that already worked.
      widened=true;
      for(const row of this.rows.slice(0,4))for(const neighbour of neighbours(row.ip,32))push(neighbour);
      if(queue.length)continue;
     }
     ip=randomIP();if(seen.has(ip))continue;seen.add(ip);
    }
    tested++;
    const result=await this.probeFn(ip,opts.domain,opts.timeout).catch(()=>null);
    if(signal.aborted||gen!==this.generation)return;
    if(result)await pushResult(ip,result);
    if(gen===this.generation&&!signal.aborted)this.publish({tested,elapsed:Math.round(performance.now()-started)});
   }
  };
  const size=Math.max(1,Math.min(opts.workers,64));
  await Promise.all(Array.from({length:size},worker));
  if(gen!==this.generation||signal.aborted){this.publish({running:false,status:'stopped',message:'اسکن متوقف شد.'});return;}
  this.rows.sort((a,b)=>a.latency-b.latency);
  // The requested number is the contract: never report more than asked for.
  if(this.rows.length>opts.count)this.rows.length=opts.count;
  const found=this.rows.length,elapsed=Math.round(performance.now()-started);
  await this.cacheWrite(this.rows);
  this.publish({running:false,status:found>=opts.count?'done':'partial',tested,found,elapsed,message:found>=opts.count
   ?`${found.toLocaleString('fa-IR')} IP تمیز در ${(elapsed/1000).toFixed(1).replace('.','،')} ثانیه پیدا و آزموده شد.`
   :`تنها ${found.toLocaleString('fa-IR')} IP پاسخ‌گو پیدا شد؛ برای رسیدن به ${opts.count.toLocaleString('fa-IR')} مورد، دوباره اسکن کن یا هم‌زمانی را بالا ببر.`});
 }
 async stop(){
  const job=this.job;this.abort?.abort();
  if(job)await job.catch(()=>{});
  if(this.state.running)this.publish({running:false,status:'stopped',message:'اسکن متوقف شد.'});
  return this.snapshot();
 }
 async close(){this.closed=true;await this.stop();}
 eligible(ids){const set=new Set(ids||[]);return this.rows.filter(x=>x.kind==='cdn'&&x.port===443&&isPublicIP(x.ip)&&set.has(x.id)).slice(0,100);}
}
module.exports={FastScanner,SOURCES,options,parseTargets,probe,neighbours};
