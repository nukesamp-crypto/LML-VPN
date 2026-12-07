'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {sha256}=require('./thefeed.cjs');
const {freePort}=require('./config-engine.cjs');
const {CoreProcess,pause,problem}=require('./aether-core.cjs');
const {TunControl}=require('./aether-tun.cjs');
const {traceSystem,traceViaProxy,udpDNS,udpViaSocks}=require('./aether-probes.cjs');
const {assertAether}=require('./aether-options.cjs');
const HASHES=Object.freeze({
  'aether.exe':'056e49e304db97b721f5631d28b7e1429a8b598faf66e761f1ba8194d176b8cf',
  'lml-tunnel.exe':'8f30682ee198855440d2a7fe070d5d3653793b2d01bb8c85eea88f93bbe7c8b9',
  'libcronet.dll':'3217c6260fbca5f16072e0b79735742f40109a63bb0ff88fd6b96dd6b54a2928',
  'lml-aether-guard.exe':'33bae11d20ea8e298e2f0d7a6838d9eaf15c4b5d72d99d776693002921bb69d8'
});
const cleanupWarning=' توقف امن تأیید نشد؛ تنظیمات شبکه را بررسی کن و در صورت نیاز ویندوز را مجدداً راه‌اندازی کن.';
const coreStopError='توقف هستهٔ قبلی تأیید نشد؛ مسیر بعدی راه‌اندازی نمی‌شود.';
async function checkFiles(dir,mode='tun'){
  const names=mode==='tun'?Object.keys(HASHES):['aether.exe','lml-aether-guard.exe'];
  try{const sums=await Promise.all(names.map(async file=>[await sha256(path.join(dir,file)),HASHES[file]]));if(sums.some(([actual,expected])=>actual!==expected))throw new Error();}
  catch{throw new Error('فایل‌های موتور اتصال تغییر کرده‌اند یا پیدا نشدند؛ نصب LML را بررسی کن.');}
}
async function twoPorts(options={}){
  const a=options.aetherSocksPort||await freePort();let b=options.aetherHttpPort||await freePort();
  for(let i=0;a===b&&!options.aetherHttpPort&&i<16;i++)b=await freePort();
  if(a===b)throw new Error('پورت‌های محلی باید متفاوت باشند.');return [a,b];
}
function profiles(options){
  if(options.aetherProtocol==='auto')return ['h2','h3','wg'];
  if(options.aetherProtocol==='wireguard')return ['wg'];
  if(options.aetherProtocol==='gool')return ['gool'];
  const prefix=options.aetherProtocol==='mim'?'mim-':'';
  return (options.aetherTransport==='auto'?['h2','h3']:[options.aetherTransport]).map(x=>prefix+x);
}
function profileLabel(profile){return ({h3:'MASQUE · H3',h2:'MASQUE · H2',wg:'WireGuard',gool:'cool','mim-h3':'MASQUE-in-MASQUE · H3','mim-h2':'MASQUE-in-MASQUE · H2'})[profile]||profile;}
class AetherEngine {
  constructor({binDir,dataDir,proxy,platform=process.platform,onChange=()=>{},verifyFiles=checkFiles,ports=twoPorts,
    makeCore=opts=>new CoreProcess(opts),makeTun=opts=>new TunControl(opts),auxPort=freePort,verifySystem=traceSystem,verifyProxy=traceViaProxy,verifyUdp=udpDNS,verifySocksUdp=udpViaSocks,healthInterval=30000}){
    this.binDir=binDir;this.work=path.join(dataDir,'aether');this.proxy=proxy;this.platform=platform;this.onChange=onChange;
    this.verifyFiles=verifyFiles;this.ports=ports;this.auxPort=auxPort;this.makeCore=makeCore;this.makeTun=makeTun;this.verifySystem=verifySystem;this.verifyProxy=verifyProxy;this.verifyUdp=verifyUdp;this.verifySocksUdp=verifySocksUdp;this.healthInterval=healthInterval;
    this.core=null;this.tun=null;this.proxyOwned=false;this.busy=false;this.generation=0;this.controller=null;this.startJob=null;this.stopJob=null;this.cleanupJob=null;this.diagnoseJob=null;this.healthTimer=null;this.healthBusy=false;this.healthFailures=0;this.cleanupUncertain=false;this.connectedAt=null;this.events=[];
    this.state={state:'disconnected',detail:'اتر آماده است.',connectedAt:null,pingMs:null,profile:'',mode:'',peer:'',socksPort:0,httpPort:0,udpVerified:null,udpPending:false,verification:'',errorCode:'',diagnosing:false};
  }
  set(state,detail,extra={}){
    if(state==='connected'&&!this.connectedAt)this.connectedAt=Date.now();
    if(state==='disconnected'||state==='error')this.connectedAt=null;
    this.state={...this.state,state,detail,connectedAt:this.connectedAt,...extra};this.onChange(this.snapshot());
  }
  event(text){if(this.events.at(-1)?.text===text)return;this.events.push({time:Date.now(),text});if(this.events.length>16)this.events.shift();}
  snapshot(){return {...this.state,events:this.events.map(v=>({...v})),cleanupUncertain:this.cleanupUncertain};}
  active(){return this.busy||this.cleanupUncertain||!!this.core||!!this.tun||this.proxyOwned||['connecting','connected','disconnecting'].includes(this.state.state);}
  start(options){
    if(this.cleanupUncertain)throw new Error('پاک‌سازی قبلی تأیید نشد؛ پیش از اتصال دوباره وضعیت شبکه را بررسی و ویندوز را راه‌اندازی مجدد کن.');
    if(this.active()||this.startJob)throw new Error('ابتدا اترٔ فعلی را قطع کن.');
    if(this.platform!=='win32')throw new Error('اتر در این نسخه فقط برای ویندوز آماده شده است.');
    assertAether(options);
    const selected={...options},gen=++this.generation,controller=this.controller=new AbortController();this.busy=true;this.events=[];
    this.event('بررسی فایل‌های موتور و آماده‌سازی اتصال');
    this.set('connecting','در حال بررسی فایل‌ها و آماده‌سازی اتصال…',{pingMs:null,profile:'',mode:selected.aetherMode,peer:'',socksPort:0,httpPort:0,udpVerified:null,udpPending:false,verification:'',errorCode:'',diagnosing:false});
    const job=this._start(gen,controller.signal,selected);this.startJob=job;
    job.then(()=>{if(this.startJob===job)this.startJob=null;},()=>{if(this.startJob===job)this.startJob=null;});return job;
  }
  _check(gen,signal){if(signal.aborted||gen!==this.generation)throw new Error('اتصال لغو شد.');}
  async _aux(excluded){
    for(let i=0;i<16;i++){const port=await this.auxPort();if(!excluded.includes(port))return port;}
    throw problem('A18','پورت کمکی محلی در دسترس نیست.');
  }
  async _start(gen,signal,options){
    const check=()=>this._check(gen,signal);
    try{
      const fullTun=options.aetherMode==='tun';
      await this.verifyFiles(this.binDir,fullTun?'tun':options.aetherMode);check();
      try{await fs.mkdir(this.work,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw problem('A14','پوشهٔ دادهٔ اتصال ساخته نشد؛ مجوز پوشهٔ کاربر را بررسی کن.');}
      const working=this.work; // Only LML's own local identity is used.
      const coreOptions=fullTun?{...options,aetherIp:'v4'}:options;check();
      let selected=null,lastError=null,skipMasque=false;const choices=profiles(options);
      for(const [index,profile] of choices.entries()){
        if(skipMasque&&(profile==='h2'||profile==='h3'))continue;
        try{
          check();if(index){this.event('تلاش برای مسیر جایگزین '+profileLabel(profile));this.set('connecting','در حال بررسی مسیر جایگزین '+profileLabel(profile)+'…');}
          const [socksPort,httpPort]=await this.ports(options);check();const coreHttpPort=await this._aux([socksPort,httpPort]);check();
          const common={guard:path.join(this.binDir,'lml-aether-guard.exe'),config:path.join(working,'identity.toml'),profile,options:coreOptions,allowCoreOnly:!fullTun,
            timeout:options.aetherProtocol==='auto'?40000:undefined,
            onFailure:msg=>{if(gen===this.generation)void this.fail(msg);},
            onStage:msg=>{if(gen===this.generation&&this.state.state==='connecting'){this.event(msg);this.set('connecting',msg);}},
            onPeer:p=>{if(gen===this.generation&&!fullTun&&this.core){this.state.peer=p.value;}}};
          let core=this.core=this.makeCore({...common,socksPort,httpPort,coreHttpPort,peer:options.aetherPeer||'auto'});
          const discovered=await core.ready(signal);check();
          if(fullTun){
            // The elevated TUN must bypass exactly the validated outer peer.
            this.event('تثبیت دروازهٔ بیرونی پیش از تغییر مسیر سیستم');
            if(await core.stop()===false){this.cleanupUncertain=true;throw new Error(coreStopError);}if(this.core===core)this.core=null;check();
            const [pinnedSocks,pinnedHttp]=await this.ports(options);check();const pinnedAux=await this._aux([pinnedSocks,pinnedHttp]);check();
            core=this.core=this.makeCore({...common,socksPort:pinnedSocks,httpPort:pinnedHttp,coreHttpPort:pinnedAux,peer:discovered.peer.value});
            const ready=await core.ready(signal);check();
            if(ready.peer.value!==discovered.peer.value)throw new Error('دروازهٔ بیرونی تغییر کرد.');
            selected={profile,socksPort:pinnedSocks,httpPort:pinnedHttp,peer:ready.peer,ms:ready.ms,verification:ready.verification||'warp'};
          }else selected={profile,socksPort,httpPort,peer:discovered.peer,ms:discovered.ms,verification:discovered.verification||'warp'};
          break;
        }catch(e){
          lastError=e;const child=this.core;
          if(child){const stopped=await child.stop().catch(()=>false);if(stopped===false){this.cleanupUncertain=true;throw new Error(coreStopError);}if(this.core===child)this.core=null;}
          check();const code=e?.aetherCode||'';this.event('مسیر '+profileLabel(profile)+' پاسخ نداد'+(code?' ['+code+']':''));
          if(options.aetherProtocol==='auto'&&['A08','A09'].includes(code)&&(profile==='h2'||profile==='h3')){skipMasque=true;continue;}
          if(/^A(?:0[1-6]|08|09|10|11|14|15|17|18)$/.test(code))throw e;
        }
      }
      if(!selected)throw lastError||new Error('مسیر WARP قابل استفاده پیدا نشد.');
      check();this.state={...this.state,profile:selected.profile,peer:selected.peer.value,socksPort:selected.socksPort,httpPort:selected.httpPort};
      if(options.aetherMode==='system'){
        if(!this.proxy)throw new Error('مدیر پراکسی سیستم در دسترس نیست.');
        this.event('فعال‌سازی پراکسی سیستم ویندوز');this.set('connecting','در حال اعمال پراکسی سیستم…');
        this.proxyOwned=true;await this.proxy.activate(selected.httpPort);check();
      }else if(fullTun){
        this.event('درخواست اجازهٔ مدیر برای تونل آزمایشی');this.set('connecting','برای راه‌اندازی تونل آزمایشی، اجازهٔ مدیر ویندوز را تأیید کن…');
        const tun=this.tun=this.makeTun({exe:path.join(this.binDir,'lml-aether-guard.exe'),port:selected.socksPort,peer:selected.peer.ip,onFailure:msg=>{if(gen===this.generation)void this.fail(msg);}});
        await tun.start(signal);check();this.event('بررسی خروجی مسیر سیستم');this.set('connecting','در حال بررسی مسیر سیستم و پراکسی…');
        let route={ok:false};for(let i=0;i<3;i++){route=await this._verifyRoute(signal);check();if(route.ok)break;await pause(600,signal);}
        if(!route.ok)throw new Error('مسیر سیستم از WARP تأیید نشد؛ تونل متوقف می‌شود.');selected.ms=route.ms;selected.verification='warp';
      }
      // UDP is useful diagnosis, not a reason to delay an already verified
      // HTTPS connection for 6.5 seconds. Complete it in the background.
      const udpSeq=this.udpSeq=(this.udpSeq||0)+1;
      const udpJob=Promise.resolve().then(()=>fullTun?this.verifyUdp({timeout:6500,signal}):this.verifySocksUdp(selected.socksPort,{timeout:6500,signal})).then(v=>!!v,()=>false);
      const quick=await Promise.race([udpJob.then(value=>({done:true,value})),pause(350,signal).then(()=>({done:false}))]);check();
      const udp=quick.done?quick.value:null;
      if(quick.done)this.event(udp?'آزمون یک درخواست UDP/DNS موفق بود':selected.verification==='core'?'آزمون UDP/DNS موفق نبود؛ اینترنت مستقل تأیید نشد':'آزمون UDP/DNS موفق نبود؛ HTTPS جداگانه تأیید شده است');
      this.busy=false;this.set('connected',this.connectedDetail(udp,options.aetherMode,selected.verification),{pingMs:selected.ms,udpVerified:udp,udpPending:!quick.done,verification:selected.verification});
      if(!quick.done)void udpJob.then(value=>{
        if(gen!==this.generation||signal.aborted||this.udpSeq!==udpSeq||this.state.state!=='connected'||this.state.diagnosing)return;
        this.event(value?'آزمون یک درخواست UDP/DNS موفق بود':this.state.verification==='core'?'آزمون UDP/DNS موفق نبود؛ اینترنت مستقل تأیید نشد':'آزمون UDP/DNS موفق نبود؛ HTTPS جداگانه تأیید شده است');
        this.set('connected',this.connectedDetail(value,options.aetherMode,this.state.verification),{udpVerified:value,udpPending:false});
      });
      this._monitor(gen,signal,options.aetherMode);return this.snapshot();
    }catch(e){
      this.controller?.abort();const clean=await this._cleanup();this.busy=false;
      if(gen===this.generation){this.event('اتصال برقرار نشد');this.set('error',(e?.message||'اتر برقرار نشد.')+(clean?'':cleanupWarning),{pingMs:null,udpVerified:null,udpPending:false,errorCode:e?.aetherCode||'A99',socksPort:0,httpPort:0});}
      throw e;
    }finally{if(gen===this.generation)this.busy=false;}
  }
  connectedDetail(udp,mode,verification='warp'){
    const scope=mode==='tun'?'تونل آزمایشی سیستم':mode==='system'?'پراکسی سیستم':'پراکسی محلی';
    const check=verification==='warp'?'خروجی WARP تأیید شد.':verification==='https'?'HTTPS از هسته پاسخ داد؛ خروجی WARP جداگانه تأیید نشد.':'هسته مسیر را آماده گزارش کرد، اما اینترنت هنوز مستقل تأیید نشده است.';
    const dns=udp===null?'آزمون UDP در حال انجام است.':udp?'یک درخواست UDP/DNS پاسخ داد.':'آزمون UDP/DNS موفق نبود.';
    return `${scope} برقرار است؛ ${check} ${dns}`;
  }
  async _verifyRoute(signal){
    const port=this.core?.httpPort;if(!Number.isInteger(port))return {ok:false,ms:null};
    const [system,proxy]=await Promise.all([this.verifySystem({timeout:8000,signal}),this.verifyProxy(port,{timeout:8000,signal,requireWarp:true})]);
    const ok=!!(system?.ok&&proxy?.ok&&system.egress&&system.egress===proxy.egress);
    return {ok,ms:ok?system.ms:null};
  }
  // User-requested diagnostics check the same real paths as startup. A failed
  // HTTPS/WARP check tears the connection down rather than showing a false
  // healthy status. Disconnect aborts in-flight probes and can proceed at once.
  diagnose(){
    if(this.diagnoseJob)return this.diagnoseJob;
    if(this.state.state!=='connected'||!this.core||!this.controller||this.controller.signal.aborted)throw new Error('برای آزمون دوباره، ابتدا اتر را برقرار کن.');
    if(this.healthBusy)throw new Error('بررسی دوره‌ای در حال انجام است؛ کمی بعد دوباره امتحان کن.');
    const gen=this.generation,signal=this.controller.signal,mode=this.state.mode,port=this.core.httpPort,socks=this.state.socksPort;
    this.udpSeq=(this.udpSeq||0)+1;this.healthBusy=true;this.event('آزمون دوبارهٔ مسیر HTTPS و UDP');
    this.set('connected','در حال آزمون دوبارهٔ مسیر HTTPS و UDP…',{diagnosing:true});
    const job=(async()=>{
      try{
        const verified=mode==='tun'?await this._verifyRoute(signal):await this.verifyProxy(port,{timeout:8000,signal});
        this._check(gen,signal);
        if(!verified?.ok){
          if(mode==='tun'||verified?.reason==='warp-off')throw new Error('آزمون مسیر ناموفق بود؛ اتصال برای احتیاط قطع شد.');
          this.event('آزمون مستقل HTTPS پاسخ نداد؛ پراکسی همچنان فعال است');
          this.set('connected',this.connectedDetail(this.state.udpVerified,mode,'core'),{pingMs:null,verification:'core',diagnosing:false});return this.snapshot();
        }
        const udp=mode==='tun'?await this.verifyUdp({timeout:6500,signal}):await this.verifySocksUdp(socks,{timeout:6500,signal});
        this._check(gen,signal);this.healthFailures=0;
        this.event(udp?'آزمون مجدد HTTPS و یک درخواست UDP/DNS موفق بود':'HTTPS تأیید شد؛ آزمون مجدد UDP/DNS ناموفق بود');
        this.set('connected',this.connectedDetail(udp,mode,verified.verification||'warp'),{pingMs:verified.ms,udpVerified:!!udp,udpPending:false,verification:verified.verification||'warp',diagnosing:false});
        return this.snapshot();
      }catch(e){
        if(gen!==this.generation||signal.aborted)throw e;
        await this.fail(e?.message||'آزمون مسیر ناموفق بود؛ اتصال برای احتیاط قطع شد.');
        return this.snapshot();
      }finally{if(gen===this.generation)this.healthBusy=false;}
    })();
    this.diagnoseJob=job;job.then(()=>{if(this.diagnoseJob===job)this.diagnoseJob=null;},()=>{if(this.diagnoseJob===job)this.diagnoseJob=null;});return job;
  }
  _monitor(gen,signal,mode){
    clearInterval(this.healthTimer);this.healthFailures=0;
    this.healthTimer=setInterval(async()=>{
      if(this.healthBusy||gen!==this.generation||signal.aborted)return;this.healthBusy=true;
      try{
        const result=mode==='tun'?await this._verifyRoute(signal):await this.verifyProxy(this.core?.httpPort,{timeout:8000,signal});
        if(gen!==this.generation||signal.aborted)return;
        if(result?.ok){this.healthFailures=0;this.set('connected',this.connectedDetail(this.state.udpVerified,mode,result.verification||'warp'),{pingMs:result.ms,verification:result.verification||'warp'});}
        else if(mode==='tun'||result?.reason==='warp-off'){
          if(++this.healthFailures>=2)void this.fail('مسیر سیستم دیگر تأیید نشد و اتصال متوقف شد.');
          else this.set('connecting','مسیر پاسخ نداد؛ در حال بررسی دوباره…',{pingMs:null});
        }else{
          this.healthFailures++;this.set('connected',this.connectedDetail(this.state.udpVerified,mode,'core'),{pingMs:null,verification:'core'});
        }
      }catch{
        if(gen===this.generation&&!signal.aborted){
          if(mode==='tun'&&++this.healthFailures>=2)void this.fail('بررسی مسیر سیستم ناموفق بود و اتصال متوقف شد.');
          else if(mode!=='tun')this.set('connected',this.connectedDetail(this.state.udpVerified,mode,'core'),{pingMs:null,verification:'core'});
        }
      }
      finally{if(gen===this.generation)this.healthBusy=false;}
    },this.healthInterval);this.healthTimer.unref?.();
  }
  async fail(message){
    if(this.stopJob||this.state.state==='disconnecting'||this.state.state==='error')return;
    const gen=++this.generation;this.controller?.abort();this.busy=false;this.healthBusy=false;this.diagnoseJob=null;this.event('خطای اتصال؛ در حال پاک‌سازی');this.set('disconnecting','در حال بستن اتصال پس از خطا…',{pingMs:null,diagnosing:false});
    const started=this.startJob;if(started)await started.catch(()=>{});const clean=await this._cleanup();
    if(gen===this.generation)this.set('error',message+(clean?'':cleanupWarning),{pingMs:null,udpVerified:null,udpPending:false,socksPort:0,httpPort:0});
  }
  _cleanup(){
    if(this.cleanupJob)return this.cleanupJob;
    clearInterval(this.healthTimer);this.healthTimer=null;
    const tun=this.tun;this.tun=null;const core=this.core;this.core=null;const proxyOwned=this.proxyOwned;this.proxyOwned=false;
    const job=(async()=>{let clean=!this.cleanupUncertain;
      if(tun){try{if(await tun.stop()===false)clean=false;}catch{clean=false;}}
      if(proxyOwned){try{await this.proxy.restore();}catch{clean=false;}}
      if(core){try{if(await core.stop()===false)clean=false;}catch{clean=false;}}
      if(!clean)this.cleanupUncertain=true;return !!clean;
    })();this.cleanupJob=job;
    job.then(()=>{if(this.cleanupJob===job)this.cleanupJob=null;},()=>{if(this.cleanupJob===job)this.cleanupJob=null;});return job;
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    const gen=++this.generation;this.controller?.abort();this.busy=false;this.healthBusy=false;this.diagnoseJob=null;this.set('disconnecting','در حال قطع اتصال…',{pingMs:null,diagnosing:false});
    const started=this.startJob;
    const job=(async()=>{
      if(started)await started.catch(()=>{});const clean=await this._cleanup();
      if(gen===this.generation){this.event(clean?'اتصال قطع شد':'پاک‌سازی شبکه تأیید نشد');this.set(clean?'disconnected':'error',clean?'اتر قطع شد.':('قطع اتصال کامل تأیید نشد.'+cleanupWarning),{pingMs:null,profile:'',peer:'',socksPort:0,httpPort:0,udpVerified:null});}
      return this.snapshot();
    })();this.stopJob=job;job.then(()=>{if(this.stopJob===job)this.stopJob=null;},()=>{if(this.stopJob===job)this.stopJob=null;});return job;
  }
}
module.exports={AetherEngine,HASHES,checkFiles,twoPorts,profiles,profileLabel,cleanupWarning};
