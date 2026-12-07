'use strict';
// Experimental ArgoVPN compatibility, using the existing isolated Xray core.
// Only HTTP/SOCKS proxies are offered; this is not a system-wide TUN.
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const {ConfigEngine,verifyThroughProxy}=require('./config-engine.cjs');
const protocol=require('./argo-protocol.cjs');

function clientConfig(session){
  return {id:'argo-session',scheme:'vmess',address:session.ip,port:session.port,user:session.uuid,
    alterId:0,vmessSecurity:'auto',transport:{network:'ws',security:'tls',host:session.host,path:session.wsPath},tls:{sni:session.host}};
}
// Keep diagnostic messages actionable without exposing session credentials.
function failureDetail(error,stage){
  const code=String(error?.code||''),raw=String(error?.message||'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,220);
  if(stage==='verify')return 'آزمون HTTPS از مسیر آرگو موفق نبود؛ سرور، WebSocket یا مقصدهای آزمون ممکن است در دسترس نباشند.';
  if(stage==='core'||stage==='proxy')return raw||'راه‌اندازی هسته یا پراکسی ویندوز ممکن نشد.';
  if(['ENOTFOUND','EAI_AGAIN','EAI_FAIL'].includes(code)||raw.includes('نشانی عمومی سرور'))return 'نشانی سرور پیدا نشد؛ DNS و اینترنت را بررسی کن.';
  if(/CERT|CERTIFICATE|SELF_SIGNED|UNABLE_TO_GET_ISSUER/i.test(code))return 'گواهی HTTPS تأیید نشد؛ ساعت ویندوز و گواهی‌های سیستم را بررسی کن.';
  if(['ETIMEDOUT','ECONNREFUSED','ECONNRESET','EHOSTUNREACH','ENETUNREACH'].includes(code)||raw.includes('زمان انتظار'))return 'دسترسی به سرور یا احراز هویت ممکن نشد؛ شبکه یا پل دیگری را امتحان کن.';
  if(raw.startsWith('سرور آرگو درخواست را نپذیرفت')||raw.startsWith('پاسخ احراز هویت آرگو'))return raw;
  return 'احراز هویت آرگو انجام نشد؛ اینترنت، DNS و ساعت ویندوز را بررسی کن.';
}
class ArgoEngine {
  constructor({binDir,dataDir,proxy,onChange=()=>{},devBinary=null,impl=protocol,verify=verifyThroughProxy,coreFactory=null,heartbeatMs=45000}){
    this.proxy=proxy;this.impl=impl;this.verify=verify;this.onChange=onChange;this.heartbeatMs=heartbeatMs;
    this.core=coreFactory?coreFactory(value=>this.coreChanged(value)):new ConfigEngine({binDir,dataDir:path.join(dataDir,'argo'),proxy,devBinary,onChange:value=>this.coreChanged(value)});
    this.state={mode:'argo',state:'disconnected',detail:'برای آرگو یک روش انتخاب کن.',httpPort:0,socksPort:0,tested:null,cleanupUncertain:false,connectedAt:null,method:'public'};
    this.serial=0;this.startJob=null;this.stopJob=null;this.controller=null;this.session=null;this.needsRestore=false;this.unconfirmedChild=null;this.heartbeat=null;this.heartbeatJob=null;
  }
  emit(state,detail,extra={}){
    const connectedAt=state==='connected'?(this.state.state==='connected'?this.state.connectedAt:Date.now()):null;
    this.state={...this.state,state,detail,connectedAt,...extra};
    try{this.onChange(this.snapshot());}catch{/* An observer must not own the connection. */}
  }
  snapshot(){return {...this.state};}
  active(){return Boolean(this.startJob||this.stopJob||this.state.cleanupUncertain||['connecting','connected','disconnecting'].includes(this.state.state));}
  coreChanged(value){
    if(this.state?.state==='connected'&&value?.state==='error')void this.fail('هستهٔ آرگو متوقف شد؛ اتصال قطع شد.');
  }
  ensure(id){if(this.serial!==id||this.controller?.signal.aborted)throw new Error('اتصال آرگو لغو شد.');}
  start({method='public',bridge='',falcon='',systemProxy=true}={}){
    if(this.active())throw new Error('ابتدا اتصال آرگو را قطع کن.');
    if(!['public','bridge','falcon'].includes(method))throw new Error('روش آرگو معتبر نیست.');
    const id=++this.serial;this.controller=new AbortController();
    this.emit('connecting','در حال بررسی و احراز هویت آرگو…',{method,tested:null,httpPort:0,socksPort:0,pingMs:null,cleanupUncertain:false});
    const job=this.connect({id,method,bridge,falcon,systemProxy:!!systemProxy});this.startJob=job;
    job.then(()=>{if(this.startJob===job)this.startJob=null;},()=>{if(this.startJob===job)this.startJob=null;});
    return job;
  }
  async stopCore(){
    const child=this.unconfirmedChild||this.core.proc;
    if(child)this.unconfirmedChild=child;
    if(this.unconfirmedChild&&this.unconfirmedChild!==this.core.proc){try{this.unconfirmedChild.kill('SIGKILL');}catch{}}
    await this.core.stop();
    if(child&&child.exitCode===null&&child.signalCode===null){
      await new Promise((resolve,reject)=>{
        let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);child.off('exit',onExit);child.off('error',onError);ok?resolve():reject(new Error('توقف هستهٔ آرگو تأیید نشد.'));};
        const onExit=()=>finish(true);
        // A failed kill can emit 'error' while the process is still alive.
        // Only a missing pid (failed spawn), an exit event, or explicit exit
        // status can confirm that no child process is still running.
        const onError=()=>{if('pid' in child && typeof child.pid!=='number')finish(true);};
        const timer=setTimeout(()=>finish(false),2500);
        child.once('exit',onExit);child.on('error',onError);
        if(child.exitCode!==null||child.signalCode!==null||('pid' in child && typeof child.pid!=='number'))finish(true);
      });
    }
    this.unconfirmedChild=null;
  }
  async release(session,{preferTunnel=false}={}){
    // Always attempt process shutdown and proxy rollback independently, even
    // if an earlier cleanup step fails. A failed rollback remains retryable.
    if(session){
      try{
        if(preferTunnel&&this.core.snapshot().httpPort){
          try{await this.impl.sessionThroughProxy(session,this.core.snapshot().httpPort,'disconnect',{timeout:3000});}
          catch{await this.impl.closeSession(session);}
        }else await this.impl.closeSession(session);
      }catch{/* An unconfirmed server-side disconnect cannot prevent local cleanup. */}
    }
    let failure;
    try{await this.stopCore();}catch(e){failure=e;}
    if(this.needsRestore){
      try{await this.proxy.restore();this.needsRestore=false;}catch(e){failure=failure||e;}
    }
    if(failure)throw failure;
  }
  // Close one session on the server without touching the local core. It is
  // used for the sessions that lost a parallel race, so no server keeps a
  // session open that nobody uses.
  async closeQuietly(session){
    if(!session)return;
    try{await this.impl.closeSession(session);}catch{/* An unconfirmed server-side disconnect cannot prevent local cleanup. */}
  }
  // Authenticate a small group of servers at the same time and keep the
  // first one that answers. The group only settles when one server has
  // authenticated or when every server of the group has failed, so a
  // single dead server cannot hide a working one behind it.
  async raceGroup(group,signal){
    let winner=null;let pending=group.length;let lastError=null;
    return new Promise(resolve=>{
      for(const [index,candidate] of group.entries()){
        (async()=>{
          try{
            const attempt=await this.impl.authenticate(candidate,{signal});
            // A session that arrives after the winner is released again.
            if(winner){await this.closeQuietly(attempt);return;}
            winner={candidate,attempt,index};
            resolve(winner);
          }catch(e){
            if(signal?.aborted){lastError=e;return;}
            lastError=e;
          }finally{
            pending--;
            if(!winner&&pending===0)resolve({error:lastError});
          }
        })();
      }
    });
  }
  // Start the core for a session and prove the tunnel with a real HTTPS
  // request before the connection is announced.
  async bringUp({id,session,progress,systemProxy,signal,stage}){
    stage.stage='core';
    this.emit('connecting',`در حال راه‌اندازی هسته آرگو${progress}…`);
    const status=await this.core.start(clientConfig(session),{systemProxy:false,probe:false});this.ensure(id);
    stage.stage='verify';
    this.emit('connecting',`در حال آزمون HTTPS از مسیر آرگو${progress}…`);
    const begun=performance.now();
    const ok=await this.verify(status.httpPort,{timeout:15000,signal});this.ensure(id);
    const pingMs=Math.max(1,Math.round(performance.now()-begun));
    if(!ok||!this.core.proc)throw new Error('آزمون HTTPS از مسیر آرگو موفق نبود.');
    let proxyError=null;
    if(systemProxy){
      // Record ownership before starting the registry write. Stop waits
      // for this whole start job before retrying any needed rollback.
      stage.stage='proxy';
      this.needsRestore=true;
      try{await this.proxy.activate(status.httpPort);}
      catch(e){
        // The tunnel is already proven. A refused Windows proxy write (a
        // policy, another VPN client, a locked key) falls back to the local
        // proxy instead of throwing the working connection away.
        proxyError=e;this.needsRestore=false;
      }
      this.ensure(id);
      if(!this.core.proc)throw new Error('هسته آرگو متوقف شد.');
    }
    this.session=session;
    const proxyNote=proxyError?` پراکسی سیستم تنظیم نشد (${String(proxyError.message||proxyError).slice(0,80)})؛ پراکسی محلی را در برنامه‌ها وارد کن.`:'';
    this.emit('connected',proxyError?`آرگو پس از آزمون HTTPS متصل شد؛${proxyNote}`
      :systemProxy?'آرگو پس از آزمون HTTPS متصل شد؛ پراکسی سیستم ویندوز فعال است.':'آرگو پس از آزمون HTTPS متصل شد؛ پراکسی محلی فعال است.',
      {tested:true,httpPort:status.httpPort,socksPort:status.socksPort,pingMs,cleanupUncertain:false});
    this.startHeartbeat(id);
  }
  async connect({id,method,bridge,falcon,systemProxy}){
    const signal=this.controller.signal;let session=null;
    try{
      let candidates;
      if(method==='bridge')candidates=[this.impl.parseBridge(bridge)];
      else if(method==='falcon')candidates=[this.impl.parseFalcon(falcon)];
      else {
        this.emit('connecting','در حال دریافت و بررسی فهرست امضاشدهٔ آرگو…');
        const list=await this.impl.loadPublic({signal});this.ensure(id);
        // The signed parser bounds its list at 30. Test all of them rather
        // than silently giving up after six; the main button can cancel.
        candidates=list.candidates.slice(0,30);
      }
      let lastError;
      // A public server that is blocked or dead costs a full timeout. The
      // servers are therefore tried in small parallel groups, and the first
      // one that authenticates wins. Bridge and Falcon are single servers.
      const groupSize=4;
      for(let i=0;i<candidates.length;i+=groupSize){
        this.ensure(id);
        // Start every group from a clean error buffer, so the last line of the
        // core belongs to the server that was just tried.
        try{if(this.core)this.core.lastCoreError='';}catch{}
        const group=candidates.slice(i,i+groupSize);
        const progress=method==='public'?` (${i+1} از ${candidates.length})`:'';
        const stage={stage:'auth'};
        try{
          if(method==='public'&&group.length>1){
            this.emit('connecting',`در حال احراز هویت سرور آرگو${progress}…`);
            const raced=await this.raceGroup(group,signal);
            if(signal.aborted)throw new Error('اتصال آرگو لغو شد.');
            if(!raced.attempt){if(raced.error)lastError=raced.error;continue;}
            session=raced.attempt;
          }else{
            this.emit('connecting',`در حال احراز هویت سرور آرگو${progress}…`);
            session=await this.impl.authenticate(group[0],{signal});this.ensure(id);
          }
          await this.bringUp({id,session,progress,systemProxy,signal,stage});
          session=null;
          return this.snapshot();
        }catch(e){
          const coreNote=stage.stage==='core'?String(this.core?.lastCoreError||'').trim().replace(/\s+/g,' ').slice(-200):'';
          lastError=new Error(failureDetail(e,stage.stage)+(coreNote&&!(e?.message||'').includes(coreNote)?` (${coreNote})`:''));
          try{await this.release(session);session=null;}
          catch{this.emit('error','پاک‌سازی کامل تأید نشد؛ اتصال جدید را شروع نکند و پراکسی ویندوز را بررسی کنید.',
            {tested:false,cleanupUncertain:true});throw new Error('پاک‌سازی آرگو تأید نشد.');}
          this.ensure(id);
          // Retrying another remote server cannot repair a local Xray or
          // registry failure and could otherwise repeat proxy writes.
          if(stage.stage==='core'||stage.stage==='proxy')throw lastError;
        }
      }
      if(method==='public'&&lastError)throw new Error(`هیچ‌یک از ${candidates.length} سرور عمومی وصل نشد. آخرین خطا: ${lastError.message} پل معتبر را هم امتحان کن.`);
      throw lastError||new Error('هیچ سرور آرگو در دسترس نبود.');
    }catch(e){
      if(session){try{await this.release(session);}catch{this.state.cleanupUncertain=true;}}
      if(this.serial===id&&!signal.aborted){
        const message=this.state.cleanupUncertain?this.state.detail:(e?.message||'اتصال آرگو برقرار نشد.');
        this.emit('error',message,{tested:false,httpPort:0,socksPort:0});
      }
      throw e;
    }
  }
  startHeartbeat(id){
    // A single unanswered keepalive is common on a congested mobile link, so
    // one silent tick only counts as a warning. Two ticks in a row, each with
    // both attempts failed, end the session for safety.
    let misses=0;
    this.heartbeat=setInterval(()=>{
      if(this.heartbeatJob||this.serial!==id||!this.session)return;
      const run=(async()=>{
        for(let attempt=0;attempt<2;attempt++){
          try{
            await this.impl.sessionThroughProxy(this.session,this.state.httpPort,'keepalive',{signal:this.controller.signal,timeout:8000});
            misses=0;return;
          }
          catch{if(this.controller.signal.aborted||this.serial!==id)return;}
        }
        if(++misses<2)return;
        if(this.serial===id)void this.fail('نشست آرگو پاسخ نداد؛ اتصال برای ایمنی قطع شد.');
      })();this.heartbeatJob=run;
      run.finally(()=>{if(this.heartbeatJob===run)this.heartbeatJob=null;});
    },this.heartbeatMs);this.heartbeat.unref?.();
  }
  async fail(detail){
    if(this.state.state!=='connected')return;
    const old=this.serial;
    try{await this.stop();}catch{return;}
    if(this.serial===old+1&&!this.state.cleanupUncertain)this.emit('error',detail,{tested:false,httpPort:0,socksPort:0});
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    const start=this.startJob;this.serial++;this.controller?.abort();clearInterval(this.heartbeat);this.heartbeat=null;
    this.emit('disconnecting','در حال قطع آرگو و بازگردانی پراکسی…');
    const job=(async()=>{
      try{
        // If start is still running, interrupt the child now; the start job
        // remains responsible for its pending proxy write and own cleanup.
        const interrupt=start?this.stopCore():null;
        // Attach a rejection handler immediately; start can take longer than
        // the child-stop attempt, so delaying this would be unhandled.
        interrupt?.catch(()=>{});
        if(start)await start.catch(()=>{});
        if(interrupt)await interrupt;
        if(this.heartbeatJob)await this.heartbeatJob.catch(()=>{});
        const current=this.session;this.session=null;
        await this.release(current,{preferTunnel:true});
        this.emit('disconnected','اتصال آرگو قطع شد.',{httpPort:0,socksPort:0,tested:null,pingMs:null,cleanupUncertain:false});
        return this.snapshot();
      }catch(e){
        this.emit('error','بازگردانی پراکسی یا توقف هسته تأیید نشد؛ تنظیمات ویندوز را بررسی و دوباره قطع را امتحان کن.',{httpPort:0,socksPort:0,tested:false,cleanupUncertain:true});
        throw e;
      }
    })();this.stopJob=job;
    job.then(()=>{if(this.stopJob===job)this.stopJob=null;},()=>{if(this.stopJob===job)this.stopJob=null;});
    return job;
  }
}
module.exports={ArgoEngine,clientConfig};
