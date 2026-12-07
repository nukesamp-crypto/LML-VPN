'use strict';
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const fs = require('node:fs/promises');
const run = promisify(execFile);
const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const PROXY_KEYS = ['ProxyEnable','ProxyServer'];
const BACKUP_ERROR = 'خواندن نسخهٔ پشتیبان پراکسی ممکن نشد؛ تنظیمات پراکسی سیستم را بررسی کن.';
function parseDword(v) { const n=String(v||'').trim(); return /^0x/i.test(n) ? parseInt(n.slice(2),16) : parseInt(n,10); }
function validEntry(name,entry) {
  if (!PROXY_KEYS.includes(name) || !entry || typeof entry.exists !== 'boolean') return false;
  if (!entry.exists) return true;
  if (typeof entry.value !== 'string') return false;
  if (name === 'ProxyEnable') return entry.type === 'REG_DWORD' && /^(?:0x[0-9a-f]{1,8}|\d{1,10})$/i.test(entry.value) && parseDword(entry.value) <= 0xffffffff;
  // ProxyServer is normally REG_SZ, but REG_EXPAND_SZ is also preserved.
  // Reject values that reg.exe cannot safely round-trip instead of converting
  // an unfamiliar type or a potentially mis-decoded non-ASCII value.
  return (entry.type === 'REG_SZ' || entry.type === 'REG_EXPAND_SZ') && /^[\x20-\x7e]*$/.test(entry.value) && entry.value.length <= 16000;
}
function sameEntry(a,b) {
  if (!a || !b || a.exists !== b.exists) return false;
  if (!a.exists) return true;
  if (a.type !== b.type) return false;
  return a.type === 'REG_DWORD' ? parseDword(a.value) === parseDword(b.value) : a.value === b.value;
}
function parseQuery(stdout,name,missingAllowed) {
  const line = stdout.split(/\r?\n/).find(x => new RegExp(`^\\s*${name}\\s+REG_`, 'i').test(x));
  if (!line) {
    if (missingAllowed) return {exists:false};
    throw new Error('Unexpected registry output');
  }
  // reg.exe separates name, type and data by four spaces (or a tab). Remove
  // only that delimiter, retaining any spaces which are part of the data.
  const match = line.match(new RegExp(`^\\s*${name}[ \\t]+(REG_\\w+)(?: {4}|\\t)(.*)$`, 'i'));
  if (!match) throw new Error('Unexpected registry value');
  return {exists:true,type:match[1].toUpperCase(),value:match[2]};
}
async function query(name) {
  if (!PROXY_KEYS.includes(name)) throw new Error('Invalid proxy setting');
  try {
    try {
      const {stdout} = await run('reg.exe',['query',KEY,'/v',name],{windowsHide:true,timeout:8000});
      return parseQuery(stdout,name,false);
    } catch (err) {
      if (!(err && (err.code===1 || err.code==='1'))) throw err;
      // reg.exe also returns 1 for errors other than a missing value. Verify
      // that the key is readable before concluding that the value is absent.
      const {stdout} = await run('reg.exe',['query',KEY],{windowsHide:true,timeout:8000});
      return parseQuery(stdout,name,true);
    }
  } catch { throw new Error('خواندن تنظیمات پراکسی سیستم ممکن نشد.'); }
}
async function write(name, entry) {
  if (!validEntry(name,entry)) throw new Error('Unsupported proxy registry value');
  if (!entry.exists) {
    try { await run('reg.exe',['delete',KEY,'/v',name,'/f'],{windowsHide:true,timeout:8000}); }
    catch (e) {
      // A failed delete is only harmless when the readable value is absent.
      if (!(e && (e.code===1 || e.code==='1')) || (await query(name)).exists) throw e;
    }
    return;
  }
  await run('reg.exe',['add',KEY,'/v',name,'/t',entry.type,'/d',entry.value,'/f'],{windowsHide:true,timeout:8000});
}
async function notify() {
  // Notify WinINet clients without running any user input in PowerShell.
  const command = `$s='[DllImport("wininet.dll")] public static extern bool InternetSetOption(IntPtr h, int o, IntPtr b, int l);'; Add-Type -MemberDefinition $s -Name Native -Namespace LmlWinInet; [LmlWinInet.Native]::InternetSetOption([IntPtr]::Zero,39,[IntPtr]::Zero,0) | Out-Null; [LmlWinInet.Native]::InternetSetOption([IntPtr]::Zero,37,[IntPtr]::Zero,0) | Out-Null`;
  try { await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:12000}); } catch { /* Registry still changed; some apps may require refresh. */ }
}
class ProxyManager {
  constructor(snapshotPath){ this.snapshotPath=snapshotPath; }
  async readSnapshot() {
    let raw;
    try { raw=await fs.readFile(this.snapshotPath,'utf8'); }
    catch (err) { if (err && err.code === 'ENOENT') return null; throw new Error(BACKUP_ERROR); }
    let snap;
    try { snap=JSON.parse(raw); } catch { throw new Error(BACKUP_ERROR); }
    if (!snap || !/^127\.0\.0\.1:\d{1,5}$/.test(snap.ours||'') || Number(snap.ours.split(':')[1])<1 || Number(snap.ours.split(':')[1])>65535 || !snap.previous || !PROXY_KEYS.every(name=>validEntry(name,snap.previous[name])) || ![undefined,'active','activating','restore-both','restore-server'].includes(snap.phase)) throw new Error(BACKUP_ERROR);
    return snap;
  }
  async saveSnapshot(snap) {
    const tmp=this.snapshotPath+'.tmp';
    try { await fs.writeFile(tmp,JSON.stringify(snap),{mode:0o600}); await fs.rename(tmp,this.snapshotPath); }
    catch (err) { await fs.unlink(tmp).catch(()=>{}); throw err; }
  }
  async activate(port) {
    if (process.platform !== 'win32') throw new Error('تنظیم پراکسی خودکار در این محیط پشتیبانی نمی‌شود.');
    if (!Number.isInteger(port)||port<1||port>65535) throw new Error('پورت پراکسی معتبر نیست.');
    // Do not temporarily restore direct access when reconnecting the same port.
    const old=await this.readSnapshot();
    if (old) {
      const current=await query('ProxyServer'), enabled=await query('ProxyEnable');
      if((old.phase===undefined||old.phase==='active') && old.ours===`127.0.0.1:${port}` && current.type==='REG_SZ' && current.value===old.ours && enabled.type==='REG_DWORD' && parseDword(enabled.value)===1) return;
      await this.restore();
    }
    const previous={};
    for (const name of PROXY_KEYS) {
      previous[name]=await query(name);
      if (!validEntry(name,previous[name])) throw new Error('نوع یا مقدار پراکسی فعلی قابل پشتیبان‌گیری ایمن نیست؛ تنظیمات پراکسی را بررسی کن.');
    }
    const snap={ours:`127.0.0.1:${port}`,previous,phase:'activating'};
    // The recoverable backup is on disk before either registry value changes.
    await this.saveSnapshot(snap);
    try {
      await write('ProxyServer',{exists:true,type:'REG_SZ',value:snap.ours});
      await write('ProxyEnable',{exists:true,type:'REG_DWORD',value:'1'});
      snap.phase='active'; await this.saveSnapshot(snap);
      await notify();
    } catch(e) {
      // Attempt each value separately so a denied ProxyEnable cannot leave
      // our now-stopped server behind; keep the backup if either write fails.
      let restored=true;
      for (const name of PROXY_KEYS) { try { await write(name,previous[name]); } catch { restored=false; } }
      await notify();
      if (restored) await fs.unlink(this.snapshotPath).catch(()=>{});
      throw new Error(restored?'اعمال پراکسی سیستم انجام نشد؛ اتصال متوقف می‌شود.':'اعمال یا بازگرداندن پراکسی کامل نشد؛ تنظیمات پراکسی سیستم را بررسی کن.');
    }
  }
  async restore() {
    if (process.platform !== 'win32') return;
    const snap=await this.readSnapshot(); if (!snap) return;
    const current=await query('ProxyServer'), enabled=await query('ProxyEnable');
    const ours=current.exists && current.type==='REG_SZ' && current.value===snap.ours;
    if (ours) {
      // A manual disable should remain disabled. During an interrupted
      // activation or rollback, however, finish restoring both prior values.
      const both=snap.phase==='activating'||snap.phase==='restore-both'||(snap.phase!=='restore-server' && enabled.type==='REG_DWORD' && parseDword(enabled.value)===1);
      const phase=both?'restore-both':'restore-server';
      if (snap.phase!==phase) { snap.phase=phase; await this.saveSnapshot(snap); }
      let error=null;
      for (const name of (both?PROXY_KEYS:['ProxyServer'])) {
        try { await write(name,snap.previous[name]); } catch (e) { error=error||e; }
      }
      await notify();
      if (error) throw new Error('بازگرداندن پراکسی قبلی کامل نشد؛ تنظیمات سیستم را بررسی کن.');
    } else if ((snap.phase==='activating'||snap.phase==='restore-both') && sameEntry(current,snap.previous.ProxyServer)) {
      // If a previous rollback restored the server but failed to restore an
      // enable=1 written by us, retry the remaining value. Do not overwrite a
      // different server or a user-disabled proxy.
      if (enabled.exists && enabled.type==='REG_DWORD' && parseDword(enabled.value)===1 && !sameEntry(enabled,snap.previous.ProxyEnable)) {
        await write('ProxyEnable',snap.previous.ProxyEnable); await notify();
      }
    }
    // A failed write above retains the backup for a retry. A different proxy
    // server belongs to the user/another program and is never overwritten.
    await fs.unlink(this.snapshotPath).catch(()=>{});
  }
}
module.exports={ProxyManager,parseDword};
