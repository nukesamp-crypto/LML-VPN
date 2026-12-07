'use strict';
(() => {
  const $ = (sel, parent=document) => parent.querySelector(sel);
  const $$ = (sel, parent=document) => [...parent.querySelectorAll(sel)];
  const defaultSettings={engine:'shiro',systemProxy:true,autoStart:false,autoConnect:false,theme:'light',speedTray:false,shiroMode:'normal',cdnIPs:'',sniNames:'',region:'',lanternTag:'',aetherProtocol:'masque',aetherTransport:'auto',aetherMode:'system',aetherScan:'turbo',aetherNoise:'gfw',aetherPerformance:'auto',aetherIp:'dual',aetherQuickReconnect:true,aetherFragment:false,aetherQuicV2:true,aetherEch:false,aetherShiro:false,aetherMtu:0,aetherPeer:'',aetherSocksPort:0,aetherHttpPort:0};
  let previewSettings={...defaultSettings};
  try { previewSettings={...defaultSettings,...JSON.parse(localStorage.getItem('lml-preview-settings')||'{}')}; } catch {}
  const platform=window.lml?.platform || (window.LMLNative ? 'android' : 'preview');
  const demoSnapshot=()=>({platform:'preview',settings:{...previewSettings},shiro:{state:'preview',detail:'پیش‌نمایش؛ اتصال واقعی در مرورگر ممکن نیست.'},lantern:{state:'preview',detail:'پیش‌نمایش؛ اتصال واقعی در مرورگر ممکن نیست.'},aether:{state:'preview',detail:'پیش‌نمایش؛ اتصال واقعی در مرورگر ممکن نیست.'},version:'1.0.4'});
  const invoke = async (method,data={}) => {
    if(window.lml?.invoke) return window.lml.invoke(method,data);
    if(window.LMLNative){
      const result=JSON.parse(window.LMLNative.invoke(method,JSON.stringify(data)));
      if(!result.ok) throw new Error(result.error || 'عملیات انجام نشد.');
      return result.value;
    }
    switch(method){
      case 'snapshot': return demoSnapshot();
      case 'selectEngine': previewSettings.engine=data.engine; break;
      case 'saveSettings': previewSettings={...previewSettings,...data}; break;
      case 'selectServer': previewSettings.lanternTag=data.tag; break;
      case 'servers': return [];
      case 'openLink': throw new Error('لینک‌ها در پیش‌نمایش غیرفعال‌اند.');
      default: throw new Error('این فقط پیش‌نمایش رابط است؛ برای اتصال، برنامهٔ واقعی لازم است.');
    }
    try { localStorage.setItem('lml-preview-settings',JSON.stringify(previewSettings)); } catch {}
    return demoSnapshot();
  };
  let snap=null, hydrated=false, timer, allServers=[], serverLoaded=false, serverLoading=false, serverError='', actionBusy=false, countrySignature='', nextServerRetry=0, serverRetries=0, snapshotEpoch=0, pollPending=false, argoLocalError='';
  let activePage='home', configData={items:[],note:'',refreshing:false}, selectedConfig='', connectionTarget='engine', probeState={running:false,done:0,total:0};
  const configModes=['direct','psiphon-via-xray','xray-via-psiphon'];
  let persistedMode='direct',configMode='direct',savedTor={transport:'snowflake',bridges:''};
  try {
    const c=JSON.parse(localStorage.getItem('lml-config-choice-v1')||'{}');
    if(typeof c.id==='string'&&/^[a-f0-9]{24}$/.test(c.id))selectedConfig=c.id;
    if(configModes.includes(c.configMode))configMode=c.configMode;
    if(configModes.includes(c.mode)){persistedMode=c.mode;configMode=c.mode;}
    else if(['tor','argo'].includes(c.mode))persistedMode=c.mode; // independent home engines
    if(c.target==='config'&&(selectedConfig||['tor','argo'].includes(persistedMode)))connectionTarget='config';
  }catch{}
  try {const t=JSON.parse(localStorage.getItem('lml-tor-choice-v1')||'{}');if(['snowflake','obfs4','direct','custom'].includes(t.transport))savedTor.transport=t.transport;if(typeof t.bridges==='string'&&t.bridges.length<=16000)savedTor.bridges=t.bridges;}catch{}
  let savedArgoMethod='public';try{const value=localStorage.getItem('lml-argo-method-v1');if(['public','bridge','falcon'].includes(value))savedArgoMethod=value;}catch{}
  function saveConfigChoice(){try{localStorage.setItem('lml-config-choice-v1',JSON.stringify({id:selectedConfig,mode:persistedMode,configMode,target:connectionTarget}));}catch{}}
  function currentTorChoice(){return {transport:$('#home-tor-transport').value,bridges:$('#home-tor-bridges').value};}
  function saveTorChoice(){savedTor=currentTorChoice();try{localStorage.setItem('lml-tor-choice-v1',JSON.stringify(savedTor));}catch{}}
  function configConnectData(mode=persistedMode){saveTorChoice();return {id:mode==='tor'?'':selectedConfig,mode,tor:currentTorChoice()};}
  let scanStartPending=false,scanStopPending=false,scanEpoch=0,scanBeforeRequest=null;
  const CONFIG_PAGE_SIZE=50;let configPage=0,configRowsSignature='';
  let feedCreditTimer=null,senpaiCreditTimer=null,clockSince=null,clockFallback=null;
  const headings={home:['آزادی، فقط یک لمس فاصله داره.','موتور اتصال را انتخاب کن و دکمه را بزن.'],engines:['آی‌پی شیر و خورشید','آدرس‌های شیر و خورشید و تنظیمات موتورهای اتصال.'],scanner:['اسکنر IP','چند اسکنر مستقل CDN و WARP با نتیجه‌های قابل آزمون.'],tgproxies:['پروکسی تلگرام','جست‌وجو در کانال‌ها و آزمون واقعی مسیر تا دیتاسنتر تلگرام.'],settings:['همه‌چیز همون‌طور که تو می‌خوای.','تنظیمات برنامه رو شخصی‌سازی کن.'],feed:['تلگرام (The Feed)','TheFeed؛ کانال‌ها و پیام‌ها در همین پنجره.'],configs:['کانفیگ و زنجیره','کانفیگ‌های تلگرام با میرور TheFeed از طریق Google و آزمایش‌شده با اینترنت فعلی.'],credits:['با سپاس از سازندگان متن‌باز','']};
  function toast(message,error=false){
    const el=$('#toast'); el.textContent=message; el.classList.toggle('error',error); el.classList.add('show');
    clearTimeout(timer); timer=setTimeout(()=>el.classList.remove('show'),4200);
  }
  function message(err){
    let m=String(err?.message||err||'خطایی رخ داد.');
    if(m.includes('Error: '))m=m.substring(m.lastIndexOf('Error: ')+7);
    return m.length>260 ? m.slice(0,260)+'…' : m;
  }
  function feedBounds(){const r=$('#feed-viewport').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}
  function syncFeed(){if(activePage==='feed' && platform==='windows')void invoke('feedPosition',{bounds:feedBounds()}).catch(()=>{});}
  function go(page){
    if(!headings[page])return;
    if(activePage==='feed' && page!=='feed' && platform==='windows'){clearTimeout(feedCreditTimer);$('#feed-credit').classList.add('hidden');void invoke('hideFeed').catch(()=>{});}
    if(activePage==='scanner' && page!=='scanner'){clearTimeout(senpaiCreditTimer);$('#senpai-credit').classList.add('hidden');}
    activePage=page;
    $$('.page').forEach(el=>el.classList.toggle('active',el.dataset.page===page));
    $$('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.nav===page));
    $('#page-heading').textContent=headings[page][0]; $('#page-subheading').textContent=headings[page][1];
    document.querySelector('.main').scrollTo?.({top:0,behavior:'smooth'}); window.scrollTo({top:0,behavior:'smooth'});
    if(page==='scanner' && platform==='windows'){
      clearTimeout(senpaiCreditTimer);$('#senpai-credit').classList.remove('hidden');
      senpaiCreditTimer=setTimeout(()=>{if(activePage==='scanner')$('#senpai-credit').classList.add('hidden');},3000);
      void invoke('senpaiStatus').then(renderSenpai).catch(()=>{});
    }
    if(page==='feed' && platform==='windows'){
      clearTimeout(feedCreditTimer);$('#feed-credit').classList.remove('hidden');
      // Keep attribution visible for two seconds before placing the embedded view.
      feedCreditTimer=setTimeout(()=>{if(activePage==='feed'){$('#feed-credit').classList.add('hidden');void invoke('openFeed',{bounds:feedBounds()}).catch(e=>feedStatus({state:'error',message:message(e)}));}},2000);
    }

  }
  function feedStatus(st){
    const failed=st?.state==='error';$('#feed-message').textContent=failed?(st.message||'راه‌اندازی TheFeed ممکن نشد.'):'در حال آماده‌سازی TheFeed…';
    $('#feed-retry').classList.toggle('hidden',!failed);
  }
  window.lml?.onFeedStatus?.(feedStatus);
  window.addEventListener('resize',syncFeed);window.addEventListener('scroll',syncFeed,true);
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncFeed).observe($('#feed-viewport'));
  function engineName(e){return e==='lantern'?'لنترن':e==='aether'?'اتر':e==='tor'?'تور':e==='argo'?'آرگو':'شیر و خورشید';}
  const connectionStates=['connected','connecting','restarting','disconnecting'];
  function currentEngine(s){if(s.settings.engine==='shiro')return s.shiro;if(s.settings.engine==='lantern')return s.lantern;return s.aether;}
  function showConfig(s){
    if(['connected','connecting','disconnecting'].includes(s.configConnection?.state)||s.configConnection?.cleanupUncertain)return true;
    // An already running engine remains visible until it is disconnected. A
    // selected config must otherwise stay the next explicit connection intent.
    return platform==='windows'&&connectionTarget==='config'&&!connectionStates.includes(currentEngine(s)?.state);
  }
  function showsIndependent(s,mode){
    const st=s?.configConnection,active=connectionStates.includes(st?.state)||!!st?.cleanupUncertain;
    return !!s && showConfig(s) && (active?st?.mode===mode:persistedMode===mode);
  }
  const showsTor=s=>showsIndependent(s,'tor');
  const showsArgo=s=>showsIndependent(s,'argo');
  function stateInfo(s){
    if(platform==='preview')return {title:'پیش‌نمایش برنامه',top:'پیش‌نمایش',detail:'این صفحه اتصال واقعی ندارد.',kind:'preview'};
    const activeConfig=['connected','connecting','disconnecting'].includes(s.configConnection?.state)||!!s.configConnection?.cleanupUncertain;
    const showSelected=showConfig(s);
    let current=showSelected?(s.configConnection||{state:'disconnected'}):currentEngine(s);
    if(showSelected&&current.cleanupUncertain)return {title:'قطع کامل تأیید نشد',top:'نیاز به بررسی',detail:current.detail||'برای تلاش مجدد دکمهٔ قطع را بزن.',kind:'config-warning'};
    const independent=['tor','argo'];
    if(showSelected&&!activeConfig&&current.state==='error'&&((independent.includes(persistedMode)&&current.mode!==persistedMode)||(!independent.includes(persistedMode)&&independent.includes(current.mode))||(!independent.includes(persistedMode)&&!independent.includes(current.mode)&&current.id&&current.id!==selectedConfig)))current={state:'disconnected'};
    if(showSelected&&!activeConfig&&current.state==='disconnected'){
      if(persistedMode==='tor')return {title:'Tor آماده است',top:'قطع',detail:'برای اتصال مستقل به Tor دکمهٔ اتصال را بزن.',kind:'disconnected'};
      if(persistedMode==='argo')return {title:'آرگو آماده است',top:'قطع',detail:'روش اتصال را انتخاب کن و دکمهٔ اصلی را بزن.',kind:'disconnected'};
      return {title:selectedConfig?'کانفیگ انتخاب شد':'کانفیگ انتخاب نشده',top:'قطع',detail:selectedConfig?'برای اتصال با کانفیگ انتخاب‌شده، دکمهٔ اتصال را بزن.':'ابتدا یک کانفیگ را انتخاب کن.',kind:'disconnected'};
    }
    const map={disconnected:['قطع هستی','قطع'],connected:['متصل هستی','متصل'],connecting:['در حال اتصال','در حال اتصال'],disconnecting:['در حال قطع اتصال','در حال قطع'],restarting:['در حال اتصال مجدد','در حال اتصال'],unavailable:['سرویس در دسترس نیست','خطای سرویس'],error:['اتصال برقرار نشد','خطا'],unknown:['وضعیت نامشخص','نامشخص']};
    if(activeConfig && current?.state==='connected' && current.tested!==true){
      const failed=current.tested===false;
      return {title:failed?'آزمون مسیر ناموفق بود':'در حال بررسی مسیر',top:failed?'بررسی مسیر':'در حال بررسی',detail:current.detail||'',kind:failed?'config-warning':'config-checking'};
    }
    if(!showSelected&&s.settings.engine==='aether'&&current?.state==='connected'&&current.chain&&current.chainVerified!==true)return {title:'زنجیره نیاز به بررسی دارد',top:'تأیید نشده',detail:current.detail||'آزمون مسیر نهایی پاسخ نداد.',kind:'config-warning'};
    if(!showSelected&&s.settings.engine==='aether'&&current?.state==='connected'&&current.verification==='core')return {title:'اتصال نیاز به بررسی دارد',top:'تأیید نشده',detail:current.detail||'آزمون اینترنت پاسخ نداد.',kind:'config-warning'};
    const pair=map[current?.state]||map.unknown;
    return {title:pair[0],top:pair[1],detail:current?.detail||'',kind:current?.state||'unknown'};
  }
  function applyTheme(theme){const value=['dark','light'].includes(theme)?theme:'light';document.documentElement.dataset.theme=value;$('#theme-select').value=value;}
  function hydrate(s){
    if(!s?.settings)return;
    $('#cdn-ips').value=s.settings.cdnIPs||'';$('#sni-names').value=s.settings.sniNames||'';$('#shiro-mode').value=s.settings.shiroMode||'normal';
    $('#auto-start').checked=!!s.settings.autoStart;$('#auto-connect').checked=!!s.settings.autoConnect;$('#speed-tray').checked=!!s.settings.speedTray;$('#system-proxy').checked=!!s.settings.systemProxy;
    $('#config-mode').value=configMode;
    $('#home-tor-transport').value=savedTor.transport;$('#home-tor-bridges').value=savedTor.bridges;$('#argo-method').value=savedArgoMethod;applyTheme(s.settings.theme||'light');
    $('#shiro-use-lml').checked=!!s.settings.useLmlProfile;
    $('#routing-preset').value=s.settings.routingPreset||'global';$('#routing-custom').value=s.settings.routingCustom||'';hydrateAether(s.settings);hydrated=true;
  }
  function renderClock(){
    const seconds=clockSince===null?0:Math.max(0,Math.floor((Date.now()-clockSince)/1000));
    const fmt=n=>String(n).padStart(2,'0');
    $('#connection-timer').textContent=`${fmt(Math.floor(seconds/3600))}:${fmt(Math.floor(seconds/60)%60)}:${fmt(seconds%60)}`;
  }
  function updateMetrics(s,info,configActive){
    const current=configActive?s.configConnection:currentEngine(s);
    if(info.kind==='connected'){
      if(clockFallback===null)clockFallback=Date.now();
      const reported=Number(current?.connectedAt);clockSince=Number.isFinite(reported)&&reported>0&&reported<=Date.now()?reported:clockFallback;
    }else{clockSince=null;clockFallback=null;}
    const ms=current?.pingMs;
    $('#connection-ping').textContent=info.kind==='connected'&&Number.isFinite(ms)&&ms>=0?`${Math.round(ms)} ms`:'—';
    $('#connection-ping').title=ms===-1?'آزمون HTTPS ناموفق بود.':(current?.pingSource==='lantern'?'آخرین زمان پاسخ گزارش‌شده توسط موتور لنترن؛ نه پینگ ICMP':current?.pingSource==='system'?'زمان پاسخ HTTPS سیستم هنگام اتصال لنترن؛ بسته به قوانین مسیریابی ممکن است مستقیم باشد.':'زمان پاسخ HTTPS از مسیر اتصال؛ نه پینگ ICMP');
    renderClock();
  }
  function clockTick(){renderClock();setTimeout(clockTick,1000);}
  setTimeout(clockTick,1000);
  function update(s){
    if(!s?.settings)return; snap=s; if(!hydrated)hydrate(s);
    if(platform==='android' && s.lantern?.serversReady && Array.isArray(s.lantern.servers)) {
      allServers=s.lantern.servers; serverLoaded=true; serverLoading=false; serverError='';
    } else if(platform==='android' && serverLoading && s.lantern?.state==='error') {
      serverLoading=false; serverError='فهرست لنترن در دسترس نیست؛ دوباره تلاش کن.';
    }
    const engine=s.settings.engine, info=stateInfo(s), configActive=['connected','connecting','disconnecting'].includes(s.configConnection?.state)||!!s.configConnection?.cleanupUncertain, configDisplayed=showConfig(s),torDisplayed=showsTor(s),argoDisplayed=showsArgo(s);
    $$('[data-engine]').forEach(el=>{
      const selected=el.dataset.engine==='tor'?torDisplayed:el.dataset.engine==='argo'?argoDisplayed:el.dataset.engine===engine&&!configDisplayed;
      el.classList.toggle('active',selected);el.setAttribute('aria-pressed',String(selected));
    });
    $('#shiro-controls').classList.toggle('hidden',engine!=='shiro'||configDisplayed);
    $('#aether-home').classList.toggle('hidden',platform==='android'||engine!=='aether'||configDisplayed);
    $('#tor-home-controls').classList.toggle('hidden',!torDisplayed);
    $('#home-tor-custom').classList.toggle('hidden',!torDisplayed||$('#home-tor-transport').value!=='custom');
    renderArgo(s,argoDisplayed);
    $('#selected-engine-mini').textContent=configDisplayed?(argoDisplayed?'آرگو':torDisplayed?'Tor مستقل':selectedConfig||configActive?'کانفیگ · Xray':'کانفیگ · انتخاب کن'):(engine==='aether'&&(s.aether?.chain||s.settings.aetherShiro)?'شیر و خورشید از مسیر اتر':engineName(engine));
    $('#state-title').textContent=info.title; $('#state-detail').textContent=info.detail;
    $('#top-status').lastChild.textContent=info.top;
    const stateStyle=info.kind==='connected'?'connected':(info.kind==='config-warning'?'config-warning':(['connecting','restarting','config-checking'].includes(info.kind)?'connecting':''));
    $('#top-status').className='status-pill '+stateStyle;
    $('#state-dot').className='state-dot '+stateStyle;
    const power=$('#power-button');
    power.classList.toggle('is-connected',info.kind==='connected');
    power.classList.toggle('is-warning',info.kind==='config-warning');
    power.classList.toggle('is-busy',['connecting','disconnecting','restarting','config-checking'].includes(info.kind));
    power.setAttribute('aria-label',['connected','connecting','restarting','config-warning','config-checking'].includes(info.kind)?'قطع اتصال':'اتصال');
    power.disabled=actionBusy || info.kind==='disconnecting' || (argoDisplayed&&!configActive&&!!s.legacyRecoveryPending);
    const aetherMode=(s.aether?.mode||s.settings.aetherMode||'system');
    $('#scope-label').textContent=configDisplayed?(argoDisplayed?'پراکسی آرگو':torDisplayed?'پراکسی Tor':'پراکسی کانفیگ'):(platform==='android'?'VPN دستگاه':(engine==='aether'?({tun:'تونل سیستم · آزمایشی',system:'پراکسی سیستم',proxy:'پراکسی محلی'}[aetherMode]):engine==='lantern'?'سرویس داخلی لنترن':(s.settings.systemProxy?'پراکسی سیستم':'پراکسی محلی')));
    if(platform!=='android')$('#safety-note-text').textContent=argoDisplayed?'آرگو در اینجا پراکسی است، نه VPN کامل؛ همهٔ برنامه‌ها لزوماً از آن پیروی نمی‌کنند.':torDisplayed?'Tor اینجا پراکسی است، نه VPN کامل؛ همهٔ برنامه‌ها لزوماً از آن پیروی نمی‌کنند.':engine==='aether'&&!configDisplayed?((s.aether?.chain||s.settings.aetherShiro)?'زنجیره فقط پراکسی است و همهٔ DNS/UDP یا برنامه‌ها را محدود نمی‌کند.':(aetherMode==='tun'?'تونل آزمایشی است؛ شبکهٔ محلی و دروازه مستثنا هستند.':'پراکسی همهٔ برنامه‌ها را پوشش نمی‌دهد.')):engine==='lantern'?'IP لنترن از یک درخواست روی مسیر سیستم دیده می‌شود؛ مسیریابی تفکیکی ممکن است آن را مستقیم بفرستد.':'سایفون از پراکسی سیستم استفاده می‌کند؛ همهٔ برنامه‌ها لزوماً از آن پیروی نمی‌کنند.';
    renderAether(s);
    if(!configDisplayed && platform==='windows' && engine==='shiro' && s.shiro?.state==='connected' && !s.settings.systemProxy && s.shiro.httpPort){
      $('#state-detail').textContent=`پراکسی محلی HTTP: 127.0.0.1:${s.shiro.httpPort} — تنظیم سیستم خاموش است.`;
    }
    const exit=s.exitCountry||{},flag=$('#exit-flag'),exitLabel=$('#exit-country');
    if(/^[A-Z]{2}$/.test(exit.code||'')){
      flag.src=`assets/flags/${exit.code.toLowerCase()}.svg`;flag.alt=exit.code;flag.classList.remove('hidden');
      exitLabel.textContent=countryName(exit.code);
    }else{flag.classList.add('hidden');exitLabel.textContent=exit.pending?'در حال بررسی…':'نامشخص';}
    const showLanternIP=platform==='windows'&&engine==='lantern'&&!configDisplayed;
    $('#exit-country-title').textContent=showLanternIP?'کشورِ مشاهده‌شده برای این درخواست':'خروجی این اتصال';
    $('#lantern-public-ip').classList.toggle('hidden',!showLanternIP);
    const lip=s.lanternPublicIP||{};
    $('#lantern-ip-value').textContent=s.lantern?.state!=='connected'?'—':(lip.ip||((lip.pending)?'در حال بررسی…':'نامشخص'));
    updateMetrics(s,info,configDisplayed);
    if(s.configProbe)probeState=s.configProbe;renderCountries();renderConfigs();
  }
  function setArgoError(value=''){
    argoLocalError=value;
    const target=$('#argo-input-error');target.textContent=value;target.classList.toggle('hidden',!value);
  }
  function renderArgo(s,displayed){
    $('#argo-home-controls').classList.toggle('hidden',!displayed);
    const state=s.argo||{},active=connectionStates.includes(state.state)||!!state.cleanupUncertain;
    const mode=$('#argo-method').value,locked=active||actionBusy;
    $('#argo-method').disabled=locked;$('#argo-bridge').disabled=locked;$('#argo-falcon').disabled=locked;
    $('#argo-bridge-box').classList.toggle('hidden',mode!=='bridge');
    $('#argo-falcon-box').classList.toggle('hidden',mode!=='falcon');
    $('#argo-recovery').classList.toggle('hidden',!s.legacyRecoveryPending);
    const hasPort=state.state==='connected'&&state.tested===true&&Number.isInteger(state.httpPort)&&state.httpPort>0&&Number.isInteger(state.socksPort)&&state.socksPort>0;
    $('#argo-local').classList.toggle('hidden',!hasPort);
    if(hasPort)$('#argo-local').textContent=`HTTP 127.0.0.1:${state.httpPort}  ·  SOCKS5 127.0.0.1:${state.socksPort}`;
    $('#argo-input-error').textContent=argoLocalError;$('#argo-input-error').classList.toggle('hidden',!argoLocalError);
  }
  function currentArgoChoice(){
    const method=$('#argo-method').value;
    return {method,bridge:method==='bridge'?$('#argo-bridge').value:'',falcon:method==='falcon'?$('#argo-falcon').value.trim():''};
  }
  async function act(method,data,success){
    if(actionBusy)return null;
    ++snapshotEpoch;actionBusy=true; if(snap) update(snap);
    try {
      const result=await invoke(method,data);
      if(result?.settings)update(result);
      if(success)toast(success);
      return result;
    } catch(e){const detail=message(e);if(method==='argoStart')setArgoError(detail);toast(detail,true);return null;}
    finally {actionBusy=false;if(snap)update(snap);}
  }
  function countryName(code,fallback=''){
    try { return new Intl.DisplayNames(['fa'],{type:'region'}).of(code)||fallback||code; }
    catch { return ({DE:'آلمان',NL:'هلند',GB:'بریتانیا',US:'آمریکا',CA:'کانادا',FR:'فرانسه',TR:'ترکیه',SE:'سوئد'})[code]||fallback||code; }
  }
  function renderCountries(force=false){
    if(!snap)return;
    const tor=showsTor(snap),argo=showsArgo(snap),lantern=snap.settings.engine==='lantern',aether=snap.settings.engine==='aether',aetherShiro=aether&&!!snap.settings.aetherShiro;
    const current=tor||argo||(aether&&!aetherShiro)?'':lantern?(snap.settings.lanternTag||''):(snap.settings.region||'');
    const state=tor||argo?snap.configConnection?.state:currentEngine(snap)?.state;
    const regions=Array.isArray(snap.shiro?.regions)?snap.shiro.regions:[];
    const signature=JSON.stringify([tor,argo,lantern,aether,aetherShiro,current,state,regions,allServers,serverLoaded,serverLoading,serverError,actionBusy]);
    if(!force && signature===countrySignature)return; countrySignature=signature;
    const select=$('#home-region'), hint=$('#country-hint');
    select.replaceChildren();
    const auto=document.createElement('option'); auto.value=''; auto.textContent='انتخاب خودکار'; select.append(auto);
    const labels=new Map();
    if(tor){
      auto.textContent='انتخاب خودکار Tor';
      hint.textContent='کشور خروجی Tor اینجا انتخاب نمی‌شود و به مسیر شبکهٔ Tor بستگی دارد.';
    }else if(argo){
      auto.textContent='انتخاب خودکار آرگو';
      hint.textContent='کشور خروجی آرگو در این نسخه انتخابی نیست و به سرور و مسیر بستگی دارد.';
    }else if(aether&&!aetherShiro){
      auto.textContent='انتخاب خودکار WARP';
      hint.textContent='کشور خروجی در این حالت انتخابی نیست و به مسیر شبکه بستگی دارد.';
    }else if(lantern){
      for(const server of allServers){
        const base=[countryName(server.countryCode,server.country),server.city].filter(Boolean).join(' · ')||'موقعیت نامشخص';
        const n=(labels.get(base)||0)+1; labels.set(base,n);
        const option=document.createElement('option'); option.value=server.tag; option.textContent=base+(n>1?` (${n.toLocaleString('fa-IR')})`:''); select.append(option);
      }
      hint.textContent=serverLoading?'در حال دریافت فهرست واقعی لنترن…':serverError||(!serverLoaded?'فهرست واقعی لنترن را دریافت کن.':(allServers.length?'کشور و شهر از سرورهای فعلی لنترن است.':'هنوز سروری دریافت نشد؛ برنامه خودکار دوباره تلاش می‌کند.'));
    }else{
      const choices=[...new Set(['DE','NL','GB','US','CA','FR','TR',...regions])];
      for(const code of choices){if(!/^[A-Z]{2}$/.test(code))continue;const option=document.createElement('option');option.value=code;option.textContent=countryName(code);select.append(option);}
      hint.textContent=aetherShiro?'کشور خروجی شیر و خورشید در زنجیره؛ در دسترس بودن آن تضمین نمی‌شود.':'کشور را قبل از اتصال انتخاب کن؛ در دسترس بودن آن به سرورها و شبکه بستگی دارد.';
    }
    if(current && !Array.from(select.options).some(option=>option.value===current)){
      const missing=document.createElement('option');missing.value=current;missing.textContent='انتخاب قبلی در فهرست فعلی نیست';missing.disabled=true;select.append(missing);
    }
    select.value=current;
    select.disabled=tor||argo||(aether&&!aetherShiro)||actionBusy||['connected','connecting','restarting','disconnecting'].includes(state);
    $('#country-subtitle').textContent=tor?'تور':argo?'آرگو':aetherShiro?'شیر و خورشید در زنجیره':engineName(snap.settings.engine);
    $('#refresh-countries').classList.toggle('hidden',tor||argo||!lantern);
  }
  async function loadLanternServers(showMessage=false){
    if(serverLoading)return;
    serverLoading=true;serverError='';renderCountries(true);
    try{
      const values=await invoke('servers');
      if(!Array.isArray(values))throw new Error('فهرست لنترن نامعتبر بود.');
      allServers=values;
      if(platform!=='android'){
        serverLoaded=true;
        if(values.length){serverRetries=0;nextServerRetry=0;}else{serverRetries++;nextServerRetry=Date.now()+Math.min(30000,4000+serverRetries*2000);}
      }
      if(showMessage && platform!=='android')toast(values.length?`${values.length.toLocaleString('fa-IR')} سرور دریافت شد.`:'هنوز سروری آماده نیست؛ دوباره بررسی می‌شود.');
    }catch(e){serverError='سرویس یا فهرست لنترن در دسترس نیست؛ تلاش خودکار ادامه دارد.';nextServerRetry=Date.now()+15000;if(showMessage)toast(message(e),true);}
    finally{if(platform!=='android' || serverError)serverLoading=false;renderCountries(true);}
  }
  let aetherProtocol='masque',aetherDirty=false,aetherEventsSignature='';
  const protocolLabels={auto:'انتخاب هوشمند',masque:'MASQUE',wireguard:'WARP · WireGuard',gool:'cool',mim:'MASQUE in MASQUE'};
  const profileLabels={h3:'MASQUE · H3',h2:'MASQUE · H2',wg:'WARP · WireGuard',gool:'cool','mim-h3':'MASQUE-in-MASQUE · H3','mim-h2':'MASQUE-in-MASQUE · H2'};
  const protoHints={auto:'در اینترنت فعلی، مسیرهای H2، سپس H3 و در نهایت WireGuard به‌ترتیب بررسی می‌شوند؛ موقعیت مکانی ارسال نمی‌شود.',masque:'MASQUE با HTTP/3 یا HTTP/2 به WARP متصل می‌شود.',wireguard:'اتصال WARP با WireGuard و UDP از هستهٔ اتر انجام می‌شود؛ این برنامهٔ رسمی Cloudflare نیست.',gool:'cool حالت دولایهٔ آزمایشی است و اتصال آن در آزمون ما تأیید نشد.',mim:'دو مسیر MASQUE تو در تو ساخته می‌شوند. H3 در آزمون Linux و Wine تأیید نشد؛ H2 را امتحان کن.'};
  function setAetherProtocol(value){
    aetherProtocol=Object.hasOwn(protocolLabels,value)?value:'masque';
    $$('[data-aether-protocol]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.aetherProtocol===aetherProtocol)));
    $('#aether-protocol-hint').textContent=protoHints[aetherProtocol];
    refreshAetherControls();
  }
  function refreshAetherControls(){
    const masque=aetherProtocol==='auto'||aetherProtocol==='masque'||aetherProtocol==='mim',transport=$('#aether-transport').value,mode=$('#aether-mode').value;
    $('#aether-transport').disabled=!masque||aetherProtocol==='auto';$('#aether-mtu').disabled=!masque;$('#aether-peer').disabled=aetherProtocol==='auto';if(aetherProtocol==='auto')$('#aether-peer').value='';
    $('#aether-ech').disabled=!masque;$('#aether-fragment').disabled=!masque||transport==='h3';$('#aether-quic').disabled=!masque||transport==='h2';
    $('#aether-transport-hint').textContent=masque?(aetherProtocol==='auto'?'در انتخاب هوشمند، H2، H3 و سپس WireGuard امتحان می‌شوند.':'در حالت خودکار، ابتدا H2 و بعد H3 بررسی می‌شود.'):'برای این پروتکل کاربرد ندارد.';
    $('#aether-mode-hint').textContent=$('#aether-shiro').checked?(mode==='tun'?'برای این زنجیره حالت پراکسی سیستم یا محلی را انتخاب کن؛ TUN پشتیبانی نمی‌شود.':mode==='system'?'پراکسی نهایی سایفون روی ویندوز تنظیم می‌شود؛ اتر فقط مسیر اول است.':'پراکسی نهایی سایفون را در برنامه‌ها دستی تنظیم کن.'):
      (({system:'فقط برنامه‌هایی که پراکسی ویندوز را رعایت می‌کنند.',proxy:'برنامه‌ها باید نشانی پراکسی محلی را دستی تنظیم کنند.',tun:'آزمایشی؛ نیازمند اجازهٔ مدیر.'})[mode]||'');
  }
  function hydrateAether(settings){
    const v={...defaultSettings,...settings};
    $('#aether-ip').value=v.aetherIp;$('#aether-ech').checked=!!v.aetherEch;$('#aether-mode').value=v.aetherMode;$('#aether-transport').value=v.aetherTransport;$('#aether-scan').value=v.aetherScan;$('#aether-noise').value=v.aetherNoise;$('#aether-performance').value=v.aetherPerformance;
    $('#aether-quick').checked=!!v.aetherQuickReconnect;$('#aether-fragment').checked=!!v.aetherFragment;$('#aether-quic').checked=!!v.aetherQuicV2;$('#aether-shiro').checked=!!v.aetherShiro;
    $('#aether-peer').value=v.aetherPeer||'';$('#aether-mtu').value=v.aetherMtu||'';$('#aether-socks-port').value=v.aetherSocksPort||'';$('#aether-http-port').value=v.aetherHttpPort||'';
    setAetherProtocol(v.aetherProtocol);aetherDirty=false;$('#aether-save-status').textContent='تغییرات از اتصال بعدی اعمال می‌شوند.';
  }
  function markAetherDirty(){aetherDirty=true;$('#aether-save-status').textContent='تغییرات ذخیره نشده‌اند.';refreshAetherControls();}
  function readAether(){
    const num=id=>{const v=$(id).value.trim();return v===''?0:Number(v);};
    return {aetherProtocol,aetherMode:$('#aether-mode').value,aetherTransport:$('#aether-transport').value,aetherScan:$('#aether-scan').value,aetherNoise:$('#aether-noise').value,aetherPerformance:$('#aether-performance').value,aetherIp:$('#aether-ip').value,aetherEch:$('#aether-ech').checked,
      aetherQuickReconnect:$('#aether-quick').checked,aetherFragment:$('#aether-fragment').checked,aetherQuicV2:$('#aether-quic').checked,aetherShiro:$('#aether-shiro').checked,aetherPeer:$('#aether-peer').value.trim(),aetherMtu:num('#aether-mtu'),aetherSocksPort:num('#aether-socks-port'),aetherHttpPort:num('#aether-http-port')};
  }
  function renderAether(s){
    const a=s.aether||{},active=connectionStates.includes(a.state),labels={connected:'متصل',connecting:'در حال اتصال',disconnecting:'در حال قطع',error:'خطا',preview:'پیش‌نمایش',disconnected:'آمادهٔ اتصال'};
    $('#aether-hero-state').textContent=a.state==='connected'&&a.verification==='core'?'آماده؛ تأیید نشده':(labels[a.state]||'آمادهٔ اتصال');
    $('#aether-hero-detail').textContent=a.state==='connected'?((profileLabels[a.profile]||protocolLabels[s.settings.aetherProtocol]||'اتر')+(a.chain?' · سپس سایفون':'')):'از تنظیمات زیر مسیرت را انتخاب کن.';
    $('#aether-status').textContent=a.detail||'آمادهٔ اتصال';
    $('#aether-fields').disabled=active||actionBusy||!!a.cleanupUncertain;
    $('#aether-live-dot').className='aether-live-dot '+(a.state==='connected'&&a.verification==='core'?'connecting':(['connected','connecting','error'].includes(a.state)?a.state:''));
    $('#aether-live-protocol').textContent=profileLabels[a.profile]||'—';
    $('#aether-live-ping').textContent=a.state==='connected'&&Number.isFinite(a.pingMs)?`${Math.round(a.pingMs)} ms`:'—';
    $('#aether-udp-label').textContent=a.chain?'UDP / DNS · فقط اتر':a.mode==='tun'?'UDP / DNS · سیستم':'UDP / DNS · SOCKS5';
    $('#aether-live-udp').textContent=a.udpVerified===true?'یک پاسخ موفق':a.udpVerified===false?'ناموفق':a.udpPending?'در حال آزمون':'آزمون نشده';
    $('#aether-diagnose').disabled=a.state!=='connected'||!!a.diagnosing||actionBusy||!!a.cleanupUncertain;
    $('#aether-diagnose span').textContent=a.diagnosing?'در حال آزمون…':'آزمون دوبارهٔ مسیر';
    $('#aether-live-peer').textContent=a.peer||'—';
    $('#aether-live-socks').textContent=a.socksPort?`127.0.0.1:${a.socksPort}`:'—';$('#aether-live-http').textContent=a.httpPort?`127.0.0.1:${a.httpPort}`:'—';
    const events=Array.isArray(a.events)?a.events:[],signature=JSON.stringify(events);
    if(signature!==aetherEventsSignature){aetherEventsSignature=signature;const list=$('#aether-events');list.replaceChildren();
      if(!events.length){const li=document.createElement('li');li.textContent='هنوز اتصالی شروع نشده است.';list.append(li);}
      else for(const item of events.slice(-8).reverse()){const li=document.createElement('li');li.textContent=item.text;list.append(li);}
    }
  }
  $$('[data-aether-protocol]').forEach(button=>button.addEventListener('click',()=>{setAetherProtocol(button.dataset.aetherProtocol);markAetherDirty();}));
  $('#aether-fields').addEventListener('input',markAetherDirty);$('#aether-fields').addEventListener('change',markAetherDirty);
  $$('[data-aether-preset]').forEach(button=>button.addEventListener('click',()=>{
    setAetherProtocol('masque');$('#aether-mode').value='system';$('#aether-transport').value='auto';$('#aether-scan').value='turbo';
    $('#aether-noise').value='gfw';$('#aether-ip').value='dual';$('#aether-performance').value='auto';$('#aether-fragment').checked=false;$('#aether-ech').checked=false;
    $('#aether-quic').checked=true;$('#aether-quick').checked=true;$('#aether-shiro').checked=false;$('#aether-peer').value='';$('#aether-mtu').value='';$('#aether-socks-port').value='';$('#aether-http-port').value='';markAetherDirty();
  }));
  async function saveAetherIfDirty(){
    if(!aetherDirty)return true;
    const r=await act('saveSettings',readAether());if(!r?.settings)return false;hydrateAether(r.settings);return true;
  }
  $('#aether-save').addEventListener('click',async()=>{
    const r=await act('saveSettings',readAether(),'تنظیمات اتصال ذخیره شد.');if(r?.settings)hydrateAether(r.settings);
  });
  $('#aether-copy-diagnostic').addEventListener('click',()=>void act('aetherCopyDiagnostic',{},'گزارش بدون کلید خصوصی کپی شد.'));
  $('#aether-diagnose').addEventListener('click',()=>void act('aetherDiagnose',{},'آزمون دوبارهٔ مسیر شروع شد.'));
  document.addEventListener('click',async event=>{
    const nav=event.target.closest('[data-nav]'); if(nav){go(nav.dataset.nav);return;}
    const wc=event.target.closest('[data-window]'); if(wc && window.lml?.window){window.lml.window(wc.dataset.window);return;}
    const eng=event.target.closest('[data-engine]'); if(eng){
      if(['tor','argo'].includes(eng.dataset.engine)){
        const mode=eng.dataset.engine;
        if(platform!=='windows'){toast(`${engineName(mode)} در این نسخه برای ویندوز آماده شده است.`,true);return;}
        if(!snap||actionBusy)return;
        const st=snap.configConnection,configBusy=connectionStates.includes(st?.state)||!!st?.cleanupUncertain;
        if(configBusy||connectionStates.includes(currentEngine(snap)?.state)||snap.aether?.cleanupUncertain){
          if(!showsIndependent(snap,mode))toast('ابتدا اتصال فعلی را قطع کن.',true);return;
        }
        // Independent routes do not require a selected public configuration.
        ++snapshotEpoch;persistedMode=mode;connectionTarget='config';saveConfigChoice();setArgoError();update(snap);toast(`${engineName(mode)} انتخاب شد.`);return;
      }
      const result=await act('selectEngine',{engine:eng.dataset.engine});if(result){connectionTarget='engine';saveConfigChoice();update(result);toast(`${engineName(eng.dataset.engine)} انتخاب شد.`);if(eng.dataset.engine==='lantern')void loadLanternServers();}return;
    }
    const link=event.target.closest('[data-link]'); if(link){await act('openLink',{key:link.dataset.link});return;}
  });
  $('#power-button').addEventListener('click',async()=>{
    if(!snap)return;
    const configActive=['connected','connecting','disconnecting'].includes(snap.configConnection?.state)||snap.configConnection?.cleanupUncertain;
    const state=currentEngine(snap)?.state;
    if(configActive){await act(snap.configConnection?.mode==='argo'?'argoStop':'configsDisconnect',{});return;}
    // Do not silently replace an already active engine. Its disconnect finishes
    // first, and the following click connects the selected config.
    if(connectionStates.includes(state)){await act('disconnect',{});return;}
    if(platform==='windows'&&connectionTarget==='config'){
      if(persistedMode==='argo'){
        const data=currentArgoChoice();setArgoError();
        if(data.method==='bridge'&&!data.bridge.trim()){setArgoError('بلوک کامل پل آرگو را وارد کن.');$('#argo-bridge').focus();return;}
        if(data.method==='falcon'&&!data.falcon){setArgoError('دامنهٔ فالکن را وارد کن.');$('#argo-falcon').focus();return;}
        await act('argoStart',data);return;
      }
      if(!selectedConfig&&persistedMode!=='tor'){toast('ابتدا یک کانفیگ را انتخاب کن.',true);return;}
      await act('configsConnect',configConnectData());return;
    }
    if(platform==='windows'&&snap.settings.engine==='aether'&&!await saveAetherIfDirty())return;
    await act('connect',{});
  });
  $('#shiro-mode').addEventListener('change',async()=>{
    const r=await act('saveSettings',{shiroMode:$('#shiro-mode').value},'حالت شیر و خورشید برای اتصال بعدی ذخیره شد.');
    if(!r?.settings)$('#shiro-mode').value=snap?.settings.shiroMode||'normal';
  });
  $('#shiro-use-lml').addEventListener('change',async()=>{
    const r=await act('saveSettings',{useLmlProfile:$('#shiro-use-lml').checked},'پروفایل تمیز برای اتصال بعدی ذخیره شد.');
    if(!r?.settings)$('#shiro-use-lml').checked=!!snap?.settings.useLmlProfile;
  });
  $('#save-engine').addEventListener('click',async()=>{
    const data={cdnIPs:$('#cdn-ips').value,sniNames:$('#sni-names').value,useLmlProfile:$('#shiro-use-lml').checked};
    const r=await act('saveSettings',data,'تنظیمات ذخیره شد؛ در اتصال بعدی اعمال می‌شود.');if(r?.settings)hydrate(r);
  });
  $('#save-general').addEventListener('click',async()=>{
    const r=await act('saveSettings',{autoStart:$('#auto-start').checked,autoConnect:$('#auto-connect').checked,systemProxy:$('#system-proxy').checked},'تنظیمات ذخیره شد.');if(r?.settings)hydrate(r);
  });
  $('#auto-connect').addEventListener('change',()=>{if($('#auto-connect').checked)$('#auto-start').checked=true;});
  $('#auto-start').addEventListener('change',()=>{if(!$('#auto-start').checked)$('#auto-connect').checked=false;});
  $('#theme-select').addEventListener('change',async()=>{const old=snap?.settings.theme||'light',value=$('#theme-select').value;applyTheme(value);const r=await act('saveSettings',{theme:value},'پوسته ذخیره شد.');if(!r?.settings)applyTheme(old);});
  $('#speed-tray').addEventListener('change',async()=>{const r=await act('saveSettings',{speedTray:$('#speed-tray').checked},'تنظیم اعلان ذخیره شد.');if(!r?.settings)$('#speed-tray').checked=!!snap?.settings.speedTray;});
  $('#home-region').addEventListener('change',async event=>{
    if(!snap||showsTor(snap)||showsArgo(snap)||(snap.settings.engine==='aether'&&!snap.settings.aetherShiro))return;
    const lantern=snap.settings.engine==='lantern';
    const result=await act(lantern?'selectServer':'saveSettings',lantern?{tag:event.target.value}:{region:event.target.value});
    renderCountries(true);
    if(result)toast('کشور برای اتصال بعدی ذخیره شد.');
  });
  $('#refresh-countries').addEventListener('click',()=>{void loadLanternServers(true);});
  $('#feed-retry').addEventListener('click',async()=>{try{await invoke('retryFeed');}catch(e){feedStatus({state:'error',message:message(e)});}});
  function modeHint(){
    const mode=$('#config-mode').value;
    $('#config-mode-hint').textContent=mode==='psiphon-via-xray'?'سایفون از کانفیگ عبور می‌کند؛ حالت زنجیره فقط پراکسی است و کل سیستم را تونل نمی‌کند.':mode==='xray-via-psiphon'?'کانفیگ از سایفون عبور می‌کند؛ حالت زنجیره فقط پراکسی است و کل سیستم را تونل نمی‌کند.':'کانفیگ مستقیم فقط از پراکسی استفاده می‌کند و کل سیستم را تونل نمی‌کند.';
  }
  function renderConfigs(){
    // Favorites remain saved but are not live until HTTPS is tested again.
    const all=Array.isArray(configData.items)?configData.items:[];
    const select=$('#config-country-filter'),chosenCountry=select.value;
    const countries=[...new Set(all.map(x=>String(x.countryCode||'')).filter(x=>/^[A-Z]{2}$/.test(x)))].sort();
    const countryList=countries.join(',');
    if(select.dataset.options!==countryList){select.dataset.options=countryList;select.replaceChildren(new Option('همهٔ کشورها',''),new Option('نامشخص','unknown'),...countries.map(c=>new Option(c,c)));select.value=chosenCountry;if(select.selectedIndex<0)select.value='';}
    const proto=$('#config-protocol-filter').value,source=$('#config-source-filter').value,country=select.value;
    const list=all.filter(x=>(!proto||String(x.scheme).toLowerCase()===proto.toLowerCase())&&(!source||(source==='starred'?x.starred:x.source==='Google'))&&(!country||(country==='unknown'?!x.countryCode:x.countryCode===country)));
    if($('#config-sort').value==='latency')list.sort((a,b)=>(a.latency>0?a.latency:Infinity)-(b.latency>0?b.latency:Infinity));
    $('#config-count').textContent=`${all.length.toLocaleString('fa-IR')} مورد`;
    const savedWaiting=(configData.savedItems||[]).filter(x=>x.saved).length;
    $('#config-sources-note').textContent=savedWaiting?`${savedWaiting.toLocaleString('fa-IR')} کانفیگ ستاره‌دار ذخیره است؛ با «پینگ همه» دوباره آزمایش می‌شود و فقط در صورت موفقیت دیده می‌شود.`:'فقط نتیجه‌های آزموده‌شده نمایش داده می‌شوند؛ با ستاره ذخیره می‌شوند.';
    const waitingForNewScan=scanStartPending&&(!configData.scan||configData.scan.id===scanBeforeRequest);
    $('#config-note').textContent=(waitingForNewScan?'در حال آماده‌سازی جست‌وجوی جدید…':(configData.note||'برای پیدا کردن کانفیگ، دکمهٔ پیدا کردن و تست را بزن.'))+(configData.testsWaiting?' آزمون کانفیگ‌ها پس از قطع اتصال فعلی LML VPN ادامه می‌یابد.':'');
    const scanActive=!!(scanStartPending||configData.scanRunning||configData.refreshing||probeState.running);
    $('#config-refresh').disabled=scanActive||scanStopPending;
    const order=new Map(all.map((c,i)=>[c.id,i+1]));
    const pages=Math.max(1,Math.ceil(list.length/CONFIG_PAGE_SIZE));configPage=Math.min(configPage,pages-1);
    $('#config-page').textContent=`صفحهٔ ${(configPage+1).toLocaleString('fa-IR')} از ${pages.toLocaleString('fa-IR')}`;
    $('#config-prev').disabled=configPage===0;$('#config-next').disabled=configPage>=pages-1;
    const pageItems=list.slice(configPage*CONFIG_PAGE_SIZE,(configPage+1)*CONFIG_PAGE_SIZE);
    const signature=JSON.stringify([selectedConfig,configPage,pageItems.map(c=>[c.id,order.get(c.id),c.name,c.scheme,c.network,c.security,c.insecure,c.countryCode,c.countrySource,c.latency,c.saved,c.starred,c.legacy,c.source])]);
    const target=$('#config-list'),scrollTop=target.scrollTop;
    if(signature!==configRowsSignature){configRowsSignature=signature;target.replaceChildren();
    for(const c of pageItems){
      const row=document.createElement('div');row.className='config-item'+(selectedConfig===c.id?' selected':'');
      const button=document.createElement('button');button.className='config-pick';button.dataset.configId=c.id;button.setAttribute('aria-label',`انتخاب ${c.name} شماره ${order.get(c.id)}، ${c.source}`);
      const flag=document.createElement('span');flag.className='config-flag';
      if(/^[A-Z]{2}$/.test(c.countryCode||'')){
        const img=document.createElement('img');img.src=`assets/flags/${c.countryCode.toLowerCase()}.svg`;img.alt=c.countryCode;
        img.addEventListener('error',()=>{flag.textContent='◌';});flag.append(img);
        flag.title=c.countrySource==='ip'?'کشور تقریبی IP ورودی؛ الزاماً کشور خروجی نیست.':'پرچم اعلام‌شده در نام کانفیگ؛ تأیید موقعیت نیست.';
      }else{flag.textContent='◌';flag.title='کشور مشخص نیست';}
      const info=document.createElement('span');info.className='config-item-main';const title=document.createElement('b');title.textContent=c.name;const index=document.createElement('span');index.className='config-index';index.textContent=`#${order.get(c.id)}`;title.append(' ',index);
      const sub=document.createElement('small');sub.textContent=`${c.source||'Google'}  ·  ${c.network||''} / ${c.security||''}${c.insecure?'  ·  ⚠ TLS':''}${c.saved?'  ·  ذخیره‌شده؛ آزمون لازم':''}`;if(c.insecure)sub.className='unsafe';
      info.append(title,sub);const latency=document.createElement('span');latency.className='latency'+(c.latency===-1?' failed':'');latency.textContent=c.latency===-1?'ناموفق':(Number.isFinite(c.latency)&&c.latency>=0?`${Math.round(c.latency)} ms`:(c.saved?'ذخیره‌شده':'—'));
      const badge=document.createElement('span');badge.className='protocol';badge.textContent=c.scheme;button.append(flag,info,latency,badge);
      const star=document.createElement('button');star.type='button';star.className='config-star'+(c.starred?' is-starred':'');star.dataset.starConfig=c.id;star.dataset.starred=String(!!c.starred);star.textContent=c.starred?'★':'☆';star.title=c.starred?'برداشتن ستاره':'ذخیره با ستاره';star.setAttribute('aria-label',star.title+' '+c.name);star.setAttribute('aria-pressed',String(!!c.starred));row.append(button,star);
      const remove=document.createElement('button');remove.className='config-delete';remove.dataset.removeConfig=c.id;remove.type='button';remove.title='حذف کانفیگ';remove.setAttribute('aria-label',`حذف ${c.name} شماره ${order.get(c.id)}`);remove.textContent='×';row.append(remove);target.append(row);
    }
    target.scrollTop=scrollTop;}
    const chosen=all.find(x=>x.id===selectedConfig),selected=$('#config-selected');selected.replaceChildren();
    if(chosen){
      const name=document.createElement('strong');name.className='selected-name';name.dir='ltr';name.textContent=`${chosen.name} · #${order.get(chosen.id)}`;
      const source=document.createElement('small');source.className='selected-source';source.textContent=chosen.saved?'ذخیره‌شده؛ قبل از اتصال دوباره آزمایش می‌شود.':`منبع: ${chosen.source||'Google'}`;selected.append(name,source);
    }else selected.textContent='هنوز کانفیگی انتخاب نشده است.';
    const st=snap?.configConnection||{state:'disconnected',detail:'آمادهٔ انتخاب کانفیگ'};
    const isActive=['connecting','connected','disconnecting'].includes(st.state)||!!st.cleanupUncertain;
    const torActive=isActive&&st.mode==='tor',argoActive=isActive&&st.mode==='argo',configActive=isActive&&!torActive&&!argoActive;
    const otherActive=torActive||argoActive||(snap&&!isActive&&connectionStates.includes(currentEngine(snap)?.state));
    $('#config-state').textContent=otherActive?'ابتدا اتصال فعلی را در صفحهٔ اصلی قطع کن؛ سپس کانفیگ را وصل کن.':['tor','argo'].includes(st.mode)?'آمادهٔ انتخاب کانفیگ':(st.detail||'')+(st.state==='connected'&&Number.isFinite(st.pingMs)&&st.pingMs>=0?` · ${Math.round(st.pingMs)} ms`:'');
    $('#config-connect').textContent=configActive?'قطع اتصال':'اتصال';
    $('#config-connect').disabled=actionBusy||!!otherActive||st.state==='disconnecting'||(!configActive&&!chosen);
    $('#config-mode').disabled=isActive;
    $('#home-tor-transport').disabled=isActive||actionBusy;$('#home-tor-bridges').disabled=isActive||actionBusy;
    $('#config-test-selected').disabled=!chosen||isActive||scanActive||scanStopPending;$('#config-test-all').disabled=(!all.length&&!savedWaiting)||isActive||scanActive||scanStopPending;
    $('#config-test-stop').classList.toggle('hidden',!scanActive&&!scanStopPending);$('#config-test-stop').disabled=scanStopPending||!!configData.scanStopping;
    $('#config-remove-failed').disabled=!(configData.failedCount>0);
    $('#config-restore').classList.toggle('hidden',!(configData.hiddenCount>0));$('#config-restore').disabled=scanActive||scanStopPending;
    const scan=configData.scan,fa=n=>Number(n||0).toLocaleString('fa-IR');
    if(waitingForNewScan)$('#config-progress').textContent='در حال آماده‌سازی آزمون کانفیگ‌ها…';
    else if((configData.scanRunning||configData.refreshing||!probeState.running)&&scan){
      $('#config-progress').textContent=`کانفیگ‌ها: ${fa(scan.tested)} تست‌شده از ${fa(scan.found)} پیدا یا ذخیره‌شده${scan.skipped?`؛ ${fa(scan.skipped)} حذف‌شده`:''}. موارد ذخیره‌شده پیش از اتصال دوباره آزمایش می‌شوند.`;
    }else if(probeState.running)$('#config-progress').textContent=`تست انتخابی: ${fa(probeState.done)} از ${fa(probeState.total)}`;
    else $('#config-progress').textContent='فقط پاسخ‌های موفق HTTPS نمایش داده می‌شوند؛ ستاره‌دارهای ذخیره‌شده پس از آزمون مجدد ظاهر می‌شوند.';
    modeHint();
  }
  // An older async response must not overwrite a newer pushed snapshot.
  function acceptConfigs(v){
    if(!v||!Array.isArray(v.items))return false;
    if(Number.isFinite(v.revision)&&Number.isFinite(configData.revision)&&v.revision<configData.revision)return false;
    configData=v;return true;
  }
  async function loadConfigs(refresh=false){
    const epoch=refresh?++scanEpoch:scanEpoch;
    if(refresh){scanBeforeRequest=configData.scan?.id??null;scanStartPending=true;renderConfigs();}
    try{const v=await invoke(refresh?'configsRefresh':'configsList');if(epoch===scanEpoch&&acceptConfigs(v))renderConfigs();}
    catch(e){if(epoch===scanEpoch&&refresh)toast(message(e),true);}
    finally{if(refresh&&epoch===scanEpoch){scanStartPending=false;renderConfigs();}}
  }
  window.lml?.onConfigs?.(v=>{if(acceptConfigs(v))renderConfigs();});
  function syncProbe(v){if(v){probeState=v;if(snap)snap.configProbe={...v};}renderConfigs();}
  window.lml?.onConfigProgress?.(syncProbe);
  $('#config-refresh').addEventListener('click',()=>void loadConfigs(true));
  for(const id of ['config-source-filter','config-country-filter','config-protocol-filter','config-sort'])$('#'+id).addEventListener('change',()=>{configPage=0;renderConfigs();});
  $('#config-mode').addEventListener('change',()=>{configMode=$('#config-mode').value;if(!['tor','argo'].includes(persistedMode))persistedMode=configMode;saveConfigChoice();if(snap)update(snap);else renderConfigs();});
  $('#home-tor-transport').addEventListener('change',()=>{saveTorChoice();if(snap)update(snap);else renderConfigs();});
  $('#home-tor-bridges').addEventListener('input',()=>saveTorChoice());
  $('#argo-method').addEventListener('change',()=>{savedArgoMethod=$('#argo-method').value;try{localStorage.setItem('lml-argo-method-v1',savedArgoMethod);}catch{}setArgoError();if(snap)update(snap);});
  for(const id of ['argo-bridge','argo-falcon'])$('#'+id).addEventListener('input',()=>setArgoError());
  $('#config-prev').addEventListener('click',()=>{if(configPage>0){configPage--;$('#config-list').scrollTop=0;renderConfigs();}});
  $('#config-next').addEventListener('click',()=>{configPage++;$('#config-list').scrollTop=0;renderConfigs();});
  // SenPai is IP-only: no config link is accepted, generated or saved.
  let senpaiState={running:false,status:'idle',results:[],revision:0},senpaiStarting=false,senpaiStopping=false,senpaiRowsSignature='',senpaiPage=0;
  const senpaiDefaults={finalmask:'{"tcp": [{"type": "fragment", "settings": {"packets": "tlshello", "lengths": ["0", "104", "1"], "delays": ["0"], "maxSplit": "0"}},{"type": "fragment", "settings": {"packets": "1-1", "lengths": ["114", "1"], "delays": ["1"], "maxSplit": "11"}}]}',fingerprint:'unsafe',alpn:'http/1.1',cipherSuites:'TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256:TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384:TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384:TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256:TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256:TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256:TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256:TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA:TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA:TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA256:TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256'};
  function resetSenpaiProfile(){ $('#senpai-mask').value=senpaiDefaults.finalmask;$('#senpai-fingerprint').value=senpaiDefaults.fingerprint;$('#senpai-alpn').value=senpaiDefaults.alpn;$('#senpai-ciphers').value=senpaiDefaults.cipherSuites; }
  resetSenpaiProfile();$('#senpai-defaults').addEventListener('click',resetSenpaiProfile);
  const eligibleSenpai=r=>r&&r.port===443&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(r.ip||'');
  function readSenpai(){
    const ports=$('#senpai-ports').value.split(',').map(s=>s.trim());if(ports.some(x=>!/^\d{1,5}$/.test(x)))throw Error('پورت‌ها را با کاما جدا کن.');
    return {count:Number($('#senpai-count').value),workers:Number($('#senpai-workers').value),timeoutMs:Number($('#senpai-timeout').value)*1000,ports:ports.map(Number),targets:$('#senpai-targets').value,topN:Number($('#senpai-top').value),minSpeed:Number($('#senpai-speed').value),speedSize:Number($('#senpai-size').value)*1024,gentle:$('#senpai-gentle').checked,requireWS:$('#senpai-ws').checked,neighborScan:$('#senpai-neighbors').checked,directOnly:$('#senpai-direct-only').checked,antiDpi:{enabled:$('#senpai-antidpi').checked,finalmask:$('#senpai-mask').value.trim(),fingerprint:$('#senpai-fingerprint').value.trim(),alpn:$('#senpai-alpn').value.trim(),cipherSuites:$('#senpai-ciphers').value.trim()}};
  }
  function renderSenpai(value){
    if(value&&typeof value==='object'){
      if(Number.isFinite(value.revision)&&value.revision<(senpaiState.revision||0))return;
      senpaiState={...senpaiState,...value,results:Array.isArray(value.results)?value.results:senpaiState.results};
    }
    const running=!!senpaiState.running,busy=running||senpaiStarting||senpaiStopping,rows=senpaiState.results||[];
    $('#senpai-start').disabled=busy;$('#senpai-speed-test').disabled=busy||!rows.length;$('#senpai-resume').disabled=busy||!senpaiState.canResume;$('#senpai-discard').disabled=busy||!senpaiState.canResume;
    $('#senpai-stop').classList.toggle('hidden',!(running||senpaiStarting));$('#senpai-stop').disabled=senpaiStopping;
    $('#senpai-status').textContent=senpaiState.message||'برای شروع، تنظیمات را انتخاب کن.';
    const tested=Number(senpaiState.tested)||0,total=Number(senpaiState.total)||0,healthy=Number(senpaiState.healthy)||0,done=Number(senpaiState.speedDone)||0,n=Number(senpaiState.speedTotal)||0;
    $('#senpai-progress').textContent=senpaiState.phase===2?`آزمون سرعت مستقیم: ${done.toLocaleString('fa-IR')} از ${n.toLocaleString('fa-IR')}`:total?`${tested.toLocaleString('fa-IR')} از حدود ${total.toLocaleString('fa-IR')} آزمون · ${healthy.toLocaleString('fa-IR')} پاسخ‌گو`:'هنوز اسکن شروع نشده است.';
    const denominator=senpaiState.phase===2?n:total,numerator=senpaiState.phase===2?done:tested;
    $('#senpai-progress-bar').value=denominator?Math.min(100,Math.max(0,numerator/denominator*100)):0;
    $('#senpai-count-label').textContent=`${rows.length.toLocaleString('fa-IR')} مورد`;
    $('#senpai-apply-best').disabled=!rows.some(eligibleSenpai);
    for(const id of ['senpai-copy-top','senpai-copy-all','senpai-save'])$('#'+id).disabled=!rows.length;
    const query=$('#senpai-search').value.trim().toLowerCase(),sort=$('#senpai-sort').value;
    const filtered=rows.filter(r=>!query||String(r.id).toLowerCase().includes(query)||String(r.colo||'').toLowerCase().includes(query));
    const num=(r,k)=>Number.isFinite(r[k])?r[k]:Infinity;
    if(sort==='loss'||sort==='jitter')filtered.sort((a,b)=>num(a,sort)-num(b,sort)||a.latency-b.latency);
    else if(sort==='colo')filtered.sort((a,b)=>String(a.colo||'').localeCompare(String(b.colo||''))||a.latency-b.latency);
    else if(sort==='speed')filtered.sort((a,b)=>(b.speedSuccess?b.throughput:0)-(a.speedSuccess?a.throughput:0)||a.latency-b.latency);
    else filtered.sort((a,b)=>a.latency-b.latency);
    const pages=Math.max(1,Math.ceil(filtered.length/100));senpaiPage=Math.min(senpaiPage,pages-1);
    $('#senpai-page').textContent=`صفحهٔ ${(senpaiPage+1).toLocaleString('fa-IR')} از ${pages.toLocaleString('fa-IR')}`;$('#senpai-prev').disabled=senpaiPage===0;$('#senpai-next').disabled=senpaiPage>=pages-1;
    const visible=filtered.slice(senpaiPage*100,(senpaiPage+1)*100),signature=JSON.stringify([senpaiPage,query,sort,visible]);
    if(signature===senpaiRowsSignature)return;senpaiRowsSignature=signature;
    const list=$('#senpai-results-list');list.replaceChildren();
    if(!visible.length){const p=document.createElement('p');p.textContent=rows.length?'نتیجه‌ای با این فیلتر پیدا نشد.':'هنوز نتیجه‌ای وجود ندارد.';list.append(p);return;}
    const frag=document.createDocumentFragment();
    for(const r of visible){
      const item=document.createElement('div');item.className='senpai-row';const info=document.createElement('div');info.className='senpai-row-info';
      const address=document.createElement('b');address.dir='ltr';address.textContent=r.id||`${r.ip}:${r.port}`;
      const detail=document.createElement('small');const loss=Number.isFinite(r.loss)?` · افت ${Math.round(r.loss)}٪`:'';const jitter=Number.isFinite(r.jitter)?` · نوسان ${Math.round(r.jitter)} ms`:'';
      const speed=r.speedTested?(r.speedSuccess?` · سرعت مستقیم ${(r.throughput*8/1e6).toFixed(2)} Mbps`:' · سرعت مستقیم ناموفق') :'';
      detail.textContent=`${Math.round(r.latency||0)} ms${loss}${jitter}${r.colo?' · '+r.colo:''}${speed}`;info.append(address,detail);item.append(info);
      const copy=document.createElement('button');copy.type='button';copy.className='button subtle';copy.dataset.senpaiCopy=r.id;copy.textContent='کپی';item.append(copy);
      if(eligibleSenpai(r)){const apply=document.createElement('button');apply.type='button';apply.className='button subtle';apply.dataset.senpaiApply=r.id;apply.textContent='افزودن';item.append(apply);}frag.append(item);
    }
    list.append(frag);
  }
  window.lml?.onSenpai?.(renderSenpai);
  async function startSenpai(speed){
    if(senpaiStarting)return;let input;try{input=readSenpai();}catch(e){toast(message(e),true);return;}
    senpaiStarting=true;renderSenpai();try{if(!speed)senpaiPage=0;renderSenpai(await invoke(speed?'senpaiSpeed':'senpaiStart',input));}catch(e){toast(message(e),true);}finally{senpaiStarting=false;renderSenpai();}
  }
  $('#senpai-start').addEventListener('click',()=>void startSenpai(false));$('#senpai-speed-test').addEventListener('click',()=>void startSenpai(true));
  $('#senpai-resume').addEventListener('click',async()=>{if(senpaiStarting)return;senpaiStarting=true;renderSenpai();try{senpaiPage=0;renderSenpai(await invoke('senpaiResume'));}catch(e){toast(message(e),true);}finally{senpaiStarting=false;renderSenpai();}});
  $('#senpai-discard').addEventListener('click',async()=>{try{renderSenpai(await invoke('senpaiDiscardResume'));toast('وضعیت ادامهٔ اسکن حذف شد.');}catch(e){toast(message(e),true);}});
  $('#senpai-stop').addEventListener('click',async()=>{if(senpaiStopping)return;senpaiStopping=true;renderSenpai();try{renderSenpai(await invoke('senpaiStop'));}catch(e){toast(message(e),true);}finally{senpaiStopping=false;renderSenpai();}});
  $('#senpai-file').addEventListener('change',async()=>{const file=$('#senpai-file').files?.[0];if(!file)return;if(file.size>400000){toast('فایل فهرست IP بیش از حد بزرگ است.',true);return;}try{$('#senpai-targets').value=await file.text();toast('فهرست IP از فایل خوانده شد.');}catch{toast('خواندن فایل ممکن نشد.',true);}});
  $('#senpai-search').addEventListener('input',()=>{senpaiPage=0;renderSenpai();});$('#senpai-sort').addEventListener('change',()=>{senpaiPage=0;renderSenpai();});
  $('#senpai-prev').addEventListener('click',()=>{if(senpaiPage>0){senpaiPage--;renderSenpai();}});$('#senpai-next').addEventListener('click',()=>{senpaiPage++;renderSenpai();});
  async function exportSenpai(method,mode,id=''){try{const r=await invoke(method,{mode,id});if(method==='senpaiCopy')toast(`${Number(r.count||0).toLocaleString('fa-IR')} آدرس کپی شد.`);else if(r.saved)toast('فایل IP ذخیره شد.');}catch(e){toast(message(e),true);}}
  $('#senpai-copy-top').addEventListener('click',()=>void exportSenpai('senpaiCopy','top20'));$('#senpai-copy-all').addEventListener('click',()=>void exportSenpai('senpaiCopy','all'));$('#senpai-save').addEventListener('click',()=>void exportSenpai('senpaiSave','all'));
  async function applySenpai(ids){
    if(!ids.length)return;
    try{const result=await invoke('senpaiApply',{ids});if(result?.settings){update(result);toast(`${Number(result.applied||0).toLocaleString('fa-IR')} IP به پروفایل LML افزوده شد؛ مسیر بازی از همین پروفایل استفاده می‌کند.`);}}catch(e){toast(message(e),true);}
  }
  $('#senpai-results-list').addEventListener('click',event=>{const copy=event.target.closest('[data-senpai-copy]');if(copy){void exportSenpai('senpaiCopy','one',copy.dataset.senpaiCopy);return;}const button=event.target.closest('[data-senpai-apply]');if(button)void applySenpai([button.dataset.senpaiApply]);});
  $('#senpai-apply-best').addEventListener('click',()=>void applySenpai((senpaiState.results||[]).filter(eligibleSenpai).slice(0,10).map(r=>r.id)));
  renderSenpai();
  $('#config-list').addEventListener('click',async event=>{
    const star=event.target.closest('[data-star-config]');
    if(star){try{const result=await invoke('configsFavorite',{id:star.dataset.starConfig,enabled:star.dataset.starred!=='true'});if(acceptConfigs(result))renderConfigs();}catch(e){toast(message(e),true);}return;}
    const del=event.target.closest('[data-remove-config]');
    if(del){try{const result=await invoke('configsRemove',{id:del.dataset.removeConfig});if(acceptConfigs(result)){if(selectedConfig===del.dataset.removeConfig)selectedConfig='';saveConfigChoice();if(snap)update(snap);else renderConfigs();}}catch(e){toast(message(e),true);}return;}
    const item=event.target.closest('[data-config-id]');if(item){selectedConfig=item.dataset.configId;persistedMode=configMode;connectionTarget='config';saveConfigChoice();if(snap)update(snap);else renderConfigs();}
  });
  $('#config-clear-all').addEventListener('click',async()=>{
    try{const result=await invoke('configsClearAll');if(result.cancelled)return;if(acceptConfigs(result)){selectedConfig='';connectionTarget=['tor','argo'].includes(persistedMode)?'config':'engine';saveConfigChoice();if(snap)update(snap);else renderConfigs();toast('همهٔ کانفیگ‌های فهرست حذف شدند.');}}catch(e){toast(message(e),true);}
  });
  $('#config-remove-failed').addEventListener('click',async()=>{
    try{const result=await invoke('configsRemoveFailed');if(acceptConfigs(result)){if(![...(result.items||[]),...(result.savedItems||[])].some(x=>x.id===selectedConfig))selectedConfig='';saveConfigChoice();if(snap)update(snap);else renderConfigs();toast(`${Number(result.removed||0).toLocaleString('fa-IR')} کانفیگ ناموفق حذف شد.`);}}catch(e){toast(message(e),true);}
  });
  $('#config-restore').addEventListener('click',async()=>{
    try{const result=await invoke('configsRestore');if(acceptConfigs(result)){renderConfigs();}toast('موارد حذف‌شده در جست‌وجوی بعدی بازمی‌گردند.');}catch(e){toast(message(e),true);}
  });
  $('#open-notices').addEventListener('click',async()=>{try{await invoke('openNotices');}catch(e){toast(message(e),true);}});
  $('#routing-save').addEventListener('click',async()=>{const r=await act('saveSettings',{routingPreset:$('#routing-preset').value,routingCustom:$('#routing-custom').value},'مسیریابی برای اتصال بعدی ذخیره شد.');if(r?.settings)hydrate(r);});
  async function testConfigs(all){try{syncProbe(await invoke('configsTest',{all,id:selectedConfig}));}catch(e){toast(message(e),true);}}
  $('#config-test-selected').addEventListener('click',()=>void testConfigs(false));$('#config-test-all').addEventListener('click',()=>void testConfigs(true));
  $('#config-test-stop').addEventListener('click',async()=>{
    ++scanEpoch;scanStartPending=false;scanStopPending=true;renderConfigs();
    try{const result=await invoke('configsTestStop');acceptConfigs(result?.configs);syncProbe(result);}
    catch(e){toast(message(e),true);}
    finally{scanStopPending=false;renderConfigs();}
  });
  $('#config-connect').addEventListener('click',async()=>{
    const active=['connected','connecting','disconnecting'].includes(snap?.configConnection?.state)||snap?.configConnection?.cleanupUncertain;
    if(active&&['tor','argo'].includes(snap?.configConnection?.mode))return;
    if(!active){persistedMode=configMode;connectionTarget='config';saveConfigChoice();if(snap)update(snap);}
    await act(active?'configsDisconnect':'configsConnect',active?{}:configConnectData(configMode));
  });
  function platformSetup(){
    $('#preview-banner').classList.toggle('hidden',platform!=='preview');
    $('#android-banner').classList.toggle('hidden',platform!=='android');
    $$('.android-only').forEach(e=>e.classList.toggle('hidden',platform!=='android'));
    $$('.win-only').forEach(e=>e.classList.toggle('hidden',platform==='android'));
    if(platform==='android'){
      $('#platform-note').textContent='اندروید';
      $('#safety-note-text').textContent='برای اتصال هر موتور اجازهٔ VPN اندروید را تأیید کن.';
    } else if(platform==='preview') $('#platform-note').textContent='پیش‌نمایش طراحی';
  }
  platformSetup();
  (async()=>{try{
    const epoch=++snapshotEpoch,initial=await invoke('snapshot');
    if(epoch===snapshotEpoch&&!actionBusy){
      update(initial);if(snap?.settings.engine==='lantern'&&!showConfig(snap))void loadLanternServers();
      // The main process consumes the startup request without starting Argo;
      // bridge/domain inputs are not stored and require an explicit start.
      if(platform==='windows'&&snap?.autoConnectAtLaunch)await act('connectOnStartup',{target:connectionTarget,id:selectedConfig,mode:persistedMode,tor:currentTorChoice()});
    }
    if(platform==='windows')void loadConfigs(false);
  }catch(e){toast(message(e),true);}})();
  setInterval(async()=>{
    if(actionBusy||pollPending)return;pollPending=true;const epoch=snapshotEpoch;
    try{const value=await invoke('snapshot');if(actionBusy||epoch!==snapshotEpoch)return;update(value);
      if(platform==='windows' && snap?.settings.engine==='lantern' && !showConfig(snap) && !serverLoading && !allServers.length && Date.now()>=nextServerRetry)void loadLanternServers();
    }catch{}finally{pollPending=false;}
  },2500);
})();
