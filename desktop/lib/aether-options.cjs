'use strict';
// Every value is an allowlisted option for the pinned Aether v2 core. The
// supervisor validates the same vocabulary again before starting the core.
const net=require('node:net');
const DEFAULT_AETHER=Object.freeze({
  aetherProtocol:'masque',aetherTransport:'auto',aetherMode:'system',aetherScan:'turbo',
  aetherNoise:'gfw',aetherPerformance:'auto',aetherIp:'dual',
  aetherQuickReconnect:true,aetherFragment:false,aetherQuicV2:true,aetherEch:false,aetherShiro:false,
  aetherMtu:0,aetherPeer:'',aetherSocksPort:0,aetherHttpPort:0
});
const OPTIONS=Object.freeze({
  aetherProtocol:['auto','masque','wireguard','gool','mim'],aetherTransport:['auto','h3','h2'],
  aetherMode:['system','proxy','tun'],aetherScan:['turbo','balanced','thorough','stealth','ironclad'],
  aetherNoise:['auto','off','light','firewall','balanced','gfw','aggressive'],
  aetherPerformance:['auto','low','medium','high'],aetherIp:['v4','v6','dual']
});
const MASQUE_PORTS=new Set([443,500,1701,4500,4443,8443,8095]);
const WG_PORTS=new Set([2408,500,1701,4500,854,859,864,878,880,890,891,894,903,908,928,934,939,942,943,945,946,955,968,987,988,1002,1010,1014,1018,1070,1074,1180,1387,1843,2371,2506,3138,3476,3581,3854,4177,4198,4233,5279,5956,7103,7152,7156,7281,7559,8319,8742,8854,8886]);
const masque6=new net.BlockList(),wg6=new net.BlockList();
for(const [ip,bits] of [['2606:4700:d0::',48],['2606:4700:102::',48],['2606:4700:d1::',48]])masque6.addSubnet(ip,bits,'ipv6');
for(const [ip,bits] of [['2606:4700:d0::',64],['2606:4700:d1::',64],['2606:4700:100::',48]])wg6.addSubnet(ip,bits,'ipv6');
function parseAllowedPeer(value,protocol='masque'){
  const str=String(value||'');
  const m=/^(?:(\d+\.\d+\.\d+\.\d+)|\[([0-9a-fA-F:.]+)\]):(\d+)$/.exec(str);
  if(!m||String(Number(m[3]))!==m[3])return null;
  let ip=m[1]||m[2];const version=net.isIP(ip),port=Number(m[3]),wg=protocol==='wireguard'||protocol==='gool';
  if(!version||!(wg?WG_PORTS:MASQUE_PORTS).has(port))return null;
  let range=false;
  if(version===4){
    if(!m[1])return null;const [a,b,c]=ip.split('.').map(Number);
    range=wg?((a===162&&b===159&&[192,193,195].includes(c))||(a===188&&b===114&&[96,97,98,99].includes(c))):
      ((a===162&&b===159&&[36,46,192,193,195,196,197,198,204].includes(c))||(a===172&&b===65&&c===251)||(a===188&&b===114&&[96,97,98,99].includes(c)));
  }else{
    if(!m[2]||ip.includes('.'))return null;
    range=(wg?wg6:masque6).check(ip,'ipv6');
    try{ip=new URL('http://['+ip+']/').hostname.slice(1,-1);}catch{return null;}
  }
  return range?{ip,port,value:(version===6?'['+ip+']':ip)+':'+port,version}:null;
}
function validPort(n){return Number.isInteger(n)&&(n===0||(n>=1024&&n<=65535));}
function validMtu(n){return Number.isInteger(n)&&(n===0||(n>=576&&n<=1500));}
function assertAether(raw){
  for(const [key,values] of Object.entries(OPTIONS))if(!values.includes(raw[key]))throw new Error('یکی از گزینه‌های اتصال نامعتبر است.');
  for(const key of ['aetherQuickReconnect','aetherFragment','aetherQuicV2','aetherEch','aetherShiro'])if(typeof raw[key]!=='boolean')throw new Error('تنظیم اتصال نامعتبر است.');
  if(!validMtu(raw.aetherMtu))throw new Error('MTU باید خودکار یا بین ۵۷۶ تا ۱۵۰۰ باشد.');
  if(!validPort(raw.aetherSocksPort)||!validPort(raw.aetherHttpPort)||(raw.aetherSocksPort!==0&&raw.aetherSocksPort===raw.aetherHttpPort))throw new Error('پورت‌های پراکسی باید متفاوت و بین ۱۰۲۴ تا ۶۵۵۳۵ باشند، یا خودکار انتخاب شوند.');
  const peer=typeof raw.aetherPeer==='string'&&raw.aetherPeer?parseAllowedPeer(raw.aetherPeer,raw.aetherProtocol):null;
  if(raw.aetherProtocol==='auto'&&raw.aetherPeer)throw new Error('در حالت هوشمند، دروازهٔ دستی را خالی بگذار.');
  if(typeof raw.aetherPeer!=='string'||(raw.aetherPeer&&!peer))throw new Error('دروازه باید IP:port در محدوده‌ها و پورت‌های مجاز پروتکل انتخاب‌شده باشد.');
  // The privileged TUN helper currently accepts only an IPv4 outer bypass.
  if(raw.aetherMode==='tun'&&(raw.aetherIp==='v6'||(peer&&peer.version!==4)))throw new Error('تونل آزمایشی فقط دروازهٔ بیرونی IPv4 می‌پذیرد.');
  if(peer&&raw.aetherIp==='v4'&&peer.version!==4)throw new Error('دروازه و نسخهٔ IP انتخاب‌شده با هم سازگار نیستند.');
  if(peer&&raw.aetherIp==='v6'&&peer.version!==6)throw new Error('دروازه و نسخهٔ IP انتخاب‌شده با هم سازگار نیستند.');
  return raw;
}
function cleanAether(raw={}){
  // Old per-app and imported-identity options are intentionally not carried over.
  const out={...DEFAULT_AETHER};
  for(const [key,values] of Object.entries(OPTIONS))if(values.includes(raw[key]))out[key]=raw[key];
  for(const key of ['aetherQuickReconnect','aetherFragment','aetherQuicV2','aetherEch','aetherShiro'])if(typeof raw[key]==='boolean')out[key]=raw[key];
  if(validMtu(raw.aetherMtu))out.aetherMtu=raw.aetherMtu;
  if(validPort(raw.aetherSocksPort))out.aetherSocksPort=raw.aetherSocksPort;
  if(validPort(raw.aetherHttpPort))out.aetherHttpPort=raw.aetherHttpPort;
  if(out.aetherSocksPort&&out.aetherSocksPort===out.aetherHttpPort)out.aetherHttpPort=0;
  if(typeof raw.aetherPeer==='string'){
    const p=parseAllowedPeer(raw.aetherPeer,out.aetherProtocol);
    if(out.aetherProtocol!=='auto'&&p&&(out.aetherMode!=='tun'||p.version===4)&&(out.aetherIp==='dual'||out.aetherIp===`v${p.version}`))out.aetherPeer=p.value;
  }
  return out;
}
module.exports={DEFAULT_AETHER,OPTIONS,MASQUE_PORTS,WG_PORTS,parseAllowedPeer,assertAether,cleanAether};
