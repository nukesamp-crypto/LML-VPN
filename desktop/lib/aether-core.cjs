'use strict';
const readline=require('node:readline');
const {spawn}=require('node:child_process');
const {traceViaProxy}=require('./aether-probes.cjs');
const {parseAllowedPeer}=require('./aether-options.cjs');
const {HttpSocksBridge}=require('./http-socks-bridge.cjs');
function problem(code,message){const error=new Error(message+' ['+code+']');error.aetherCode=code;return error;}
function pause(ms,signal){return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(new Error('اتصال لغو شد.'));
  const t=setTimeout(done,ms);function done(){signal?.removeEventListener('abort',abort);resolve();}
  function abort(){clearTimeout(t);signal?.removeEventListener('abort',abort);reject(new Error('اتصال لغو شد.'));}
  signal?.addEventListener('abort',abort,{once:true});
});}
function protocolForProfile(profile){return profile==='wg'?'wireguard':profile==='gool'?'gool':profile.startsWith('mim-')?'mim':'masque';}
function scanTimeout(scan){return ({turbo:95000,balanced:185000,stealth:250000,ironclad:250000,thorough:380000})[scan]||95000;}
const ERRORS=Object.freeze({
  ARGS:['A02','گزینه‌های هسته معتبر نیستند؛ تنظیمات پیشنهادی را انتخاب کن.'],
  CORE_FILE:['A03','فایل هسته پیدا نشد یا تغییر کرده است؛ نصب را بررسی کن.'],
  CONSOLE:['A04','آماده‌سازی اجرای هسته در ویندوز ممکن نشد.'],
  JOB:['A05','ویندوز اجازهٔ نظارت امن بر هسته را نداد.'],
  SPAWN:['A06','اجرای فایل هسته ممکن نشد؛ آنتی‌ویروس یا مجوز فایل را بررسی کن.'],
  CORE_EXIT:['A07','هسته قبل از برقراری اتصال متوقف شد.'],
  REGISTRATION:['A08','ساخت یا به‌روزرسانی هویت WARP ناموفق بود؛ اگر یک هویت سازگار روی همین دستگاه داری، با اجازهٔ خودت آن را محلی کپی کن.'],
  CONFIG:['A09','فایل هویت قابل خواندن نیست یا آسیب دیده است.'],
  START:['A01','اجرای محافظ هسته ممکن نشد؛ نصب و آنتی‌ویروس را بررسی کن.']
});
function safeError(kind){const [code,message]=ERRORS[kind]||ERRORS.CORE_EXIT;return problem(code,message);}
const EP='(\\d+\\.\\d+\\.\\d+\\.\\d+:\\d+|\\[[0-9a-fA-F:.]+\\]:\\d+)';
const MATCH={mim:new RegExp('masque-in-masque ready:\\s*'+EP+'\\s*\\(outer\\)','i'),gool:new RegExp('using cloudflare edge\\s+'+EP+'\\s*\\(outer\\)','i'),normal:new RegExp('using cloudflare edge\\s+'+EP+'(?:\\s|$)','i')};
class CoreProcess {
  constructor({guard,socksPort,httpPort,coreHttpPort=httpPort,config,profile,options,peer='auto',allowCoreOnly=false,onFailure=()=>{},onStage=()=>{},onPeer=()=>{},probe=traceViaProxy,spawnChild=spawn,timeout,stopTimeout=9000,killTimeout=2000,bridgeFactory=opts=>new HttpSocksBridge(opts)}){
    this.guard=guard;this.socksPort=socksPort;this.httpPort=httpPort;this.coreHttpPort=coreHttpPort;this.config=config;this.profile=profile;this.protocol=protocolForProfile(profile);this.expectedPeer=peer;this.onFailure=onFailure;this.onStage=onStage;this.onPeer=onPeer;this.probe=probe;this.allowCoreOnly=allowCoreOnly;
    this.timeout=timeout||scanTimeout(options.aetherScan)+(profile.startsWith('mim-')?90000:0);this.stopTimeout=stopTimeout;this.killTimeout=killTimeout;
    this.child=null;this.error=null;this.exited=false;this.readySeen=false;this.stopping=false;this.peer=null;this.socksReady=false;this.httpReady=false;this.coreValidated=false;this.stopJob=null;this.lastStage='';this.problemHint='';
    // The compatible HTTP front-end talks only to the core's SOCKS port. Its
    // listener is separate from the core's own auxiliary HTTP listener.
    this.bridge=coreHttpPort===httpPort?null:bridgeFactory({socksPort,httpPort});
    this.bridgeReady=this.bridge?this.bridge.start().catch(()=>{this.error=problem('A18','آماده‌سازی پراکسی محلی ممکن نشد؛ پورت در حال استفاده است.');}):Promise.resolve();
    const args=['core',String(socksPort),String(coreHttpPort),config,profile,options.aetherScan,options.aetherNoise,options.aetherQuickReconnect?'1':'0',options.aetherFragment?'1':'0',options.aetherQuicV2?'1':'0',options.aetherPerformance,String(options.aetherMtu),peer,options.aetherIp,options.aetherEch?'1':'0'];
    const child=this.child=spawnChild(guard,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});
    child.stdin?.on('error',()=>{});
    const stage=message=>{if(message!==this.lastStage){this.lastStage=message;onStage(message);}};
    const watch=stream=>{
      if(!stream)return;
      const rl=readline.createInterface({input:stream,crlfDelay:Infinity});
      rl.on('line',line=>{
        if(line.length>32768)return;
        const marker=/^LML_CORE_ERROR=([A-Z_]+)\s*$/.exec(line.trim());
        if(marker){this.error=safeError(marker[1]==='CORE_EXIT'&&this.problemHint?this.problemHint:marker[1]);if(this.readySeen&&!this.stopping)onFailure(this.error.message);return;}
        // Only classify the raw core message locally; never store or forward it
        // because it can contain identity material, IPs and filesystem paths.
        if(/(?:registration|key enrollment).*(?:failed|error|too many|429)|(?:error|failed).*(?:registration|key enrollment)/i.test(line))this.problemHint='REGISTRATION';
        else if(/config parse:|config field .* must decode|the damaged file was moved/i.test(line))this.problemHint='CONFIG';
        if(/hunting for|scan mode=/i.test(line))stage('در حال جست‌وجوی دروازه در شبکه…');
        else if(/validating.*tunnel|validating data-plane/i.test(line))stage('در حال اعتبارسنجی مسیر داده…');
        else if(/provisioning dedicated|enrolling MASQUE/i.test(line))stage('در حال آماده‌سازی هویت WARP…');
        const m=(this.protocol==='mim'?MATCH.mim:this.protocol==='gool'?MATCH.gool:MATCH.normal).exec(line);
        if(m){
          const candidate=parseAllowedPeer(m[1],this.protocol);
          if(!candidate){this.error=problem('A10','دروازهٔ گزارش‌شده خارج از محدودهٔ مجاز است.');if(this.readySeen&&!this.stopping)onFailure(this.error.message);return;}
          const expected=this.expectedPeer==='auto'?null:parseAllowedPeer(this.expectedPeer,this.protocol);
          if(this.expectedPeer!=='auto'&&(!expected||candidate.value!==expected.value)){this.error=problem('A11','دروازهٔ اتصال با مسیر انتخاب‌شده یکسان نیست.');if(this.readySeen&&!this.stopping)onFailure(this.error.message);return;}
          this.peer=candidate;onPeer(candidate);stage('دروازه پیدا شد؛ در حال بررسی ارتباط امن…');
        }
        // A transport handshake or HTTP 200 alone does not validate the data
        // plane. Only trust the pinned core's exact end-to-end confirmation.
        // For the nested WireGuard mode the *inner* hop must be validated;
        // the outer hop alone is not sufficient.
        const validated=/tunnel validated \(end-to-end data confirmed\); exposing socks5/i.test(line);
        const innerValidated=/\[inner\] wireguard tunnel validated \(end-to-end data confirmed\)/i.test(line);
        if(this.protocol==='gool'?innerValidated:validated)this.coreValidated=true;
        if(line.includes(`socks5 server listening on 127.0.0.1:${socksPort}`))this.socksReady=true;
        if(line.includes(`http proxy listening on 127.0.0.1:${coreHttpPort}`))this.httpReady=true;
      });
    };
    watch(child.stdout);watch(child.stderr);
    child.on('error',()=>{this.error=safeError('START');if(!child.pid)this.exited=true;if(this.readySeen&&!this.stopping)this.onFailure(this.error.message);});
    child.once('exit',code=>{this.exited=true;if(!this.stopping){if(!this.error)this.error=this.readySeen?problem('A16','هستهٔ اتصال غیرمنتظره متوقف شد.'):safeError(this.problemHint||({2:'ARGS',3:'CORE_FILE',4:'JOB',5:'SPAWN'}[code]||'CORE_EXIT'));if(this.readySeen)this.onFailure(this.error.message);}});
  }
  async ready(signal){
    const deadline=Date.now()+this.timeout;await this.bridgeReady;
    while(Date.now()<deadline){
      if(signal?.aborted)throw new Error('اتصال لغو شد.');
      if(this.error)throw this.error;
      if(this.exited)throw safeError(this.problemHint||'CORE_EXIT');
      // Independent WARP/HTTPS verifies the path but cannot prove that Gool's
      // inner hop has actually been established. Require the pinned core's
      // explicit inner data-plane marker before claiming nested readiness.
      if(this.peer&&this.socksReady&&this.httpReady&&(this.protocol!=='gool'||this.coreValidated)){
        const v=await this.probe(this.httpPort,{timeout:this.allowCoreOnly?5000:8000,signal});
        if(signal?.aborted)throw new Error('اتصال لغو شد.');
        if(this.error||this.exited)throw this.error||safeError('CORE_EXIT');
        if(v?.reason==='warp-off')throw problem('A17','مسیر آزمایش‌شده خروجی امن مورد انتظار را تأیید نکرد.');
        if(v?.ok){this.readySeen=true;return {peer:this.peer,ms:v.ms,verification:v.verification||'warp'};}
        // The reference client relies on its core's own data-plane validated
        // message. Some networks block our independent test destinations even
        // when that core is working. Keep the proxy available, but explicitly
        // report it as unverified; never use this relaxation for TUN routing.
        if(this.allowCoreOnly&&this.coreValidated){this.readySeen=true;return {peer:this.peer,ms:null,verification:'core'};}
      }
      await pause(300,signal);
    }
    if(this.protocol==='gool'&&this.peer&&this.socksReady&&this.httpReady&&!this.coreValidated)throw problem('A19','لایهٔ داخلی اتصال دولایه تأیید نشد؛ WireGuard عادی یا حالت هوشمند را امتحان کن.');
    if(this.peer&&this.socksReady&&this.httpReady)throw problem('A12','هسته آماده شد اما آزمون HTTPS از مسیر آن پاسخ نداد.');
    if(this.lastStage.includes('هویت'))throw safeError('REGISTRATION');
    throw problem('A13','در زمان تعیین‌شده دروازهٔ سالم پیدا نشد؛ تنظیمات یا شبکه را بررسی کن.');
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    this.stopping=true;const child=this.child;
    this.stopJob=(async()=>{
      await this.bridgeReady;await this.bridge?.stop().catch(()=>{});
      if(!child||this.exited)return true;
      const wait=(ms,request)=>new Promise(resolve=>{
        let finished=false,timer;
        const finish=ok=>{if(finished)return;finished=true;clearTimeout(timer);child.removeListener('exit',exited);child.removeListener('error',failed);resolve(ok);};
        const exited=()=>finish(true),failed=()=>{if(!child.pid)finish(true);};
        child.once('exit',exited);child.on('error',failed);timer=setTimeout(()=>finish(false),ms);try{request();}catch{}
      });
      const closed=await wait(this.stopTimeout,()=>child.stdin?.end());if(closed||this.exited)return true;
      return await wait(this.killTimeout,()=>child.kill('SIGKILL'));
    })();return this.stopJob;
  }
}
module.exports={CoreProcess,parseAllowedPeer,pause,protocolForProfile,scanTimeout,problem,safeError};
