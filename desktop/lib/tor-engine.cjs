'use strict';
// Standalone Tor, not a chain with the selected Xray configuration. The
// network-facing implementation and default bridges are from the Tor Project
// Expert Bundle; the HTTP adapter only forwards through Tor's SOCKS listener.
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const readline = require('node:readline');
const {spawn} = require('node:child_process');
const {performance} = require('node:perf_hooks');
const {sha256} = require('./thefeed.cjs');
const {freePort,verifyThroughProxy} = require('./config-engine.cjs');
const {HttpSocksBridge} = require('./http-socks-bridge.cjs');

// Obtained from the Tor Browser 16.0 Windows x86_64 expert bundle after
// verifying the Tor Browser Developers' detached signature and primary key.
const TOR_HASHES=Object.freeze({
  'tor.exe':'1607d98f5d13859077b1b349c55beba76b09acc788f0431fd824d11966fb1074',
  'pluggable_transports/lyrebird.exe':'6a8f58e82a39510f144bbef5815ece0762c8a632375da810e9d803d610622201',
  'pluggable_transports/pt_config.json':'3f11d303c30191b3b1d382b9badd882d87fd87550d061f7d25a1b31226fc9b75'
});
const TRANSPORTS=new Set(['snowflake','obfs4','direct','custom']);
const CUSTOM_TRANSPORTS=new Set(['snowflake','obfs4','webtunnel','meek_lite']);
const CANCEL='اتصال Tor لغو شد.';
const STOP_WARNING='بازگرداندن پراکسی قبلی یا توقف Tor تأیید نشد؛ تنظیمات پراکسی و پردازه‌های ویندوز را بررسی کن.';

async function verifyTorFiles(root){
  try{
    for(const [file,expected] of Object.entries(TOR_HASHES)){
      if(await sha256(path.join(root,...file.split('/')))!==expected)throw new Error('hash mismatch');
    }
  }catch{throw new Error('فایل‌های Tor تغییر کرده‌اند یا پیدا نشدند؛ نصب LML VPN را بررسی کن.');}
}
function quoteTor(value){
  const text=String(value);
  if(/[\x00\r\n]/.test(text))throw new Error('مسیر فایل Tor نامعتبر است.');
  // Tor's quoted config strings use C-style backslash escapes. Never invoke a
  // shell or concatenate user-supplied text into a command line.
  return '"'+text.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
}
function bridgeAddress(token){
  const match=/^(?:\[([^\]]+)\]|([^:]+)):(\d{1,5})$/.exec(token||'');
  if(!match||!net.isIP(match[1]||match[2]))return false;
  const port=Number(match[3]);return port>=1&&port<=65535;
}
function parseBridges(text){
  if(typeof text!=='string'||text.length>16000)throw new Error('متن پل Tor نامعتبر یا بیش از حد طولانی است.');
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'));
  if(!lines.length||lines.length>12)throw new Error('یک تا دوازده خط پل معتبر Tor وارد کن.');
  const result=[];
  for(let line of lines){
    if(line.length>1800||/[^\x20-\x7e]/.test(line))throw new Error('خط پل Tor نامعتبر است؛ هر پل را در یک خط وارد کن.');
    line=line.replace(/^bridge\s+/i,'');
    const parts=line.split(/\s+/);let address=0;
    if(CUSTOM_TRANSPORTS.has(parts[0]))address=1;
    if(!bridgeAddress(parts[address]))throw new Error('آدرس یا نوع پل Tor معتبر نیست.');
    let i=address+1;
    if(parts[i]&&/^[A-Fa-f0-9]{40}$/.test(parts[i]))i++;
    // Only key=value arguments are accepted after the address/fingerprint.
    // Exclude quotes, backslashes and # so a line cannot become a torrc
    // directive, shell command, or comment. Tor validates transport args.
    for(;i<parts.length;i++){
      if(!/^[A-Za-z][A-Za-z0-9_-]{0,63}=[A-Za-z0-9._~:/+?=,@%&;!$()*'\-]{1,1500}$/.test(parts[i]))
        throw new Error('پارامتر پل Tor معتبر نیست.');
    }
    result.push(parts.join(' '));
  }
  return result;
}
function buildTorrc({root,work,socksPort,transport,bridges,platform=process.platform}){
  if(!TRANSPORTS.has(transport)||!Number.isInteger(socksPort)||socksPort<1||socksPort>65535)throw new Error('تنظیمات Tor معتبر نیست.');
  // Tor tokenizes ClientTransportPlugin on whitespace even when an absolute
  // executable path is quoted. Run Tor with cwd=root and pass a fixed,
  // whitespace-free relative path so Program Files and user names with
  // spaces work without copying an executable to a writable directory.
  const plugin=platform==='win32'?'.\\pluggable_transports\\lyrebird.exe':'./pluggable_transports/lyrebird';
  const data=path.join(work,'state');
  const lines=[
    'ClientOnly 1',
    'AvoidDiskWrites 1',
    'DormantCanceledByStartup 1',
    'SocksPort 127.0.0.1:'+socksPort,
    'DataDirectory '+quoteTor(data),
    'GeoIPFile '+quoteTor(path.join(root,'geoip')),
    'GeoIPv6File '+quoteTor(path.join(root,'geoip6')),
    'Log notice stdout'
  ];
  if(transport!=='direct'){
    const selected=parseBridges(bridges);
    lines.push('UseBridges 1');
    lines.push('ClientTransportPlugin meek_lite,obfs4,webtunnel exec '+plugin);
    lines.push('ClientTransportPlugin snowflake exec '+plugin);
    for(const bridge of selected)lines.push('Bridge '+bridge);
  }
  return lines.join('\n')+'\n';
}
async function bundleBridges(root,transport,custom){
  if(transport==='direct')return '';
  if(transport==='custom')return parseBridges(custom).join('\n');
  const config=JSON.parse(await fs.readFile(path.join(root,'pluggable_transports','pt_config.json'),'utf8'));
  const lines=config?.bridges?.[transport];
  if(!Array.isArray(lines)||!lines.length)throw new Error('پل‌های پیش‌فرض Tor پیدا نشدند.');
  return parseBridges(lines.join('\n')).join('\n');
}
function waitBootstrap(child,{signal,timeout,onProgress=()=>{}}){
  return new Promise((resolve,reject)=>{
    let done=false;const rl=readline.createInterface({input:child.stdout,crlfDelay:Infinity});
    // The child might also emit diagnostics on stderr; drain but do not save
    // them because bridge information can be sensitive.
    child.stderr?.on('data',()=>{});
    const finish=error=>{
      if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);
      child.removeListener('error',failed);child.removeListener('exit',exited);rl.removeListener('line',line);
      rl.close();child.stdout?.resume();error?reject(error):resolve();
    };
    const abort=()=>finish(new Error(CANCEL));
    const failed=()=>finish(new Error('اجرای هستهٔ Tor ممکن نشد.'));
    const exited=()=>finish(new Error('هستهٔ Tor پیش از برقراری اتصال متوقف شد.'));
    const line=value=>{
      if(value.length>20000)return;
      const match=/Bootstrapped\s+(\d{1,3})%/i.exec(value);
      if(!match)return;const pct=Math.max(0,Math.min(100,Number(match[1])));
      onProgress(pct);if(pct===100)finish();
    };
    const timer=setTimeout(()=>finish(new Error('اتصال Tor زمان زیادی گرفت؛ Snowflake، obfs4 یا یک پل تازه را امتحان کن.')),timeout);
    if(signal?.aborted)return abort();
    signal?.addEventListener('abort',abort,{once:true});child.once('error',failed);child.once('exit',exited);rl.on('line',line);
  });
}
function stopProcess(child,timeout=5000){
  if(!child)return Promise.resolve(true);
  return new Promise(resolve=>{
    if(child.exitCode!==null||child.signalCode!==null)return resolve(true);
    let done=false;
    const finish=ok=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(hard);child.removeListener('exit',exited);child.removeListener('error',errored);resolve(ok);};
    const exited=()=>finish(true),errored=()=>finish(false);
    child.once('exit',exited);child.once('error',errored);
    const timer=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}},Math.max(250,timeout-500));
    const hard=setTimeout(()=>finish(false),timeout);
    try{if(!child.kill())finish(false);}catch{finish(false);}
  });
}
class TorEngine {
  constructor({binDir,dataDir,proxy,onChange=()=>{},platform=process.platform,root=null,
    verifyFiles=verifyTorFiles,spawnProcess=spawn,allocatePort=freePort,
    makeBridge=opts=>new HttpSocksBridge(opts),verify=verifyThroughProxy,bootstrapTimeout=240000,killTimeout=5000}){
    this.root=root||path.join(binDir,'tor');this.work=path.join(dataDir,'tor');this.proxy=proxy;this.onChange=onChange;
    this.platform=platform;this.verifyFiles=verifyFiles;this.spawnProcess=spawnProcess;this.allocatePort=allocatePort;
    this.makeBridge=makeBridge;this.verify=verify;this.bootstrapTimeout=bootstrapTimeout;this.killTimeout=killTimeout;
    this.proc=null;this.bridge=null;this.proxyOwned=false;this.busy=false;this.generation=0;this.controller=null;
    this.startJob=null;this.stopJob=null;this.cleanupJob=null;this.failedJob=null;this.cleanupUncertain=false;this.exited=false;
    this.state={state:'disconnected',detail:'Tor آماده است.',httpPort:0,socksPort:0,tested:null,name:'Tor',id:'',mode:'tor',pingMs:null,connectedAt:null};
  }
  set(state,detail,extra={}){
    const connectedAt=state==='connected'?(this.state.state==='connected'?this.state.connectedAt:Date.now()):null;
    this.state={...this.state,state,detail,connectedAt,...extra};this.onChange({...this.state});
  }
  snapshot(){return {...this.state,cleanupUncertain:this.cleanupUncertain};}
  active(){return this.busy||this.cleanupUncertain||!!this.proc||!!this.bridge||this.proxyOwned||['connecting','connected','disconnecting'].includes(this.state.state);}
  start({transport='snowflake',bridges='',systemProxy=true}={}){
    if(this.active()||this.startJob||this.stopJob||this.failedJob)throw new Error('ابتدا اتصال فعلی Tor را قطع کن.');
    if(!TRANSPORTS.has(transport))throw new Error('روش اتصال Tor نامعتبر است.');
    if(transport==='custom')parseBridges(bridges);
    if(this.platform!=='win32'&&!this.root)throw new Error('Tor در این محیط آماده نیست.');
    const generation=++this.generation,controller=this.controller=new AbortController();this.busy=true;this.exited=false;
    this.set('connecting','در حال آماده‌سازی Tor…',{httpPort:0,socksPort:0,tested:null,pingMs:null,transport});
    const job=this._start(generation,controller.signal,{transport,bridges,systemProxy:!!systemProxy});this.startJob=job;
    job.then(()=>{if(this.startJob===job)this.startJob=null;},()=>{if(this.startJob===job)this.startJob=null;});return job;
  }
  async _start(generation,signal,{transport,bridges,systemProxy}){
    const check=child=>{
      if(generation!==this.generation||signal.aborted)throw new Error(CANCEL);
      if(child&&(this.proc!==child||this.exited))throw new Error('هستهٔ Tor متوقف شد.');
    };
    try{
      await this.verifyFiles(this.root);check();
      const selected=await bundleBridges(this.root,transport,bridges);check();
      await fs.mkdir(path.join(this.work,'state'),{recursive:true,mode:0o700});check();
      const socksPort=await this.allocatePort();let httpPort=await this.allocatePort();
      while(httpPort===socksPort)httpPort=await this.allocatePort();check();
      const torrc=buildTorrc({root:this.root,work:this.work,socksPort,transport,bridges:selected,platform:this.platform});
      const configFile=path.join(this.work,'torrc');await fs.writeFile(configFile,torrc,{mode:0o600});check();
      const binary=path.join(this.root,this.platform==='win32'?'tor.exe':'tor');
      const child=this.spawnProcess(binary,['-f',configFile],{cwd:this.root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env}});
      this.proc=child;this.exited=false;
      child.once('error',()=>{if(this.proc===child){this.exited=true;if(this.state.state==='connected')void this.fail('اجرای Tor متوقف شد.');}});
      child.once('exit',()=>{if(this.proc===child){this.exited=true;if(this.state.state==='connected')void this.fail('Tor به‌طور غیرمنتظره متوقف شد.');}});
      await waitBootstrap(child,{signal,timeout:this.bootstrapTimeout,onProgress:pct=>{
        if(generation===this.generation&&!signal.aborted&&this.proc===child)this.set('connecting',`در حال اتصال به شبکهٔ Tor: ${pct}٪`,{progress:pct});
      }});check(child);
      const bridge=this.bridge=this.makeBridge({socksPort,httpPort});
      httpPort=await bridge.start();check(child);
      if(systemProxy){
        // Mark ownership before the asynchronous registry write so a stop
        // waits for the pending operation and restores even on a race/crash.
        this.proxyOwned=true;await this.proxy.activate(httpPort);check(child);
      }
      const prefix=systemProxy?'پراکسی سیستم از Tor استفاده می‌کند.':`Tor آماده است؛ HTTP 127.0.0.1:${httpPort} و SOCKS5 127.0.0.1:${socksPort}.`;
      this.set('connected',prefix+' در حال آزمون HTTPS…',{httpPort,socksPort,tested:null,pingMs:null,progress:100});
      const at=performance.now();
      void Promise.resolve().then(()=>this.verify(httpPort,{signal,timeout:25000})).then(ok=>{
        if(generation!==this.generation||signal.aborted||this.proc!==child||this.exited)return;
        this.set('connected',prefix+(ok?' آزمون HTTPS موفق بود.':' آزمون HTTPS پاسخ نداد؛ مسیر ممکن است محدود باشد.'),{tested:!!ok,pingMs:ok?Math.max(1,Math.round(performance.now()-at)):-1});
      }).catch(()=>{
        if(generation===this.generation&&!signal.aborted&&this.proc===child&&!this.exited)this.set('connected',prefix+' آزمون HTTPS پاسخ نداد.',{tested:false,pingMs:-1});
      });
      return this.snapshot();
    }catch(error){
      if(generation===this.generation){
        const clean=await this._cleanup();this.cleanupUncertain=!clean;this.busy=false;
        this.set('error',clean?(error?.message||'اتصال Tor برقرار نشد.'):STOP_WARNING,{httpPort:0,socksPort:0,tested:false,pingMs:null});
      }
      throw error;
    }finally{if(generation===this.generation)this.busy=false;}
  }
  _cleanup(){
    if(this.cleanupJob)return this.cleanupJob;
    const child=this.proc;this.proc=null;const bridge=this.bridge;this.bridge=null;const owned=this.proxyOwned;this.proxyOwned=false;
    const job=(async()=>{
      let clean=true;
      // Stop forwarding before restoring the previous setting. This is not a
      // note: restoring the previous system proxy can expose traffic.
      if(bridge){try{await bridge.stop();}catch{this.bridge=bridge;clean=false;}}
      if(owned){try{await this.proxy.restore();}catch{this.proxyOwned=true;clean=false;}}
      if(child){try{if(!await stopProcess(child,this.killTimeout)){this.proc=child;clean=false;}}catch{this.proc=child;clean=false;}}
      return clean;
    })();this.cleanupJob=job;
    job.then(()=>{if(this.cleanupJob===job)this.cleanupJob=null;},()=>{if(this.cleanupJob===job)this.cleanupJob=null;});return job;
  }
  fail(message){
    if(this.failedJob||this.stopJob)return this.failedJob||this.stopJob;
    ++this.generation;this.controller?.abort();this.busy=true;
    this.set('disconnecting','Tor متوقف شد؛ در حال بازگرداندن پراکسی…');
    const job=(async()=>{const clean=await this._cleanup();this.cleanupUncertain=!clean;this.busy=false;this.set('error',clean?message:STOP_WARNING,{httpPort:0,socksPort:0,tested:false,pingMs:null});})();
    this.failedJob=job;job.then(()=>{if(this.failedJob===job)this.failedJob=null;},()=>{if(this.failedJob===job)this.failedJob=null;});return job;
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    const job=this._stop();this.stopJob=job;
    job.then(()=>{if(this.stopJob===job)this.stopJob=null;},()=>{if(this.stopJob===job)this.stopJob=null;});return job;
  }
  async _stop(){
    ++this.generation;this.controller?.abort();this.busy=true;this.set('disconnecting','در حال قطع Tor…');
    // A concurrent start might still be writing the system proxy. Wait before
    // cleaning up so it cannot reactivate a proxy after stop completes.
    if(this.startJob)await this.startJob.catch(()=>{});
    if(this.failedJob)await this.failedJob.catch(()=>{});
    const clean=await this._cleanup();this.cleanupUncertain=!clean;this.busy=false;
    if(!clean){this.set('error',STOP_WARNING,{httpPort:0,socksPort:0,tested:false,pingMs:null});throw new Error(STOP_WARNING);}
    this.set('disconnected','اتصال Tor قطع است.',{httpPort:0,socksPort:0,tested:null,pingMs:null,progress:0});return this.snapshot();
  }
}
module.exports={TorEngine,TOR_HASHES,TRANSPORTS,verifyTorFiles,quoteTor,bridgeAddress,parseBridges,buildTorrc,bundleBridges,waitBootstrap,stopProcess,STOP_WARNING};
