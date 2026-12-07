'use strict';
const net=require('node:net');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');

const ERRORS=Object.freeze({
  'unsafe-install':'برای تونل آزمایشی، LML باید در مسیر اصلی Program Files نصب شود و مجوزهای پوشه قابل تغییر توسط کاربران عادی نباشد.',
  'busy':'یک تونل آزمایشی از قبل فعال است؛ ابتدا آن را قطع کن.',
  'cleanup-uncertain':'قطع امن تونل تأیید نشد؛ وضعیت شبکه را بررسی کن و در صورت مشکل ویندوز را راه‌اندازی مجدد کن.',
  'tun-start':'راه‌اندازی رابط تونل ویندوز انجام نشد؛ ممکن است با VPN دیگر یا درایور شبکه تداخل داشته باشد.',
  'tun-exit':'تونل ویندوز غیرمنتظره متوقف شد؛ وضعیت شبکه را بررسی کن.',
  'tun-timeout':'راه‌اندازی تونل ویندوز بیش از حد طول کشید.',
  'job':'ایجاد نگهبان پردازهٔ تونل ممکن نشد.',
  'console':'ایجاد محیط امن برای توقف تونل ممکن نشد؛ تونل راه‌اندازی نشد.',
  'config-pipe':'ارسال امن تنظیمات تونل ممکن نشد.',
  'config-timeout':'راه‌اندازی تنظیمات تونل به پایان نرسید.'
});
const generic='راه‌اندازی تونل ویندوز ممکن نشد؛ دسترسی و نصب LML را بررسی کن.';
const canceled='درخواست تونل لغو شد.';
function elevationCommand(exe,port,peer,token){
  if(!path.win32.isAbsolute(exe)||/[\x00\r\n]/.test(exe)||!Number.isInteger(port)||port<1024||port>65535||net.isIP(peer)!==4||!/^[0-9a-f]{64}$/.test(token))throw new Error('پارامتر تونل نامعتبر است.');
  const quoted=exe.replace(/'/g,"''");
  const script=`$ErrorActionPreference='Stop';try { Start-Process -FilePath '${quoted}' -ArgumentList @('tun','${port}','${peer}','${token}') -Verb RunAs -WindowStyle Hidden -ErrorAction Stop | Out-Null; exit 0 } catch { exit 12 }`;
  return Buffer.from(script,'utf16le').toString('base64');
}
function launchElevated({exe,port,peer,token}){
  const command=elevationCommand(exe,port,peer,token);
  const systemRoot=process.env.SystemRoot||'C:\\Windows';
  const ps=path.win32.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return spawn(ps,['-NoProfile','-NonInteractive','-EncodedCommand',command],{windowsHide:true,stdio:'ignore'});
}
class TunControl {
  constructor({exe,port,peer,onFailure=()=>{},launch=launchElevated,token=crypto.randomBytes(32).toString('hex'),timeout=100000,stopTimeout=11000}){
    this.exe=exe;this.port=port;this.peer=peer;this.token=token;this.onFailure=onFailure;this.launch=launch;this.timeout=timeout;this.stopTimeout=stopTimeout;
    this.name='\\\\.\\pipe\\lml-aether-'+token;
    this.server=null;this.socket=null;this.process=null;this.startPending=null;this.stopPending=null;this.stopping=false;this.started=false;this.authenticated=false;this.closed=false;this.errorBeforeReady=false;this.stopStatus=null;this.stopWaiters=[];
  }
  _finishStart(error){
    if(this.startPending){const x=this.startPending;this.startPending=null;clearTimeout(x.timer);x.signal?.removeEventListener('abort',x.abort);error?x.reject(error):x.resolve(true);return;}
    if(error&&!this.stopping&&this.started)this.onFailure(error.message||generic);
  }
  _notifyStop(){for(const resolve of this.stopWaiters.splice(0))resolve();}
  async start(signal){
    if(this.server||this.stopping)throw new Error(canceled);
    if(signal?.aborted)throw new Error(canceled);
    elevationCommand(this.exe,this.port,this.peer,this.token);
    return await new Promise((resolve,reject)=>{
      const abort=()=>this._finishStart(new Error(canceled));
      const timer=setTimeout(()=>this._finishStart(new Error('تأیید یا راه‌اندازی تونل زمان زیادی گرفت.')),this.timeout);
      this.startPending={resolve,reject,signal,abort,timer};
      signal?.addEventListener('abort',abort,{once:true});
      const server=this.server=net.createServer(socket=>{
        if(this.socket||this.stopping){socket.destroy();return;}
        this.socket=socket;let buffer='';socket.setEncoding('utf8');
        socket.on('data',data=>{
          buffer+=data;if(buffer.length>4096){this._finishStart(new Error(generic));socket.destroy();return;}
          for(;;){const at=buffer.indexOf('\n');if(at<0)break;const line=buffer.slice(0,at).trim();buffer=buffer.slice(at+1);
            if(!this.authenticated){
              if(line!=='HELLO '+this.token){this._finishStart(new Error(generic));socket.destroy();return;}
              this.authenticated=true;try{server.close();}catch{};
              const routes=Buffer.from(JSON.stringify({selected:[],direct:[]}),'utf8').toString('base64');
              if(routes.length>295000){this._finishStart(new Error(generic));socket.destroy();return;}
              socket.write('ROUTES '+routes+'\n');continue;
            }
            if(line==='READY') {if(!this.stopping){this.started=true;this._finishStart(null);}continue;}
            if(line==='STOPPED clean'||line==='STOPPED forced'){this.stopStatus=line.endsWith('clean')?'clean':'forced';this._notifyStop();continue;}
            if(line.startsWith('ERROR ')){
              const code=line.slice(6);this.errorBeforeReady=!this.started;
              if(code==='cleanup-uncertain')this.stopStatus='forced';
              this._finishStart(new Error(ERRORS[code]||generic));continue;
            }
            this._finishStart(new Error(generic));socket.destroy();return;
          }
        });
        socket.on('error',()=>{});
        socket.on('close',()=>{this.closed=true;this._notifyStop();if(!this.stopping){if(this.startPending)this._finishStart(new Error(generic));else if(this.started)this.onFailure(ERRORS['tun-exit']);}});
      });
      server.on('error',()=>this._finishStart(new Error(generic)));
      server.listen(this.name,()=>{
        if(this.stopping||signal?.aborted){this._finishStart(new Error(canceled));return;}
        try{
          const child=this.process=this.launch({exe:this.exe,port:this.port,peer:this.peer,token:this.token});
          child.once('error',()=>this._finishStart(new Error('درخواست دسترسی مدیر ویندوز ممکن نشد.')));
          child.once('exit',code=>{if(code!==0&&!this.authenticated&&!this.stopping)this._finishStart(new Error('دسترسی مدیر ویندوز تأیید نشد یا تونل اجرا نشد.'));});
        }catch{this._finishStart(new Error('درخواست دسترسی مدیر ویندوز ممکن نشد.'));}
      });
    });
  }
  stop(){
    if(this.stopPending)return this.stopPending;
    const job=this._stop();this.stopPending=job;return job;
  }
  async _stop(){
    this.stopping=true;this._finishStart(new Error(canceled));
    if(!this.socket){try{this.server?.close();}catch{}try{this.process?.kill();}catch{}return true;}
    if(!this.closed&&!this.stopStatus){
      try{this.socket.write('STOP\n');}catch{}
      await new Promise(resolve=>{
        let done=false;const finish=()=>{if(done)return;done=true;clearTimeout(timer);resolve();};
        const timer=setTimeout(finish,this.stopTimeout);this.stopWaiters.push(finish);
        if(this.closed||this.stopStatus)finish();
      });
    }
    try{this.socket.destroy();}catch{}try{this.server?.close();}catch{}
    if(this.stopStatus==='forced')return false;
    return this.stopStatus==='clean'||(!this.started&&this.errorBeforeReady);
  }
}
module.exports={TunControl,elevationCommand,launchElevated,ERRORS};
