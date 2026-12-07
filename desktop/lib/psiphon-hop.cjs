'use strict';
// Runs the already bundled Psiphon executable as an isolated chain hop.
// It does not change the independent Shir-o-Khorshid controller or its profile.
const fs=require('node:fs/promises');
const path=require('node:path');
const readline=require('node:readline');
const {spawn}=require('node:child_process');
const {psiphonConfig}=require('./config.cjs');
const {sha256}=require('./thefeed.cjs');

// Pinned binary's Go build identifies shirokhorshid/psiphon-tunnel-core
// revision 520f37c980df6909830ad541b42c305e648ed60d. Its upstream-proxy
// selection excludes QUIC, in-proxy and refraction; UDPDial itself is NOT
// proxied. This additional allowlist, disabled tactics/replay, and disabled
// Psiphon split/fallback modes reduce bypass possibilities, but are not an OS
// firewall and do not guarantee that all DNS/UDP is confined.
const PSIPHON_SHA256='c1eb8d89b33b93e77d617407c6ab30e135522bacf2c4418ae17819565892e9cd';
const SAFE_TCP_PROTOCOLS=Object.freeze([
  'SSH','OSSH','TLS-OSSH','SHADOWSOCKS-OSSH',
  'UNFRONTED-MEEK-OSSH','UNFRONTED-MEEK-HTTPS-OSSH','UNFRONTED-MEEK-SESSION-TICKET-OSSH',
  'FRONTED-MEEK-OSSH','FRONTED-MEEK-CDN-OSSH','FRONTED-MEEK-HTTP-OSSH','FRONTED-MEEK-CDN-HTTP-OSSH'
]);
function strictChainConfig(config,port,settings){
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('پورت زنجیره نامعتبر است.');
  const protocols=settings?.shiroMode==='fronted'?SAFE_TCP_PROTOCOLS.filter(p=>p.startsWith('FRONTED-')):SAFE_TCP_PROTOCOLS;
  return {...config,UpstreamProxyURL:`http://127.0.0.1:${port}`,ListenInterface:'',
    DisableTunnels:false,SplitTunnelOwnRegion:false,SplitTunnelRegions:[],
    EnableLightProxy:false,EnableLightProxyFallback:false,EnablePersonalLightProxyTunnels:false,InproxyEnableProxy:false,
    DisableTactics:true,DisableReplay:true,InitialLimitTunnelProtocols:[],InitialLimitTunnelProtocolsCandidateCount:0,
    LimitTunnelProtocols:[...protocols]};
}
class PsiphonHop {
  constructor({binDir,dataDir,devBinary=null,onEvent=()=>{},workName='psiphon-chain',verifyHash=sha256,spawnChild=spawn}){
    this.binDir=binDir;this.work=path.join(dataDir,workName);this.devBinary=devBinary;this.onEvent=onEvent;this.verifyHash=verifyHash;this.spawnChild=spawnChild;
    this.child=null;this.startJob=null;this.stopJob=null;this.generation=0;this.rejectReady=null;this.ready=false;this.stopping=false;this.cleanupUncertain=false;
    this.terminating=new WeakMap();
  }
  active(){return !!this.child||!!this.startJob||!!this.stopJob||this.cleanupUncertain;}
  start(options={}){
    if(this.active())return Promise.reject(new Error('مسیر سایفون زنجیره در حال اجراست یا توقف قبلی تأیید نشده است.'));
    this.stopping=false;const generation=++this.generation;
    const job=this._start(generation,options);this.startJob=job;
    job.then(()=>{if(this.startJob===job)this.startJob=null;},()=>{if(this.startJob===job)this.startJob=null;});
    return job;
  }
  async _start(generation,{settings,upstreamHttpPort=0,strictUpstream=false,timeout=100000}={}){
    const check=()=>{if(generation!==this.generation)throw new Error('اتصال زنجیره لغو شد.');};
    const exe=this.devBinary||path.join(this.binDir,'psiphon-core.exe');
    const profile=path.join(this.binDir,'psiphon-default.json'),list=path.join(this.binDir,'server_list.dat');
    let child=null;
    try{
      await Promise.all([fs.access(exe),fs.access(profile),fs.access(list)]);check();
      if(strictUpstream&&!this.devBinary&&await this.verifyHash(exe)!==PSIPHON_SHA256)throw new Error('نسخهٔ هستهٔ سایفون برای زنجیره تأیید نشد؛ نصب را بررسی کن.');
      check();await fs.mkdir(this.work,{recursive:true});check();
      const base=JSON.parse(await fs.readFile(profile,'utf8'));check();
      let config=psiphonConfig(base,settings,0,0,this.work);
      if(strictUpstream)config=strictChainConfig(config,upstreamHttpPort,settings);
      else if(upstreamHttpPort){
        if(!Number.isInteger(upstreamHttpPort)||upstreamHttpPort<1||upstreamHttpPort>65535)throw new Error('پورت زنجیره نامعتبر است.');
        config.UpstreamProxyURL=`http://127.0.0.1:${upstreamHttpPort}`;
      }else delete config.UpstreamProxyURL;
      const configFile=path.join(this.work,'chain-config.json');
      await fs.writeFile(configFile,JSON.stringify(config),{mode:0o600});check();
      child=this.spawnChild(exe,['-config',configFile,'-serverList',list],{windowsHide:true,stdio:['ignore','ignore','pipe']});
      this.child=child;let httpPort=0,socksPort=0,tunnels=0,settled=false;
      const result=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>finish(new Error('برقراری تونل سایفون بیش از حد طول کشید.')),Math.min(Math.max(timeout,1000),180000));timer.unref?.();
        const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);this.rejectReady=null;if(error)reject(error);else resolve(value);};
        this.rejectReady=error=>finish(error);
        readline.createInterface({input:child.stderr}).on('line',line=>{
          if(line.length>100000||generation!==this.generation)return;
          let notice;try{notice=JSON.parse(line);}catch{return;}
          const d=notice.data||{};
          if(notice.noticeType==='ListeningHttpProxyPort'&&Number.isInteger(d.port)&&d.port>0&&d.port<65536)httpPort=d.port;
          if(notice.noticeType==='ListeningSocksProxyPort'&&Number.isInteger(d.port)&&d.port>0&&d.port<65536)socksPort=d.port;
          if(notice.noticeType==='Tunnels'){
            const prev=tunnels;tunnels=Number(d.count)||0;
            if(settled&&!this.stopping&&prev>0&&tunnels===0)this.onEvent('tunnel-lost');
            if(settled&&!this.stopping&&prev===0&&tunnels>0)this.onEvent('tunnel-restored');
          }
          if(!settled&&httpPort&&socksPort&&tunnels>0){this.ready=true;finish(null,{httpPort,socksPort});}
        });
        child.once('error',()=>{
          if(this.child!==child)return;
          if(!child.pid){this.child=null;this.ready=false;}
          if(!settled)finish(new Error('اجرای سایفون زنجیره ممکن نشد.'));else if(!this.stopping)this.onEvent('process-exit');
        });
        child.once('exit',()=>{
          if(this.child!==child)return;this.child=null;this.ready=false;
          if(!settled)finish(new Error('سایفون زنجیره پیش از برقراری تونل متوقف شد.'));else if(!this.stopping)this.onEvent('process-exit');
        });
      });
      check();return result;
    }catch(error){
      if(child&&this.child===child){
        const stopped=await this.terminate(child);if(!stopped)this.cleanupUncertain=true;
        if(stopped&&this.child===child)this.child=null;
      }
      this.ready=false;await fs.rm(path.join(this.work,'chain-config.json'),{force:true}).catch(()=>{});
      throw error;
    }
  }
  terminate(child){
    const existing=this.terminating.get(child);if(existing)return existing;
    const wait=(ms,request)=>new Promise(resolve=>{
      if(child.exitCode!==null||child.signalCode!==null)return resolve(true);
      let done=false,timer;
      const finish=ok=>{if(done)return;done=true;clearTimeout(timer);child.removeListener('exit',exited);child.removeListener('error',errored);resolve(ok);};
      const exited=()=>finish(true),errored=()=>{if(!child.pid)finish(true);};
      child.once('exit',exited);child.on('error',errored);timer=setTimeout(()=>finish(false),ms);timer.unref?.();
      try{request();}catch{if(!child.pid)finish(true);}
    });
    const job=(async()=>{
      if(await wait(3500,()=>child.kill()))return true;
      return await wait(2500,()=>child.kill('SIGKILL'));
    })();this.terminating.set(child,job);
    job.then(()=>{if(this.terminating.get(child)===job)this.terminating.delete(child);},()=>{if(this.terminating.get(child)===job)this.terminating.delete(child);});
    return job;
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    const job=this._stop();this.stopJob=job;
    job.then(()=>{if(this.stopJob===job)this.stopJob=null;},()=>{if(this.stopJob===job)this.stopJob=null;});return job;
  }
  async _stop(){
    ++this.generation;this.stopping=true;const startJob=this.startJob,child=this.child;this.ready=false;
    if(this.rejectReady){const reject=this.rejectReady;this.rejectReady=null;reject(new Error('اتصال زنجیره لغو شد.'));}
    let stopped=true;
    if(child){stopped=await this.terminate(child);if(stopped&&this.child===child)this.child=null;}
    if(startJob)await startJob.catch(()=>{});
    // A racing startup cannot spawn after its generation check; if it did
    // already spawn, also confirm that process has exited.
    if(this.child){const other=this.child;stopped=(await this.terminate(other))&&stopped;if(stopped&&this.child===other)this.child=null;}
    await fs.rm(path.join(this.work,'chain-config.json'),{force:true}).catch(()=>{});
    this.cleanupUncertain=!stopped;this.stopping=false;
    if(!stopped)throw new Error('توقف موتور سایفون تأیید نشد؛ پیش از اتصال دوباره وضعیت شبکه را بررسی کن.');
    return true;
  }
}
module.exports={PsiphonHop,PSIPHON_SHA256,SAFE_TCP_PROTOCOLS,strictChainConfig};
