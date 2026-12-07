'use strict';
// The old experimental DNS Lab owns these journals. Never copy, delete or
// apply them from this independent build; block new connections until the old
// app or the user has safely resolved them.
const fs=require('node:fs/promises');
const path=require('node:path');
const MESSAGE='از نسخهٔ آزمایشی DNS قبلی، فایل بازیابی باقی مانده است. ابتدا همان نسخه را باز کن و تنظیمات قبلی DNS و پراکسی را بازگردان؛ فایل‌های پشتیبان را حذف نکن.';
async function hasLegacyRecovery(appData,stat=fs.lstat){
  const base=path.join(appData,'LML VPN DNS Lab');
  for(const name of ['dns-ipv4-backup.json','proxy-backup.json']){
    try{await stat(path.join(base,name));return true;}
    catch(e){if(e?.code!=='ENOENT')return true;}
  }
  return false;
}
async function requireLegacyRecovery(appData){if(await hasLegacyRecovery(appData))throw new Error(MESSAGE);}
module.exports={hasLegacyRecovery,requireLegacyRecovery,MESSAGE};
