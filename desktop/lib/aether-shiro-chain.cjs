'use strict';
// Explicit two-hop proxy chain: Aether local proxy -> Psiphon -> user apps.
// Only the final Psiphon listener may own WinINet proxy settings. This is not
// a TUN or firewall. Network traffic that ignores the OS proxy,
// and Psiphon's independent DNS/UDP behaviour, are not fully contained.
const {performance}=require('node:perf_hooks');
const {verifyThroughProxy}=require('./config-engine.cjs');
const {UpstreamGate}=require('./upstream-gate.cjs');
const cleanupWarning=' پاک‌سازی کامل تأیید نشد؛ پیش از اتصال دوباره تنظیمات شبکه را بررسی کن.';
class AetherShiroChain {
  constructor({aether,hop,proxy,onChange=()=>{},verify=verifyThroughProxy,gateFactory=port=>new UpstreamGate(port),healthInterval=30000,healthTimeout=10000}){
    this.aether=aether;this.hop=hop;this.proxy=proxy;this.onChange=onChange;this.verify=verify;this.gateFactory=gateFactory;
    this.healthInterval=healthInterval;this.healthTimeout=healthTimeout;this.healthTimer=null;this.healthBusy=false;this.healthFailures=0;
    this.startJob=null;this.stopJob=null;this.cleanupJob=null;this.proxyActivating=null;this.proxyOwned=false;
    this.gate=null;this.owned=false;this.aetherReady=false;this.stopping=false;this.cleanupUncertain=false;this.controller=null;this.generation=0;this.events=[];
    this.state={state:'disconnected',detail:'زنجیرهٔ اتر و شیر و خورشید آماده است.',connectedAt:null,pingMs:null,httpPort:0,socksPort:0,mode:'',chainVerified:false};
    this.hop.onEvent=event=>this.onHopEvent(event);
  }
  event(text){this.events.push({time:Date.now(),text});if(this.events.length>16)this.events.shift();}
  snapshot(){
    const a=this.aether.snapshot(),events=[...(a.events||[]),...this.events].sort((x,y)=>x.time-y.time).slice(-16);
    return {...a,...this.state,chain:true,profile:a.profile||'',peer:a.peer||'',verification:a.verification||'',
      udpVerified:a.udpVerified,udpPending:a.udpPending,diagnosing:a.diagnosing,events,cleanupUncertain:this.cleanupUncertain||!!a.cleanupUncertain};
  }
  set(state,detail,extra={}){
    const connectedAt=state==='connected'?(this.state.state==='connected'?this.state.connectedAt:Date.now()):null;
    this.state={...this.state,state,detail,connectedAt,...extra};this.onChange(this.snapshot());
  }
  active(){return this.owned||!!this.startJob||!!this.stopJob||this.cleanupUncertain||this.hop.active();}
  start(settings){
    if(this.active()||this.aether.active())throw new Error('ابتدا اتصال قبلی را قطع کن.');
    if(!['system','proxy'].includes(settings?.aetherMode))throw new Error('برای زنجیره، حالت اتر را روی پراکسی سیستم یا پراکسی محلی بگذار؛ TUN در زنجیره پشتیبانی نمی‌شود.');
    if(!this.proxy&&settings.aetherMode==='system')throw new Error('مدیر پراکسی سیستم در دسترس نیست.');
    const gen=++this.generation,controller=this.controller=new AbortController();
    this.owned=true;this.stopping=false;this.aetherReady=false;this.events=[];this.event('شروع مسیر اول: اتر به صورت پراکسی محلی');
    this.set('connecting','در حال آماده‌سازی اتر برای مسیر اول…',{mode:settings.aetherMode,httpPort:0,socksPort:0,pingMs:null,chainVerified:false});
    const job=this._start(gen,controller.signal,{...settings});this.startJob=job;
    job.then(()=>{if(this.startJob===job)this.startJob=null;},()=>{if(this.startJob===job)this.startJob=null;});return job;
  }
  check(gen,signal){if(gen!==this.generation||signal.aborted)throw new Error('اتصال زنجیره لغو شد.');}
  async _start(gen,signal,settings){
    const check=()=>this.check(gen,signal);
    try{
      // Never use TUN or activate the first-hop system proxy: either would
      // create routing recursion or fight the final proxy's ownership.
      const first=await this.aether.start({...settings,aetherMode:'proxy'});check();
      if(first.state!=='connected'||!Number.isInteger(first.httpPort)||first.httpPort<1)throw new Error('پراکسی محلی اتر آماده نشد.');
      this.aetherReady=true;this.event('اتر آماده شد؛ آغاز شیر و خورشید از مسیر اتر');
      this.set('connecting','در حال اتصال شیر و خورشید از پراکسی محلی اتر…');
      const gate=this.gate=this.gateFactory(first.httpPort);const gatePort=await gate.start();check();
      const second=await this.hop.start({settings,upstreamHttpPort:gatePort,strictUpstream:true,timeout:150000});check();
      if(!Number.isInteger(second?.httpPort)||second.httpPort<1||second.httpPort>65535||!Number.isInteger(second?.socksPort)||second.socksPort<1||second.socksPort>65535)throw new Error('پراکسی نهایی سایفون آماده نشد.');
      this.event('تونل سایفون برقرار شد؛ بررسی HTTPS از کل زنجیره');
      this.set('connecting','در حال بررسی HTTPS از اتر و سپس شیر و خورشید…');
      const started=performance.now(),ok=await this.verify(second.httpPort,{signal,timeout:18000});check();
      const counts=gate.stats();
      if(!ok||!counts.connections||!counts.uploadBytes||!counts.downloadBytes)throw new Error('آزمون HTTPS از زنجیره یا عبور از اتر تأیید نشد؛ اتصال فعال نمی‌شود.');
      if(settings.aetherMode==='system'){
        // Mark ownership before activation so a partially written registry can
        // be rolled back; cleanup waits for an in-flight activation first.
        this.event('فعال‌سازی پراکسی نهایی سیستم');this.set('connecting','در حال فعال‌سازی پراکسی نهایی سیستم…');
        this.proxyOwned=true;
        const activation=this.proxyActivating=Promise.resolve().then(()=>this.proxy.activate(second.httpPort));
        try{await activation;}finally{if(this.proxyActivating===activation)this.proxyActivating=null;}
        check();
      }
      this.event('HTTPS زنجیره پاسخ داد');
      const detail=this.connectedDetail(settings.aetherMode,first.verification);
      this.set('connected',detail,{mode:settings.aetherMode,httpPort:second.httpPort,socksPort:second.socksPort,pingMs:Math.max(1,Math.round(performance.now()-started)),chainVerified:true});
      this.monitor(gen,signal,second.httpPort);
      return this.snapshot();
    }catch(error){
      if(gen!==this.generation)return this.snapshot();
      this.stopping=true;this.controller?.abort();this.event('خطا؛ در حال بستن هر دو مسیر');const clean=await this.cleanup();this.stopping=false;
      if(gen===this.generation)this.set('error',(error?.message||'برقراری زنجیره ممکن نشد.')+(clean?'':cleanupWarning),{httpPort:0,socksPort:0,pingMs:null,chainVerified:false});
      throw error;
    }
  }
  connectedDetail(mode,verification){
    const scope=mode==='system'?'پراکسی نهایی سیستم':'پراکسی نهایی محلی';
    return `${scope} فعال است؛ HTTPS از زنجیرهٔ اتر و سپس شیر و خورشید پاسخ داد.`+(verification==='core'?' خروجی WARP مستقلاً تأیید نشد.':'');
  }
  // A Psiphon process can keep reporting a tunnel after an upstream stream is
  // cut. Re-test the *final* listener, not just the Aether first hop. One
  // failure is shown as unverified; two failures tear down the chain.
  monitor(gen,signal,port){
    clearInterval(this.healthTimer);this.healthFailures=0;this.healthBusy=false;
    this.healthTimer=setInterval(async()=>{
      if(this.healthBusy||this.stopping||gen!==this.generation||signal.aborted||this.state.state!=='connected')return;
      this.healthBusy=true;const started=performance.now();let ok=false;
      try{ok=await this.verify(port,{signal,timeout:this.healthTimeout});}catch{}
      if(gen!==this.generation||signal.aborted){this.healthBusy=false;return;}
      this.healthBusy=false;
      if(ok){
        this.healthFailures=0;
        if(!this.state.chainVerified)this.event('آزمون مجدد HTTPS زنجیره موفق بود');
        this.set('connected',this.connectedDetail(this.state.mode,this.aether.snapshot().verification),{chainVerified:true,pingMs:Math.max(1,Math.round(performance.now()-started))});
      }else if(++this.healthFailures>=2){
        this.fail('آزمون HTTPS زنجیره دوباره ناموفق بود؛ هر دو مسیر متوقف می‌شوند.');
      }else{
        this.event('آزمون HTTPS زنجیره پاسخ نداد؛ بررسی دوباره');
        this.set('connected','پراکسی فعال است، اما مسیر نهایی پاسخ نداد؛ در حال بررسی دوباره…',{chainVerified:false,pingMs:null});
      }
    },this.healthInterval);this.healthTimer.unref?.();
  }
  onAetherState(value){
    if(!this.owned||this.stopping)return;
    if(this.aetherReady&&['error','disconnected','disconnecting'].includes(value?.state)){
      this.fail('مسیر اول اتر قطع شد؛ زنجیره متوقف می‌شود.');return;
    }
    if(this.state.state==='connected'&&this.state.chainVerified&&value?.state==='connected'){
      this.set('connected',this.connectedDetail(this.state.mode,value.verification));
    }
  }
  onHopEvent(event){
    if(!this.owned||this.stopping)return;
    if(event==='process-exit'||event==='tunnel-lost')this.fail('تونل شیر و خورشید در زنجیره قطع شد؛ هر دو مسیر متوقف می‌شوند.');
  }
  fail(detail){
    if(this.stopping||this.stopJob)return;
    const before=this.generation;
    void this.stop().then(()=>{if(this.generation===before+1)this.set('error',detail,{httpPort:0,socksPort:0,pingMs:null,chainVerified:false});})
      .catch(()=>{if(this.generation===before+1)this.set('error',detail+cleanupWarning,{httpPort:0,socksPort:0,pingMs:null,chainVerified:false});});
  }
  cleanup(){
    if(this.cleanupJob)return this.cleanupJob;
    clearInterval(this.healthTimer);this.healthTimer=null;this.healthBusy=false;
    const job=(async()=>{
      let clean=true;
      if(this.proxyActivating)await this.proxyActivating.catch(()=>{});
      if(this.proxyOwned){try{await this.proxy.restore();this.proxyOwned=false;}catch{clean=false;}}
      try{if(await this.hop.stop()===false)clean=false;}catch{clean=false;}
      if(this.gate){try{await this.gate.stop();this.gate=null;}catch{clean=false;}}
      try{const result=await this.aether.stop();if(result?.cleanupUncertain)clean=false;}catch{clean=false;}
      this.aetherReady=false;this.cleanupUncertain=!clean;this.owned=!clean;return clean;
    })();this.cleanupJob=job;
    job.then(()=>{if(this.cleanupJob===job)this.cleanupJob=null;},()=>{if(this.cleanupJob===job)this.cleanupJob=null;});return job;
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    const job=this._stop();this.stopJob=job;
    job.then(()=>{if(this.stopJob===job)this.stopJob=null;},()=>{if(this.stopJob===job)this.stopJob=null;});return job;
  }
  async _stop(){
    const gen=++this.generation;this.controller?.abort();this.stopping=true;const started=this.startJob;
    this.set('disconnecting','در حال بستن پراکسی نهایی، سایفون و سپس اتر…',{pingMs:null});
    const clean=await this.cleanup();if(started)await started.catch(()=>{});this.stopping=false;
    if(gen===this.generation)this.set(clean?'disconnected':'error',clean?'زنجیره قطع شد.':'قطع کامل زنجیره تأیید نشد.'+cleanupWarning,{httpPort:0,socksPort:0,pingMs:null,chainVerified:false});
    if(!clean)throw new Error('پاک‌سازی زنجیره کامل تأیید نشد.');
    return this.snapshot();
  }
}
module.exports={AetherShiroChain};
