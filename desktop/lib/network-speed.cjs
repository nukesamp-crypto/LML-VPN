'use strict';
// Windows netstat reports system-wide interface counters, not VPN-only traffic.
// The tray therefore labels these as total network speed.
const {execFile}=require('node:child_process'),path=require('node:path');
function netstatPath(platform=process.platform,env=process.env){
  if(platform!=='win32')return 'netstat.exe';
  // Do not search the current working directory or PATH for an executable.
  const root=String(env.SystemRoot||env.SYSTEMROOT||'C:\\Windows');
  const safe=/^[A-Za-z]:\\/.test(root)&&!/[\x00-\x1f]/.test(root)&&!root.split(/[\\/]+/).includes('..')?root:'C:\\Windows';
  return path.win32.join(safe,'System32','netstat.exe');
}
function parseCounters(text){
  for(const line of String(text||'').split(/\r?\n/)){
    const m=/^\s*[^\d\r\n]+?\s+([0-9][0-9,]*)\s+([0-9][0-9,]*)\s*$/.exec(line);
    if(!m)continue;const rx=Number(m[1].replace(/,/g,'')),tx=Number(m[2].replace(/,/g,''));
    if(Number.isSafeInteger(rx)&&Number.isSafeInteger(tx))return {rx,tx};
  }return null;
}
function readCounters(){
  return new Promise(resolve=>execFile(netstatPath(),['-e'],{windowsHide:true,timeout:5000,maxBuffer:100000},(err,stdout)=>resolve(err?null:parseCounters(stdout))));
}
function formatRate(n){
  if(!Number.isFinite(n)||n<0)return '—';
  const units=['B/s','KB/s','MB/s','GB/s'];let i=0;while(n>=1024&&i<units.length-1){n/=1024;i++;}return (i? n.toFixed(n<10?1:0):Math.round(n))+ ' '+units[i];
}
class NetworkSpeed {
  constructor({read=readCounters,onSample=()=>{},interval=3000,now=Date.now}={}){this.read=read;this.onSample=onSample;this.interval=interval;this.now=now;this.previous=null;this.timer=null;this.busy=false;this.closed=true;}
  start(){if(!this.closed)return;this.closed=false;void this.sample();this.timer=setInterval(()=>void this.sample(),this.interval);this.timer.unref?.();}
  async sample(){
    if(this.closed||this.busy)return;this.busy=true;
    try{
      const c=await this.read(),now=this.now();if(this.closed)return;
      if(!c||!Number.isSafeInteger(c.rx)||!Number.isSafeInteger(c.tx)||c.rx<0||c.tx<0){this.previous=null;this.onSample(null);return;}
      const old=this.previous;this.previous={...c,time:now};
      if(!old||now<=old.time||c.rx<old.rx||c.tx<old.tx){this.onSample(null);return;}
      const seconds=(now-old.time)/1000;this.onSample({download:(c.rx-old.rx)/seconds,upload:(c.tx-old.tx)/seconds});
    }catch{if(!this.closed){this.previous=null;this.onSample(null);}}finally{this.busy=false;}
  }
  stop(){this.closed=true;clearInterval(this.timer);this.timer=null;this.previous=null;}
}
module.exports={parseCounters,readCounters,formatRate,NetworkSpeed,netstatPath};
