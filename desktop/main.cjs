'use strict';
const {app, BrowserWindow, WebContentsView, ipcMain, shell, session, dialog, clipboard, Tray, Menu, nativeImage} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const {DEFAULTS,cleanSettings,psiphonConfig,parseCdn} = require('./lib/config.cjs');
const lantern = require('./lib/lantern.cjs');
const {ProxyManager} = require('./lib/proxy.cjs');
const {createFeedFeature} = require('./lib/feed-window.cjs');
const {ConfigSources} = require('./lib/config-source.cjs');
const {hasLegacyRecovery,requireLegacyRecovery}=require('./lib/legacy-recovery.cjs');
const {PsiphonHop} = require('./lib/psiphon-hop.cjs');
const {ChainEngine,MODES} = require('./lib/chain-engine.cjs');
const {ConfigProbe} = require('./lib/config-probe.cjs');
const {AutoProbe} = require('./lib/auto-probe.cjs');
const {buildRouting} = require('./lib/routing.cjs');
const {ConfigEngine,verifyThroughProxy} = require('./lib/config-engine.cjs');
const {TorEngine} = require('./lib/tor-engine.cjs');
const {ArgoEngine} = require('./lib/argo-engine.cjs');
const {performance} = require('node:perf_hooks');
const {LanternPing} = require('./lib/lantern-ping.cjs');
const {ConnectionGuard} = require('./lib/connection-guard.cjs');
const {AetherEngine} = require('./lib/aether-engine.cjs');
const {AetherShiroChain} = require('./lib/aether-shiro-chain.cjs');
const {assertAether} = require('./lib/aether-options.cjs');
const {ExitCountry} = require('./lib/exit-country.cjs');
const {LanternPublicIP} = require('./lib/lantern-public-ip.cjs');
const {NetworkSpeed,formatRate} = require('./lib/network-speed.cjs');
const {SenpaiScanner} = require('./lib/senpai-scanner.cjs');
const {FastScanner} = require('./lib/fast-scanner.cjs');
const connectionGuard = new ConnectionGuard();
const exitCountryProbe = new ExitCountry();
const lanternPublicIPProbe = new LanternPublicIP();

const LINKS = Object.freeze({
  lanternWin:'https://s3.amazonaws.com/lantern.io/releases/production/11.0.0/lantern-installer.exe',
  lanternAndroid:'https://s3.amazonaws.com/lantern.io/releases/production/11.0.0/lantern-installer.apk',
  shiroAndroid:'https://github.com/shirokhorshid/shirokhorshid-android/releases/latest',
  lanternSource:'https://github.com/getlantern/lantern/releases/tag/v11.0.0',
  shiroSource:'https://github.com/shirokhorshid/shirokhorshid-android',
  psiphonCore:'https://github.com/shirokhorshid/psiphon-tunnel-core',
  help:'https://github.com/getlantern/lantern/issues',
  channel:'https://t.me/LML_panel',
  thefeedSource:'https://github.com/sartoopjj/thefeed',
  creditShiro:'https://github.com/shirokhorshid/psiphon-tunnel-core',
  creditPsiphon:'https://github.com/Psiphon-Labs/psiphon-tunnel-core',
  creditLantern:'https://github.com/getlantern/lantern',
  creditRadiance:'https://github.com/getlantern/radiance',
  creditWintun:'https://github.com/WireGuard/wintun',
  creditMehron:'https://github.com/CluvexStudio/MehrON/tree/4aae47b2ef089eb8750c91fd4a0186591d9fc85d',
  creditThefeed:'https://github.com/sartoopjj/thefeed',
  creditZedsecure:'https://github.com/CluvexStudio/ZedSecure',
  creditXrayfork:'https://github.com/CluvexStudio/Xray-core',
  creditXray:'https://github.com/XTLS/Xray-core',
  creditCronet:'https://github.com/SagerNet/cronet-go',
  creditNaive:'https://github.com/SagerNet/naiveproxy',
  creditChromium:'https://github.com/chromium/chromium',
  creditGeoip:'https://github.com/v2fly/geoip',
  creditGeosite:'https://github.com/v2fly/domain-list-community',
  creditFlags:'https://github.com/lipis/flag-icons',
  creditVazirmatn:'https://github.com/rastikerdar/vazirmatn',
  creditElectron:'https://github.com/electron/electron',
  creditNode:'https://github.com/nodejs/node',
  creditGo:'https://github.com/golang/go',
  creditSagerNet:'https://github.com/SagerNet/sing-box',
  creditAether:'https://github.com/CluvexStudio/Aether',
  creditSenpai:'https://github.com/MatinSenPai/SenPaiScanner',
  creditTor:'https://www.torproject.org/',
  creditLyrebird:'https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/lyrebird',
  creditSnowflake:'https://snowflake.torproject.org/',
  creditWireguard:'https://www.wireguard.com/',
  creditWarp:'https://www.cloudflare.com/1.1.1.1/',
  torBridges:'https://bridges.torproject.org/',
  argoHelp:'https://argovpn.com/argovpn-network',
});
let mainWindow, feedFeature, configSources, configEngine, chainEngine, torEngine, argoEngine, configProbe, autoProbe, aetherEngine, aetherChain, senpaiScanner, fastScanner, settings={...DEFAULTS}, proxy, psiphonProcess=null, stopping=false, quitting=false;
let coreTarget='shiro';
// Why the last connection attempt failed. The core's notices are consumed
// here only: no server address is ever forwarded to the renderer.
let coreDiag={attempts:0,connected:0,candidates:0,timeout:false,mustUpgrade:false,reason:'',remoteList:false,protocols:new Set()};
// The profile of the running core, kept so the direct fallback can reuse the
// same route settings.
let coreProfile=null;
// The tunnel mode of the running core, which may differ from the app setting
// when the game route is used.
let coreMode='normal';
let settingsSaveQueue=Promise.resolve();
let startupConnectPending=false;
let tray=null,speedMeter=null;
function configureTray(enabled){
  if(!enabled){speedMeter?.stop();speedMeter=null;tray?.destroy();tray=null;return;}
  if(tray)return;
  try{
    const icon=nativeImage.createFromPath(path.join(__dirname,'resources','icon.ico'));
    if(icon.isEmpty())throw new Error('missing icon');
    tray=new Tray(icon);tray.setToolTip('LML VPN | Network speed: checking…');
    tray.setContextMenu(Menu.buildFromTemplate([{label:'نمایش LML VPN',click:()=>{if(mainWindow){mainWindow.show();mainWindow.focus();}}},{type:'separator'},{label:'خروج کامل',click:()=>app.quit()}]));
    tray.on('double-click',()=>{if(mainWindow){mainWindow.show();mainWindow.focus();}});
    speedMeter=new NetworkSpeed({onSample:value=>{if(!tray)return;tray.setToolTip(value?`LML VPN | Total network  ↓ ${formatRate(value.download)}  ↑ ${formatRate(value.upload)}`:'LML VPN | Total network speed unavailable');}});
    speedMeter.start();
  }catch{speedMeter?.stop();speedMeter=null;try{tray?.destroy();}catch{}tray=null;throw new Error('نمایش سرعت در ناحیهٔ اعلان ویندوز ممکن نشد.');}
}
let scanStarting=false,scanStopping=false,scanStartJob=null,scanStopJob=null,notifyConfigs=()=>{};
const configView=(value=configSources?.snapshot()||{})=>({...value,scanRunning:!!(autoProbe?.enabled||scanStarting||scanStopping),scanStopping,testsWaiting:!!(autoProbe?.enabled&&(anyConfigActive()||anyAetherActive()||psiphonProcess||lanternConnectJob||lanternStopping||['connected','connecting','restarting','disconnecting'].includes(lanternState.state)))});
let configKind='direct';
const anyConfigActive=()=>!!(chainEngine?.active()||configEngine?.active()||torEngine?.active()||argoEngine?.active());
const anyAetherActive=()=>!!(aetherChain?.active()||aetherEngine?.active());
const senpaiBusy=()=>!!(senpaiScanner?.state?.running||senpaiScanner?.starting||senpaiScanner?.exit||senpaiScanner?.stopJob);
const configScanBusy=()=>!!(scanStarting||scanStopping||autoProbe?.enabled||configProbe?.job||configSources?.busy);
const aetherSnapshot=()=>((aetherChain?.active()||settings.aetherShiro)?aetherChain?.snapshot():aetherEngine?.snapshot());
let shiroState={state:'disconnected',detail:'آمادهٔ اتصال',httpPort:0,socksPort:0,regions:[],connectedAt:null,pingMs:null};
let lanternState={state:'unknown',detail:'وضعیت سرویس هنوز بررسی نشده است.'};
let lastLanternCheck=0, lanternStartedByUs=false, connectingProxy=false;
let lanternConnectJob=null, lanternController=null, lanternGeneration=0, lanternStopping=false;
const lanternPing=new LanternPing({selected:opts=>lantern.selectedLatency(opts),onChange:value=>{if(lanternState.state==='connected')lanternState={...lanternState,...value};}});
const dataDir=()=>app.getPath('userData');
const settingsPath=()=>path.join(dataDir(),'settings.json');
const legacyPending=()=>hasLegacyRecovery(app.getPath('appData'));
const requireSafeLegacy=async()=>{
  await requireLegacyRecovery(app.getPath('appData'));
  // An incomplete recovery belonging to this edition must be retried on
  // startup rather than overwritten by another connection.
  try{if(await proxy?.readSnapshot())throw new Error('pending');}
  catch{throw new Error('فایل بازیابی پراکسی این نسخه باقی مانده است؛ پراکسی ویندوز را بررسی و برنامه را دوباره اجرا کن.');}
};
const regionsPath=()=>path.join(dataDir(),'psiphon-regions.json');
const binDir=()=>app.isPackaged ? path.join(process.resourcesPath,'bin') : path.join(__dirname,'resources','bin');
const setShiro=(state,detail, extra={})=>{
 const connectedAt=state==='connected'?(shiroState.state==='connected'?shiroState.connectedAt:Date.now()):null;
 const next={...shiroState,state,detail,connectedAt,...extra};
 shiroState=next;
 if(['error','disconnected'].includes(state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();};
function save(){
  const p=settingsPath(),t=p+'.tmp',contents=JSON.stringify(settings,null,2);
  // A theme change can be saved while an IP is being applied. Serialize the
  // atomic temp-file renames and preserve the order of the captured states.
  const job=settingsSaveQueue.catch(()=>{}).then(async()=>{
    await fs.writeFile(t,contents,{mode:0o600});await fs.rename(t,p);
  });
  settingsSaveQueue=job;return job;
}
async function load(){
  try { settings=cleanSettings(JSON.parse(await fs.readFile(settingsPath(),'utf8'))); }
  catch { settings={...DEFAULTS}; }
  try { const values=JSON.parse(await fs.readFile(regionsPath(),'utf8')); if(Array.isArray(values)) shiroState.regions=[...new Set(values.filter(x=>typeof x==='string' && /^[A-Z]{2}$/.test(x)))].slice(0,100); } catch {}
}
async function refreshLantern(force=false,timeout){
  if (process.platform!=='win32') return lanternState={state:'unavailable',detail:'کنترل سرویس لنترن در این محیط ارائه نشده است.'};
  if (!force && Date.now()-lastLanternCheck < 2000) return lanternState;
  lastLanternCheck=Date.now();
  try {
    const s=await lantern.status(timeout ? {timeout} : undefined);
    const label={connected:'سرویس لنترن متصل است.',disconnected:'سرویس لنترن آماده است.',connecting:'لنترن در حال اتصال است.',disconnecting:'در حال قطع اتصال.',restarting:'در حال راه‌اندازی دوباره.',error:'سرویس لنترن خطا گزارش کرده است.'};
    const ping=lanternPing.update(s==='connected');
    lanternState={state:label[s]?s:'unknown',detail:label[s]||'وضعیت سرویس نامشخص است.',connectedAt:s==='connected'?(lanternState.state==='connected'?lanternState.connectedAt:Date.now()):null,...ping};
  } catch { lanternPing.update(false);lanternState={state:'unavailable',detail:'سرویس داخلی لنترن در دسترس نیست. این سرویس با نصب LML VPN ساخته می‌شود؛ نصب‌کننده را دوباره به‌عنوان مدیر اجرا کن.',pingMs:null}; }
  return lanternState;
}
async function snapshot(){
  if (settings.engine==='lantern' && !lanternConnectJob && !lanternStopping) await refreshLantern(false,2500);
  const aether=aetherSnapshot(),configConnection=(configKind==='argo'?argoEngine:configKind==='tor'?torEngine:configKind==='direct'?configEngine:chainEngine)?.snapshot();
  const configActive=configConnection?.state==='connected';
  const current=configActive?configConnection:settings.engine==='shiro'?shiroState:settings.engine==='aether'?aether:lanternState;
  const showingLantern=!configActive&&settings.engine==='lantern';
  const lanternPublicIP=lanternPublicIPProbe.update(showingLantern?lanternState:null);
  const proxiedExit=exitCountryProbe.update(showingLantern?null:current,configActive?'config-'+configKind:settings.engine);
  const exitCountry=showingLantern?{code:lanternPublicIP.code,pending:lanternPublicIP.pending}:proxiedExit;
  return {platform:'windows', settings:{...settings}, shiro:{...shiroState}, lantern:{...lanternState}, lanternPublicIP, aether,argo:argoEngine?.snapshot(),legacyRecoveryPending:await legacyPending(),configConnection,exitCountry,configProbe:configProbe?.snapshot(), autoConnectAtLaunch:startupConnectPending, version:app.getVersion()};
}
const coreState=()=>shiroState;
const procTunneled=child=>!!(child&&child._hasTunnel);
function applyCoreState(patch){const next={...coreState(),...patch};shiroState=next;return next;}
// Restarts the core once with the regular server set. Conduit relays are an
// optional route: when they do not answer, the direct route is tried.
function fallbackToDirect(proc){
  if(!psiphonProcess||psiphonProcess!==proc||stopping)return;
  try{proc.kill();}catch{}
  psiphonProcess=null;stopping=false;
  setShiro('connecting','رله‌های کاندوئیت پاسخ ندادند؛ مسیر مستقیم امتحان می‌شود…');
  void startShiro(()=>{},{...coreProfile,shiroMode:'normal',noConduitFallback:true}).catch(()=>{});
}
// A short, address free explanation of why the connection failed. The core
// reports the reason through its notices; without this the user only sees
// "the engine stopped" and cannot tell a blocked network from a broken
// configuration.
function coreFailureReason(){
  if(coreDiag.mustUpgrade)return 'رلهٔ کاندوئیت این نسخهٔ هسته را نپذیرفت؛ مسیر مستقیم را امتحان کن.';
  const parts=[];
  if(coreDiag.candidates)parts.push(`${coreDiag.candidates.toLocaleString('fa-IR')} سرور در فهرست بود`);
  else if(coreDiag.remoteList)parts.push('فهرست سرورهای راه دور دریافت شد');
  else parts.push('فهرست سرورهای راه دور دریافت نشد');
  if(coreDiag.attempts)parts.push(`${coreDiag.attempts.toLocaleString('fa-IR')} تلاش برای اتصال`);
  if(coreDiag.protocols.size)parts.push(`پروتکل‌ها: ${[...coreDiag.protocols].slice(0,4).join('، ')}`);
  if(coreDiag.timeout)parts.push('مهلت برقراری تونل تمام شد');
  let text=parts.join(' · ');
  if(coreDiag.reason)text+=` — ${coreDiag.reason}`;
  return text+'.';
}
async function onNotice(proc,notice){
  if (proc!==psiphonProcess || stopping || !notice || typeof notice!=='object') return;
  const d=notice.data || {}, kind=notice.noticeType;
  if (kind==='ConnectingServer') {coreDiag.attempts++;if(typeof d.protocol==='string')coreDiag.protocols.add(d.protocol);}
  if (kind==='ConnectedServer') coreDiag.connected++;
  if (kind==='CandidateServers' && Number.isFinite(Number(d.count))) coreDiag.candidates=Number(d.count);
  if (kind==='RemoteServerListResourceDownloaded') coreDiag.remoteList=true;
  if (kind==='EstablishTunnelTimeout') coreDiag.timeout=true;
  if (kind==='InproxyMustUpgrade') {
    coreDiag.mustUpgrade=true;
    // The in-proxy broker rejected this client and the core is about to
    // shut down. Conduit falls back to the direct route right away instead
    // of waiting for the generic fallback timer.
    if(coreMode==='conduit'&&psiphonProcess===proc)fallbackToDirect(proc);
  }
  if ((kind==='Error'||kind==='Warning') && typeof d.message==='string' && d.message.trim()) {
    const text=d.message.replace(/[\d]{1,3}(\.[\d]{1,3}){3}/g,'—').trim();
    if(text.length>180)coreDiag.reason=text.slice(0,180);
    else coreDiag.reason=text;
  }
  if (kind==='AvailableEgressRegions' && Array.isArray(d.regions)) {
    const regions=[...new Set(d.regions.filter(x=>typeof x==='string' && /^[A-Z]{2}$/.test(x)))].slice(0,100);
    if(JSON.stringify(regions)!==JSON.stringify(coreState().regions)) {applyCoreState({regions}); void fs.writeFile(regionsPath(),JSON.stringify(regions),{mode:0o600}).catch(()=>{});}
  }
  if (kind==='ListeningHttpProxyPort' && Number.isInteger(d.port)) applyCoreState({httpPort:d.port});
  if (kind==='ListeningSocksProxyPort' && Number.isInteger(d.port)) applyCoreState({socksPort:d.port});
  if (kind==='Tunnels') {
    if (Number(d.count)>0) proc._hasTunnel=true;
    else if (proc._hasTunnel) {proc._hasTunnel=false; setShiro('connecting','تونل قطع شد؛ در حال تلاش دوباره.');}
  }
  // Ports can arrive before or after tunnel notices.
  const current=coreState();
  if (proc._hasTunnel && current.httpPort>0 && current.socksPort>0 && current.state!=='connected' && !connectingProxy) {
    connectingProxy=true;
    try {
      if (settings.systemProxy) await proxy.activate(current.httpPort);
      if (proc!==psiphonProcess || stopping) { if (settings.systemProxy) await proxy.restore(); return; }
      setShiro('connected',settings.systemProxy?'تونل برقرار شد؛ پراکسی سیستم فعال است.':'تونل برقرار شد؛ فقط پراکسی محلی فعال است.',{pingMs:null});
      const started=performance.now(),port=current.httpPort;
      void verifyThroughProxy(port).then(ok=>{if(proc===psiphonProcess&&coreState().state==='connected'&&coreState().httpPort===port)setShiro('connected',coreState().detail,{pingMs:ok?Math.max(1,Math.round(performance.now()-started)):-1});});
    } catch(e) {
      setShiro('error',e.message||'فعال‌سازی پراکسی انجام نشد.');
      proc.kill();
    } finally {connectingProxy=false;}
  }
}
async function startShiro(check=()=>{},profile=null){
  await requireSafeLegacy();check();
  if(anyConfigActive()||configProbe?.snapshot().running)throw new Error('اول اتصال یا آزمون کانفیگ را قطع کن.');
  if(anyAetherActive())throw new Error('ابتدا اتر را قطع کن.');
  if (psiphonProcess) throw new Error('موتور شیر و خورشید در حال اجراست.');
  const ls=await refreshLantern(true,2500);check();
  if (['connected','connecting','restarting'].includes(ls.state)) throw new Error('اول اتصال لنترن را قطع کن، بعد موتور را عوض کن.');
  const core=path.join(binDir(),'psiphon-core.exe'), profileFile=path.join(binDir(),'psiphon-default.json'), list=path.join(binDir(),'server_list.dat');
  for(const f of [core,profileFile,list]) { try{await fs.access(f);}catch{throw new Error('فایل موتور یا پروفایل سایفون پیدا نشد؛ نصب را دوباره انجام بده.');} }
  const work=path.join(dataDir(),'psiphon'); await fs.mkdir(work,{recursive:true});
  const base=JSON.parse(await fs.readFile(profileFile,'utf8'));
  const effective=profile?{...settings,...profile}:settings;
  coreTarget=profile&&profile.target?profile.target:'shiro';
  coreProfile=profile?{...profile}:null;
  coreMode=effective.shiroMode||'normal';
  // 0 lets the core choose available local-only ports and report them in its notices.
  const config=psiphonConfig(base,effective,0,0,work);
  const cfgFile=path.join(work,'config.json');
  await fs.writeFile(cfgFile,JSON.stringify(config),{mode:0o600});check();
  setShiro('connecting','در حال پیدا کردن مسیر اتصال…',{httpPort:0,socksPort:0,pingMs:null});
  coreDiag={attempts:0,connected:0,candidates:0,timeout:false,mustUpgrade:false,reason:'',remoteList:false,protocols:new Set()};
  stopping=false;
  const child=spawn(core,['-config',cfgFile,'-serverList',list],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  psiphonProcess=child;
  readline.createInterface({input:child.stderr}).on('line',line=>{
    if(line.length>100_000) return;
    try {void onNotice(child,JSON.parse(line));} catch {}
  });
  child.once('error',()=>{if(child===psiphonProcess){psiphonProcess=null; setShiro('error','اجرای موتور سایفون ممکن نشد.');}});
  // Conduit is a relay network: when its relays do not answer in time the core
  // is restarted once with the regular server set.
  if(effective.shiroMode==='conduit'&&!profile?.noConduitFallback){
   const fallback=setTimeout(()=>{
    if(child!==psiphonProcess||procTunneled(child))return;
    fallbackToDirect(child);
   },25000);
   fallback.unref?.();
  }
  child.once('exit',async()=>{
    if(child!==psiphonProcess) return;
    psiphonProcess=null;
    const wasStopping=stopping; stopping=false;
    try {await proxy.restore();} catch {setShiro('error','بازگرداندن پراکسی سیستم ناموفق بود؛ تنظیمات پراکسی سیستم را بررسی کن.'); return;}
    if (wasStopping) setShiro('disconnected','اتصال قطع شد.',{httpPort:0,socksPort:0});
    else if(coreState().state!=='error') setShiro('error',coreFailureReason(),{httpPort:0,socksPort:0});
  });
  return snapshot();
}
async function stopShiro(){
  const child=psiphonProcess;
  if (!child) { await proxy.restore(); setShiro('disconnected','اتصال قطع است.',{httpPort:0,socksPort:0}); return; }
  stopping=true; setShiro('disconnecting','در حال قطع اتصال…');
  await new Promise(resolve=>{
    let settled=false; const done=()=>{if(!settled){settled=true;resolve();}};
    child.once('exit',done); child.once('error',done);
    try{child.kill();}catch{done();}
    setTimeout(done,4000).unref();
  });
  if (psiphonProcess===child) { psiphonProcess=null; try{child.kill('SIGKILL');}catch{} }
  await proxy.restore();
  stopping=false; setShiro('disconnected','اتصال قطع شد.',{httpPort:0,socksPort:0});
}
async function startLantern(check=()=>{}){
  await requireSafeLegacy();check();
  if(anyConfigActive()||configProbe?.snapshot().running)throw new Error('اول اتصال یا آزمون کانفیگ را قطع کن.');
  if(anyAetherActive())throw new Error('ابتدا اتر را قطع کن.');
  if (psiphonProcess) throw new Error('اول اتصال شیر و خورشید را قطع کن.');
  if (lanternConnectJob || lanternStopping) throw new Error('لنترن در حال تغییر وضعیت است.');
  const ls=await refreshLantern(true);check();
  if(ls.state==='unavailable') throw new Error(ls.detail);
  if(ls.state==='connected') return snapshot();
  if(ls.state!=='disconnected' && ls.state!=='error') throw new Error('سرویس لنترن در حال تغییر وضعیت است؛ کمی صبر کن.');
  const tag=settings.lanternTag;
  if(tag && !(await lantern.servers()).some(server=>server.tag===tag)) throw new Error('این سرور دیگر در دسترس نیست؛ دوباره کشور را انتخاب کن.');
  check();const generation=++lanternGeneration;
  const controller=new AbortController(); lanternController=controller;
  lanternState={state:'connecting',detail:'لنترن در حال اتصال است…'};
  lanternStartedByUs=true;
  // The service may take a long time to initialize. Do not block the WebView;
  // aborting this request and disconnecting allows the user to cancel it.
  const job=lantern.connect(tag,{signal:controller.signal}).then(async()=>{
    if(generation===lanternGeneration) await refreshLantern(true);
  }).catch(error=>{
    if(generation===lanternGeneration) {
      lanternStartedByUs=false;
      lanternState={state:'error',detail:error.message||'اتصال لنترن برقرار نشد.'};
      lastLanternCheck=Date.now();
    }
  }).finally(()=>{
    if(lanternConnectJob===job){lanternConnectJob=null;lanternController=null;}
  });
  lanternConnectJob=job;
  return snapshot();
}
async function stopLantern(){
  if(lanternStopping) return snapshot();
  lanternStopping=true; ++lanternGeneration;
  lanternPing.update(false);lanternPublicIPProbe.stop();lanternState={state:'disconnecting',detail:'در حال قطع اتصال لنترن…',pingMs:null};
  if(lanternController) lanternController.abort();
  try {
    // The service serializes disconnect behind any in-progress bring-up.
    await lantern.disconnect(); lanternStartedByUs=false;
    lanternConnectJob=null; lanternController=null;
    await refreshLantern(true);
  } catch(error) {
    lanternState={state:'error',detail:error.message||'قطع اتصال لنترن انجام نشد.'};
    lastLanternCheck=Date.now(); throw error;
  } finally {lanternStopping=false;}
  return snapshot();
}

async function startAether(check=()=>{}){
  await requireSafeLegacy();check();
  if(!aetherEngine)throw new Error('موتور اتر هنوز آماده نیست.');
  if(anyConfigActive()||configProbe?.snapshot().running)throw new Error('اول اتصال یا آزمون کانفیگ را قطع کن.');
  if(psiphonProcess||lanternConnectJob||lanternStopping)throw new Error('اول اتصال موتور فعلی را قطع کن.');
  const ls=await refreshLantern(true,2500);check();
  if(['connected','connecting','restarting','disconnecting'].includes(ls.state))throw new Error('ابتدا اتصال لنترن را قطع کن.');
  if(anyAetherActive())throw new Error('اتر در حال اجراست.');
  // Return immediately: discovery and the Windows UAC prompt may take time,
  // while a later disconnect can still cancel them.
  if(settings.aetherShiro){
    if(!aetherChain)throw new Error('موتور زنجیره هنوز آماده نیست.');
    void aetherChain.start({...settings}).catch(()=>{});
  }else void aetherEngine.start({...settings}).catch(()=>{});
  return snapshot();
}

async function invoke(method,data){
  switch(method){
    case 'snapshot': return snapshot();
    case 'openFeed': if(!feedFeature)throw new Error('TheFeed هنوز آماده نیست.'); return feedFeature.show(data?.bounds);
    case 'hideFeed': return feedFeature?.hide() ?? true;
    case 'feedPosition': feedFeature?.position(data?.bounds); return true;
    case 'retryFeed': if(!feedFeature)throw new Error('TheFeed هنوز آماده نیست.'); await feedFeature.retry();return true;

    case 'fastScanStatus': return await fastScanner.status();
    case 'fastScanStart': {
      if(senpaiBusy())throw new Error('یک اسکن دیگر در حال اجراست.');
      return fastScanner.start(data);
    }
    case 'fastScanStop': return await fastScanner.stop();
    case 'fastScanCopy': {
      const lines=fastScanner.eligible(data.ids).map(x=>x.id);
      if(!lines.length)throw new Error('نتیجهٔ آزموده‌شده‌ای برای کپی وجود ندارد.');
      await clipboard.writeText(lines.join('\n'));
      return {count:lines.length};
    }
    case 'senpaiStatus': return await senpaiScanner.status();
    case 'senpaiStart': {
      if(scanStarting||scanStopping||autoProbe?.enabled||configProbe?.job||configSources?.busy)throw new Error('ابتدا جست‌وجو و پینگ کانفیگ‌ها را متوقف کن.');
      return await senpaiScanner.start(data);
    }
    case 'senpaiStop': return await senpaiScanner.stop();
    case 'senpaiResume': {
      if(scanStarting||scanStopping||autoProbe?.enabled||configProbe?.job||configSources?.busy)throw new Error('ابتدا جست‌وجو و پینگ کانفیگ‌ها را متوقف کن.');
      return await senpaiScanner.resume();
    }
    case 'senpaiDiscardResume': return await senpaiScanner.discardResume();
    case 'senpaiSpeed': {
      if(scanStarting||scanStopping||autoProbe?.enabled||configProbe?.job||configSources?.busy)throw new Error('ابتدا جست‌وجو و پینگ کانفیگ‌ها را متوقف کن.');
      return await senpaiScanner.speed(data);
    }
    case 'senpaiCopy': {
      const lines=senpaiScanner.endpoints(data?.mode||'all',data?.id||'');if(!lines.length)throw new Error('IP پاسخ‌گویی برای کپی وجود ندارد.');
      await clipboard.writeText(lines.join('\n'));return {count:lines.length};
    }
    case 'senpaiSave': {
      const lines=senpaiScanner.endpoints(data?.mode||'all',data?.id||'');if(!lines.length)throw new Error('IP پاسخ‌گویی برای ذخیره وجود ندارد.');
      const choice=await dialog.showSaveDialog(mainWindow,{title:'ذخیرهٔ IPها',defaultPath:'SenPai-IP-results.txt',filters:[{name:'Text',extensions:['txt']}]});
      if(choice.canceled||!choice.filePath)return {saved:false};
      await fs.writeFile(choice.filePath,lines.join('\n')+'\n',{mode:0o600});return {saved:true,count:lines.length};
    }
    case 'lmlProfileApply': return connectionGuard.run(async check=>{
      if(psiphonProcess||lanternConnectJob||lanternStopping||anyConfigActive()||anyAetherActive())throw new Error('برای تغییر پروفایل تمیز، اتصال فعال را قطع کن.');
      const ids=data?.ids;
      if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(x=>typeof x!=='string'||x.length>80))throw new Error('ابتدا نتیجهٔ معتبر اسکن را انتخاب کن.');
      const rows=[...fastScanner.eligible(ids),...senpaiScanner.eligible(ids)]
        .filter((row,index,all)=>all.findIndex(x=>x.ip===row.ip)===index)
        .filter(row=>ids.includes(row.id));
      if(!rows.length)throw new Error('فقط IP عمومی CDN با آزمون HTTPS موفق روی پورت ۴۴۳ قابل افزودن است.');
      const {ips}=parseCdn(settings.lmlIPs,settings.lmlSNI);
      const combined=[...new Set([...ips,...rows.map(x=>x.ip)])].slice(0,100);
      settings=cleanSettings({...settings,lmlIPs:combined.join('\n')});await save();
      return {...await snapshot(),applied:rows.length};
    });
    case 'lmlProfileClear': return connectionGuard.run(async check=>{
      if(psiphonProcess||lanternConnectJob||lanternStopping||anyConfigActive()||anyAetherActive())throw new Error('برای تغییر پروفایل تمیز، اتصال فعال را قطع کن.');
      settings=cleanSettings({...settings,lmlIPs:'',lmlSNI:''});await save();return snapshot();
    });
    case 'senpaiApply': return connectionGuard.run(async check=>{
      if(psiphonProcess||lanternConnectJob||lanternStopping||anyConfigActive()||anyAetherActive())throw new Error('برای تغییر پروفایل LML، اول اتصال فعال را قطع کن.');
      if(settings.engine==='lantern'){
        const ls=await refreshLantern(true,2500);check();
        if(['connected','connecting','restarting','disconnecting'].includes(ls.state))throw new Error('برای تغییر پروفایل LML، اول اتصال فعال را قطع کن.');
      }
      const ids=data?.ids;
      if(!Array.isArray(ids)||!ids.length||ids.length>10||ids.some(x=>typeof x!=='string'||x.length>80))throw new Error('ابتدا نتیجهٔ معتبر اسکن را انتخاب کن.');
      const rows=senpaiScanner.eligible(ids);
      if(!rows.length||rows.length!==new Set(ids).size)throw new Error('فقط IP عمومی IPv4 موفق روی پورت ۴۴۳ قابل افزودن است.');
      const {ips}=parseCdn(settings.lmlIPs,settings.lmlSNI);
      const combined=[...new Set([...ips,...rows.map(x=>x.ip)])];
      if(combined.length>100)throw new Error('پروفایل LML حداکثر ۱۰۰ آدرس می‌پذیرد.');
      settings=cleanSettings({...settings,lmlIPs:combined.join('\n')});await save();return {...await snapshot(),applied:rows.length};
    });
    case 'argoStart': return connectionGuard.run(async check=>{
      try{
        await requireSafeLegacy();check();await autoProbe.pause();check();
        if(anyConfigActive()||anyAetherActive()||psiphonProcess||lanternConnectJob||lanternStopping||configProbe?.job)throw new Error('ابتدا اتصال و آزمون فعال را قطع کن.');
        const ls=await refreshLantern(true,2500);check();if(['connected','connecting','restarting','disconnecting'].includes(ls.state))throw new Error('ابتدا اتصال لنترن را قطع کن.');
        if(!['public','bridge','falcon'].includes(data?.method))throw new Error('روش آرگو معتبر نیست.');
        if(typeof data?.bridge!=='string'||data.bridge.length>16384||typeof data?.falcon!=='string'||data.falcon.length>300)throw new Error('ورودی آرگو معتبر نیست.');
        configKind='argo';void argoEngine.start({method:data.method,bridge:data.bridge,falcon:data.falcon,systemProxy:!!settings.systemProxy}).catch(()=>{});return snapshot();
      }finally{autoProbe.resume();notifyConfigs();}
    });
    case 'argoStop': connectionGuard.cancel();await argoEngine.stop();autoProbe.schedule();notifyConfigs();return snapshot();
    case 'configsList': return configView();
    case 'configsRefresh': {
      // One explicit user action starts both acquisition and live HTTPS tests.
      // No source fetch or probe starts merely by opening the page.
      if(scanStarting||scanStopping||autoProbe.enabled||configSources.busy||configProbe.job||connectionGuard.busy)throw new Error('جست‌وجو، آزمون یا اتصال دیگری در حال انجام است.');
      scanStarting=true;notifyConfigs();
      try{
        const job=connectionGuard.run(async check=>{
          await requireLegacyRecovery(app.getPath('appData'));check();await autoProbe.pause();check();
          // Acquisition can use the currently available network even while an
          // engine is connected. Verification stays queued until every LML
          // connection is disconnected, so tests are not silently chained.
          await refreshLantern(true,2500);check();
          autoProbe.enable();
          const fetching=configSources.refresh();
          fetching.catch(()=>{configSources.note='دریافت برخی منابع ناموفق بود؛ نتیجه‌های موفق تا این لحظه حفظ شدند.';configSources.emit();});
          autoProbe.resume();return true;
        });
        scanStartJob=job;await job;return configView();
      }finally{scanStarting=false;scanStartJob=null;autoProbe.resume();notifyConfigs();}
    }
    case 'configsTest': return connectionGuard.run(async check=>{
      try{
          await requireSafeLegacy();check();
        if(anyConfigActive()||anyAetherActive()||psiphonProcess||lanternConnectJob||lanternStopping)throw new Error('ابتدا اتصال فعلی را قطع کن.');
        await autoProbe.pause();check();
        const ls=await refreshLantern(true,2500);check();if(['connected','connecting','restarting','disconnecting'].includes(ls.state))throw new Error('اول اتصال لنترن را قطع کن.');
        if(anyConfigActive()||anyAetherActive()||psiphonProcess||lanternConnectJob||lanternStopping)throw new Error('ابتدا اتصال فعلی را قطع کن.');
        const view=configSources.snapshot();const ids=data?.all?[...view.items,...(view.savedItems||[])].map(c=>c.id):[data?.id];
        return configProbe.start(ids.filter(id=>configSources.get(id)));
      }finally{autoProbe.resume();}
    });
    case 'configsTestStop': {
      if(!scanStopJob){
        scanStopping=true;if(scanStarting||configProbe?.job)connectionGuard.cancel();notifyConfigs();
        const starting=scanStartJob;
        const job=(async()=>{
          // Cancel Google downloads and all Xray/HTTPS probes.
          await Promise.all([autoProbe.disable(),configSources.cancelRefresh()]);
          if(starting)await starting.catch(()=>{});
        })();scanStopJob=job;
        job.then(()=>{if(scanStopJob===job){scanStopJob=null;scanStopping=false;notifyConfigs();}},()=>{if(scanStopJob===job){scanStopJob=null;scanStopping=false;notifyConfigs();}});
      }
      await scanStopJob;return {...configProbe.snapshot(),configs:configView()};
    }
    case 'configsFavorite': await configSources.setFavorite(data?.id,data?.enabled);return configView();
    case 'configsRemove': return {removed:await configSources.remove(data?.id),...configView()};
    case 'configsRemoveFailed': return {removed:await configSources.removeFailed(),...configView()};
    case 'configsClearAll': {
      if(connectionGuard.busy||scanStarting||scanStopping||autoProbe.enabled||configSources.busy||configProbe?.job||anyConfigActive())throw new Error('ابتدا جست‌وجو، آزمون و اتصال کانفیگ را متوقف کن.');
      const answer=await dialog.showMessageBox(mainWindow,{type:'warning',buttons:['حذف همه','انصراف'],defaultId:1,cancelId:1,noLink:true,title:'حذف همهٔ کانفیگ‌ها',message:'همهٔ کانفیگ‌های این فهرست حذف شوند؟',detail:'کانفیگ‌های عادی ستاره‌دار و نتایج موقت حذف می‌شوند. نسخه‌های پشتیبان قدیمی دست‌نخورده می‌مانند.'});
      if(answer.response!==0)return {...configView(),cancelled:true};
      if(connectionGuard.busy||scanStarting||scanStopping||autoProbe.enabled||configSources.busy||configProbe?.job||anyConfigActive())throw new Error('ابتدا جست‌وجو، آزمون و اتصال کانفیگ را متوقف کن.');
      return {removed:await configSources.clearAll(),...configView()};
    }
    case 'configsRestore': await configSources.restoreRemoved();return configView();
    case 'configsConnect': return connectionGuard.run(async check=>{
      try{
        await requireSafeLegacy();check();
        // Connecting takes precedence over the background scan; interrupted
        // candidates stay pending and resume after the connection ends.
        await autoProbe.pause();check();
        if(anyConfigActive())throw new Error('ابتدا اتصال کانفیگ فعلی را قطع کن.');
        if(psiphonProcess||lanternConnectJob||lanternStopping||anyAetherActive())throw new Error('اول اتصال موتور فعلی را قطع کن.');
        const ls=await refreshLantern(true,2500);check();if(['connected','connecting','restarting','disconnecting'].includes(ls.state))throw new Error('اول اتصال لنترن را قطع کن.');
        // Tor is an independent route, not Xray-over-Tor or Tor-over-Xray.
        // It deliberately does not require or use a selected public config.
        if(data?.mode==='tor'){
          if(!torEngine)throw new Error('Tor هنوز آماده نیست.');
          const transport=data?.tor?.transport||'snowflake',bridges=data?.tor?.bridges||'';
          configKind='tor';void torEngine.start({transport,bridges,systemProxy:settings.systemProxy}).catch(()=>{});
          return snapshot();
        }
        if(typeof data?.id!=='string'||!/^([a-f0-9]{24})$/.test(data.id))throw new Error('کانفیگ معتبر انتخاب نشده است.');
        let c=configSources.getUsable(data.id);
        if(!c&&configSources.get?.(data.id)){
          // Never trust a cached DNS pin or a stale ping: re-test exactly the
          // chosen entry on this network before starting it.
          configProbe.start([data.id]);if(configProbe.job)await configProbe.job;check();c=configSources.getUsable(data.id);
        }
        if(!c)throw new Error('آزمون کانفیگ انتخابی در شبکهٔ فعلی موفق نشد یا کانفیگ حذف شده است.');
        const mode=data?.mode||'direct';if(mode!=='direct'&&!MODES.has(mode))throw new Error('حالت اتصال نامعتبر است.');
        const routing=buildRouting({preset:settings.routingPreset,custom:settings.routingCustom});
        configKind=mode==='direct'?'direct':'chain';
        if(mode==='direct')void configEngine.start(c,{systemProxy:settings.systemProxy,routing}).catch(()=>{});
        else chainEngine.start(c,{mode,settings:{...settings},systemProxy:settings.systemProxy,routing});
        return snapshot();
      }finally{autoProbe.resume();notifyConfigs();}
    });
    case 'configsDisconnect': connectionGuard.cancel();if(configKind==='argo')await argoEngine.stop();else if(configKind==='tor')await torEngine.stop();else if(configKind==='chain')await chainEngine.stop();else await configEngine.stop();autoProbe.schedule();notifyConfigs();return snapshot();
    case 'selectEngine': {
      if(connectionGuard.busy)throw new Error('ابتدا درخواست اتصال را کامل یا لغو کن.');
      if (!['shiro','lantern','aether'].includes(data?.engine)) throw new Error('موتور نامعتبر است.');
      if(anyConfigActive())throw new Error('برای تغییر موتور، اول اتصال کانفیگ را قطع کن.');
      if(anyAetherActive() && data.engine!=='aether')throw new Error('برای تغییر موتور، ابتدا اتر را قطع کن.');
      if(psiphonProcess && data.engine!=='shiro') throw new Error('برای تغییر موتور، اول اتصال شیر و خورشید را قطع کن.');
      if(settings.engine==='lantern' && data.engine!=='lantern') { if(lanternConnectJob || lanternStopping) throw new Error('ابتدا اتصال لنترن را قطع کن.'); const ls=await refreshLantern(true); if(['connected','connecting','restarting'].includes(ls.state)) throw new Error('برای تغییر موتور، اول لنترن را قطع کن.'); }
      settings=cleanSettings({...settings,engine:data.engine}); await save(); return snapshot();
    }
    case 'saveSettings': {
      const visualOnly=data&&Object.keys(data).every(k=>['theme','speedTray'].includes(k));
      if(!visualOnly&&(connectionGuard.busy||psiphonProcess||anyConfigActive()||anyAetherActive())) throw new Error('برای تغییر تنظیمات اتصال، اول اتصال فعال را قطع کن.');
      assertAether({...settings,...data});
      const next=cleanSettings({...settings,...data,engine:settings.engine});
      if(next.autoConnect&&!next.autoStart)throw new Error('برای اتصال خودکار، اجرای برنامه با ورود به ویندوز را نیز فعال کن.');
      if(next.speedTray!==settings.speedTray)configureTray(next.speedTray);
      app.setLoginItemSettings({name:'LML VPN',path:app.getPath('exe'),openAtLogin:next.autoStart,args:['--lml-login']}); settings=next; await save(); return snapshot();
    }
    case 'connectOnStartup': {
      if(!startupConnectPending)return snapshot();startupConnectPending=false;
      // Argo's bridge/domain inputs are intentionally not stored. Do not
      // silently start another engine or configuration after Windows login.
      if(data?.target==='config'&&data?.mode==='argo')return snapshot();
      if(data?.target==='config')return invoke('configsConnect',{id:data.id,mode:data.mode,tor:data.tor});
      return invoke('connect',{});
    }
    case 'connect': return connectionGuard.run(async check=>{
      try{await autoProbe.pause();check();      const start=settings.engine==='shiro'?startShiro:settings.engine==='lantern'?startLantern:startAether;return await start(check);}
      finally{autoProbe.resume();notifyConfigs();}
    });
    case 'disconnect': connectionGuard.cancel();{const result=settings.engine==='shiro' ? (await stopShiro(),await snapshot()) : settings.engine==='lantern'? await stopLantern() : ((aetherChain?.active()||settings.aetherShiro)?(await aetherChain.stop(),await snapshot()):(await aetherEngine.stop(),await snapshot()));autoProbe.schedule();notifyConfigs();return result;}
    case 'aetherCopyDiagnostic': {
      const st=aetherSnapshot()||{};
      // Deliberately omit IPs, paths, account data, raw logs and arbitrary text.
      const code=/^A[0-9]{2}$/.test(st.errorCode||'')?st.errorCode:(/\[(A[0-9]{2})\]/.exec(st.detail||'')?.[1]||'none');
      const lines=['LML version: '+app.getVersion(),'Connection state: '+(st.state||'unknown'),'Error code: '+code,
        'Protocol: '+settings.aetherProtocol,'Transport: '+settings.aetherTransport,'IP mode: '+settings.aetherIp,'Mode: '+settings.aetherMode,
        'Active profile: '+(st.profile||'none'),'Verification: '+(st.verification||'none'),
        'Aether to Psiphon: '+(st.chain?'on':'off'),'Chain HTTPS: '+(st.chainVerified?'ok':'not-verified'),
        'UDP (Aether only): '+(st.udpVerified===true?'ok':st.udpVerified===false?'failed':st.udpPending?'pending':'not-tested')];
      await clipboard.writeText(lines.join('\n'));return true;
    }
    case 'aetherDiagnose': {
      if(!aetherEngine)throw new Error('موتور اتر هنوز آماده نیست.');
      if(aetherChain?.active()&&aetherChain.snapshot().state!=='connected')throw new Error('ابتدا برقراری زنجیره را کامل کن.');
      // Like connection startup, diagnosis runs asynchronously so disconnect
      // remains responsive while network probes are in flight.
      void aetherEngine.diagnose().catch(()=>{});return snapshot();
    }
    case 'servers': return lantern.servers();
    case 'selectServer': {
      if(connectionGuard.busy)throw new Error('ابتدا درخواست اتصال را کامل یا لغو کن.');
      if(typeof data?.tag!=='string' || data.tag.length>256 || /[\x00-\x1f]/.test(data.tag)) throw new Error('سرور نامعتبر است.');
      const s=await refreshLantern(true); if (lanternConnectJob || lanternStopping || !['disconnected','error'].includes(s.state)) throw new Error('برای انتخاب سرور، ابتدا لنترن را قطع کن.');
      if(data.tag && !(await lantern.servers()).some(server=>server.tag===data.tag)) throw new Error('این سرور لنترن دیگر در دسترس نیست.');
      settings=cleanSettings({...settings,lanternTag:data.tag}); await save(); return snapshot();
    }
    case 'openNotices': {
      const file=app.isPackaged?path.join(process.resourcesPath,'licenses','THIRD-PARTY-NOTICES.md'):path.join(__dirname,'resources','licenses','THIRD-PARTY-NOTICES.md');
      const problem=await shell.openPath(file);if(problem)throw new Error('باز کردن متن مجوزها ممکن نشد.');return true;
    }
    case 'openLink': {const url=LINKS[data?.key]; if(!url)throw new Error('پیوند نامعتبر است.'); await shell.openExternal(url); return true;}
    default: throw new Error('عملیات نامعتبر است.');
  }
}
// Keep this experiment's user data and single-instance lock separate from the original.
app.setName('LML VPN');
app.setAppUserModelId('com.lmlvpn.desktop');
// Do not depend on package.json/productName for data isolation.
app.setPath('userData',path.join(app.getPath('appData'),'LML VPN'));
// Development-only isolation for automated desktop tests; never used in a packaged build.
if(!app.isPackaged && process.platform!=='win32' && process.env.LML_FEED_TEST_USER_DATA) app.setPath('userData',process.env.LML_FEED_TEST_USER_DATA);
const locked=app.requestSingleInstanceLock();
if(!locked) app.quit();
app.on('second-instance',()=>{ if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();if(!mainWindow.isVisible())mainWindow.show();mainWindow.focus();} });
app.whenReady().then(async()=>{
  await fs.mkdir(dataDir(),{recursive:true}); proxy=new ProxyManager(path.join(dataDir(),'proxy-backup.json'));
  lantern.configureHelper(path.join(binDir(),'lantern-ipc.exe'));
  // Leave Windows settings untouched until the earlier DNS edition has
  // recovered its own journals. A later restart can retry our own backup.
  try{if(!await legacyPending())await proxy.restore();}catch{setShiro('error','بازگرداندن پراکسی قبلی ممکن نشد؛ تنظیمات سیستم را بررسی کن.');}
  await load();
  startupConnectPending=!!(settings.autoStart&&settings.autoConnect&&process.argv.includes('--lml-login'));
  mainWindow=new BrowserWindow({width:1240,height:820,minWidth:920,minHeight:650,backgroundColor:'#f8f7f3',frame:false,show:false,icon:path.join(__dirname,'resources','icon.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const send=(channel,value)=>{if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed())mainWindow.webContents.send(channel,value);};
  feedFeature=createFeedFeature({app,WebContentsView,session,shell,dialog,binDir,getMainWindow:()=>mainWindow});
  // Limit renderer redraws while hundreds of probe results arrive.
  const queuedSend=(channel,delay=350)=>{let timer=null,last;return value=>{last=value;if(timer)return;timer=setTimeout(()=>{timer=null;send(channel,last);},delay);timer.unref?.();};};
  const sendConfigs=queuedSend('configs:updated'),sendProgress=queuedSend('configs:progress'),sendSenpai=queuedSend('senpai:updated');
  const sendFast=queuedSend('scanner-fast:updated');
  notifyConfigs=()=>sendConfigs(configView());
  configSources=new ConfigSources({app,binDir,onChange:value=>{sendConfigs(configView(value));autoProbe?.schedule();}});await configSources.load();
  const devXray=!app.isPackaged && process.platform!=='win32' && process.env.LML_XRAY_DEV_BIN;
  const devPsiphon=!app.isPackaged && process.platform!=='win32' && process.env.LML_PSIPHON_DEV_BIN;
  configEngine=new ConfigEngine({binDir:binDir(),dataDir:dataDir(),proxy,devBinary:devXray||null,onChange:value=>{chainEngine?.onXrayState(value);if(configKind==='direct'&&value.state==='connected'&&Number.isFinite(value.pingMs)&&value.id&&configSources.getUsable(value.id))configSources.setLatency(value.id,value.pingMs);if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});await configEngine.cleanup();
  const hop=new PsiphonHop({binDir:binDir(),dataDir:dataDir(),devBinary:devPsiphon||null});
  chainEngine=new ChainEngine({xray:configEngine,hop,proxy,onChange:value=>{if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});
  torEngine=new TorEngine({binDir:binDir(),dataDir:dataDir(),proxy,onChange:value=>{if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});
  argoEngine=new ArgoEngine({binDir:binDir(),dataDir:dataDir(),proxy,devBinary:devXray||null,onChange:value=>{if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});
  await argoEngine.core.cleanup();
  configProbe=new ConfigProbe({binDir:binDir(),dataDir:dataDir(),sources:configSources,devBinary:devXray||null,onChange:value=>{sendProgress(value);if(!value.running)autoProbe?.schedule();}});
  aetherEngine=new AetherEngine({binDir:binDir(),dataDir:dataDir(),proxy,onChange:value=>{aetherChain?.onAetherState(value);if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});
  const aetherHop=new PsiphonHop({binDir:binDir(),dataDir:dataDir(),devBinary:devPsiphon||null,workName:'psiphon-aether-chain'});
  aetherChain=new AetherShiroChain({aether:aetherEngine,hop:aetherHop,proxy,onChange:value=>{if(['error','disconnected'].includes(value.state))autoProbe?.schedule();if(autoProbe?.enabled)notifyConfigs();}});
  const devSenpai=!app.isPackaged && process.platform!=='win32' && process.env.LML_SENPAI_DEV_BIN;
  senpaiScanner=new SenpaiScanner({binDir:binDir(),dataDir:dataDir(),devBinary:devSenpai||null,onChange:sendSenpai});await senpaiScanner.cleanup();await senpaiScanner.refreshResume();
  fastScanner=new FastScanner({geoipFile:path.join(binDir(),'geoip.dat'),geo:configSources.geo,dataDir:dataDir(),onChange:sendFast});
  autoProbe=new AutoProbe({sources:configSources,probe:configProbe,goodCount:()=>configSources?.goodCount?.()||0,stopAfterGood:40,canRun:()=>!quitting&&!connectionGuard.busy&&!anyConfigActive()&&!anyAetherActive()&&!psiphonProcess&&!lanternConnectJob&&!lanternStopping&&!['connected','connecting','restarting','disconnecting'].includes(lanternState.state),canFinish:()=>!configSources.busy,onState:enabled=>{if(!enabled)configSources.finishScan?.();notifyConfigs();}});
  mainWindow.on('close',e=>{if(settings.speedTray&&tray&&!quitting){e.preventDefault();mainWindow.hide();}});
  mainWindow.on('closed',()=>{mainWindow=null;app.quit();});
  if(settings.speedTray){try{configureTray(true);}catch{settings.speedTray=false;await save().catch(()=>{});}}
  mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  mainWindow.webContents.on('will-navigate',(e)=>e.preventDefault());
  mainWindow.once('ready-to-show',()=>mainWindow.show());
  await mainWindow.loadFile(path.join(__dirname,'app','index.html'));
});
ipcMain.handle('lml:invoke',async(event,method,data)=>{
  if (!mainWindow || event.sender!==mainWindow.webContents || typeof method!=='string') throw new Error('دسترسی مجاز نیست.');
  return invoke(method,data);
});
ipcMain.on('lml:window',(event,action)=>{
  if(!mainWindow || event.sender!==mainWindow.webContents)return;
  if(action==='minimize')mainWindow.minimize();
  if(action==='maximize'){if(mainWindow.isMaximized())mainWindow.unmaximize();else mainWindow.maximize();}
  if(action==='close')mainWindow.close();
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',event=>{
  if(quitting)return; event.preventDefault(); quitting=true;connectionGuard.cancel();
  try{configureTray(false);}catch{}
  (async()=>{
    try{exitCountryProbe.stop();lanternPublicIPProbe.stop();}catch{}
    try{await Promise.all([senpaiScanner?.close(),fastScanner?.close()]);}catch{}
    try{await autoProbe?.stop();}catch{}
    try{await configProbe?.stop();}catch{}
    try{if(aetherChain?.active())await aetherChain.stop();}catch{}
    try{await aetherEngine?.stop();}catch{}
    try{await argoEngine?.stop();}catch{}
    try{await torEngine?.stop();}catch{}
    try{await chainEngine?.stop();}catch{}
    try{await configEngine?.stop();}catch{}
    try{await configSources?.stop();}catch{}
    try{await feedFeature?.stop();}catch{}
    try{await stopShiro();}catch{}
    if(lanternStartedByUs){try{await stopLantern();}catch{}}
    // A surviving backup means a proxy write/restore may be incomplete.
    // Do not silently quit and leave the user unable to identify the issue.
    let proxyPending=false;try{proxyPending=!!(await proxy?.readSnapshot());}catch{proxyPending=true;}
    if(proxyPending)await dialog.showMessageBox({type:'warning',title:'پراکسی نیاز به بررسی دارد',message:'بازگردانی پراکسی تأیید نشد.',detail:'تنظیمات پراکسی ویندوز را بررسی کن. پشتیبان این نسخهٔ آزمایشی حفظ شده است؛ برنامه را دوباره اجرا کن تا بازیابی دوباره تلاش شود.',buttons:['متوجه شدم']}).catch(()=>{});
  })().finally(()=>app.quit());
});
