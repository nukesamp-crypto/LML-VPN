'use strict';
// Independent, experimental interoperability layer. The program does not use
// or redistribute Argo Desktop's unlicensed source code. Public verification
// keys are trust anchors, not secrets. See ARGO-RESEARCH.md for provenance.
const crypto=require('node:crypto');
const dns=require('node:dns/promises');
const https=require('node:https');
const http=require('node:http');
const tls=require('node:tls');
const net=require('node:net');
const zlib=require('node:zlib');
const {safeHost}=require('./config-links.cjs');
const {isPublicIP}=require('./config-probe.cjs');

const AUTH_KEY='MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAz/M4JOwjHadx2ZsZZOATv0sT+YCtleYy4BPBBYA1KKypT59gVc5y1geVIbV6ssktTGnWE7q2BQsKG6QLZ13Xzdc/uYHm8hcQewlsUrh5i3qs9kyZSHXV9TqPna4sKX9pVxMxO+PfUWABzygRgDdpP3x/Y8my7oh3NVbRKrWrabcAtuyL3mdQGCWHooaVQfYttLWBuCSDUF8C5AnDUNQ5DnOrQFt8bKMQoqt7aj97Ecf2TiU0jxUAKt5QpmuS+Yjrny6/U7aCFU9iP+uQFwKNBRpxwlR/OS4mIq9gCWkrI7FWJ2i4AGU878IwiwGKYwvJK2Pyk3+6fW4dVg7+K+6B7QIDAQAB';
const CONFIG_KEY='MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEe9JfBCUoFo1vmiYHLNz0EbAN/xkzFlBrdBFbCGCQ4N41Cjt6c7vNi6dAfJSdn/a39m5AkbBcn9a/ITxMxZNHJQ==';
const BRIDGE_KEY='MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEwVEhfRU709R1WPT3cVgu2beUJGJ7OHk27uQjfc6PxpLdg+GKqm/t8c2GMH6FCgcRsB+s8FH+YD8gXiiE5b4g/Q==';
const CONFIG_URLS=Object.freeze([
  'https://s3.amazonaws.com/argovpn/browse/data6.br',
  'https://akeptumbesnow.com/repo6',
  'https://api.github.com/repos/legend-wizard/browse/contents/data6.br?ref=main',
  'https://raw.githubusercontent.com/legend-wizard/browse/refs/heads/main/data6.br',
  'https://cdn.jsdelivr.net/gh/legend-wizard/browse@main/data6.br',
  'https://raw.githack.com/legend-wizard/browse/main/data6.br'
]);
// The public list is short lived. Every source is tried in turn, and the
// first signed list that still verifies wins. A source that fails never
// stops the search, because a single mirror being blocked or stale is the
// usual reason the public servers stop working.
const error=message=>new Error(message);
const publicKey=encoded=>crypto.createPublicKey({key:Buffer.from(encoded,'base64'),format:'der',type:'spki'});
const b64=bytes=>Buffer.from(bytes).toString('base64').replace(/=+$/,'');
function fromBase64(value,maxBytes=262144){
  if(typeof value!=='string'||!value||value.length>Math.ceil(maxBytes*4/3)+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value)||value.length%4===1)throw error('دادهٔ آرگو معتبر نیست.');
  const out=Buffer.from(value,'base64');
  if(!out.length||out.length>maxBytes||b64(out)!==value.replace(/=+$/,''))throw error('دادهٔ آرگو معتبر نیست.');
  return out;
}
function keyBytes(secret,salt,info,size,alg='sha256'){
  return Buffer.from(crypto.hkdfSync(alg,secret,salt,Buffer.from(info,'ascii'),size));
}
function requestHeader(payload,key=publicKey(AUTH_KEY)){
  const raw=Buffer.from(JSON.stringify(payload));
  if(raw.length>190)throw error('پیام احراز هویت آرگو بیش از حد طولانی است.');
  const encrypted=crypto.publicEncrypt({key,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},raw);
  const padded=Buffer.concat([encrypted,crypto.randomBytes(crypto.randomInt(1,33))]);
  return b64(zlib.gzipSync(padded));
}
function newAuthentication(protocol='A',now=Date.now()){
  if(protocol!=='A')throw error('این نوع پل در نسخهٔ آزمایشی پشتیبانی نمی‌شود.');
  const salt=crypto.randomBytes(32),seed=crypto.randomBytes(32),fresh=crypto.randomBytes(32);
  const secret=keyBytes(seed,fresh,'ArgoVPN-Derivation',32,'sha512');
  const header=requestHeader({protocol,request:'auth',salt:b64(salt),secret:b64(secret),t:now,version:3});
  const key=keyBytes(secret,salt,'Argo-AES-Key',32),iv=keyBytes(secret,salt,'Argo-AES-IV',12);
  // This single HKDF-Expand block uses the public RSA DER as the pseudorandom
  // key. The value authenticates the encrypted response to this request.
  const macKey=crypto.createHmac('sha256',Buffer.from(AUTH_KEY,'base64')).update(Buffer.concat([Buffer.from('Argo-RSA-MAC-Key'),Buffer.from([1])])).digest();
  const aad=crypto.createHmac('sha256',macKey).update(header,'ascii').digest();
  return {header,key,iv,aad};
}
function unpackAuthentication(text,attempt){
  const data=fromBase64(String(text).trim(),65536);
  if(data.length<17)throw error('پاسخ احراز هویت آرگو ناقص است.');
  try{
    const decipher=crypto.createDecipheriv('aes-256-gcm',attempt.key,attempt.iv);
    decipher.setAAD(attempt.aad);decipher.setAuthTag(data.subarray(-16));
    const decoded=Buffer.concat([decipher.update(data.subarray(0,-16)),decipher.final()]);
    const info=JSON.parse(decoded.toString('utf8'));
    if(!info||typeof info!=='object'||Array.isArray(info)||typeof info.uuid!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(info.uuid))throw error('invalid uuid');
    if(info.token!==undefined&&(typeof info.token!=='string'||info.token.length>1024||/[\x00-\x1f\x7f]/.test(info.token)))throw error('invalid token');
    if(info.wsPath!==undefined&&(typeof info.wsPath!=='string'||!/^\/[^\x00-\x20\x7f]*$/.test(info.wsPath)||info.wsPath.length>2048))throw error('invalid websocket path');
    return {uuid:info.uuid,token:info.token||'',wsPath:info.wsPath||'/'};
  }catch{throw error('پاسخ احراز هویت آرگو تأیید نشد.');}
}
function parseEndpoint(input,protocol='A'){
  if(!input||typeof input!=='object'||Array.isArray(input))throw error('نشانی آرگو معتبر نیست.');
  const server=safeHost(input.server);
  if(net.isIP(server))throw error('آدرس آرگو باید نام دامنهٔ عمومی باشد.');
  const port=Number(input.port??443);
  if(!Number.isInteger(port)||port<1||port>65535)throw error('پورت آرگو معتبر نیست.');
  const rawHost=input.headers?.Host||server;
  const host=rawHost==='AUTO'?server:safeHost(rawHost);
  if(net.isIP(host))throw error('نام TLS معتبر نیست.');
  if(protocol!=='A')throw error('این نوع پل در نسخهٔ آزمایشی پشتیبانی نمی‌شود.');
  return {server,port,host,protocol};
}
function parseBridge(text){
  if(typeof text!=='string'||text.length>16384)throw error('متن پل معتبر نیست.');
  const match=/^\s*-----BEGIN ARGO VPN BRIDGE BLOCK-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END ARGO VPN BRIDGE BLOCK-----\s*$/.exec(text);
  if(!match)throw error('بلوک کامل پل آرگو را وارد کن.');
  let wrapper;
  try{wrapper=JSON.parse(zlib.inflateSync(fromBase64(match[1].replace(/\s/g,''),8192),{maxOutputLength:16384}).toString('utf8'));}catch{throw error('ساختار پل آرگو معتبر نیست.');}
  if(!wrapper||wrapper.version!==1||typeof wrapper.payload!=='string'||typeof wrapper.signature!=='string')throw error('نسخهٔ پل پشتیبانی نمی‌شود.');
  const sig=fromBase64(wrapper.signature,256),data=fromBase64(wrapper.payload,8192);
  if(!crypto.verify('sha256',Buffer.from(wrapper.payload,'ascii'),publicKey(BRIDGE_KEY),sig))throw error('امضای پل آرگو تأیید نشد.');
  let contents;try{contents=JSON.parse(data.toString('utf8'));}catch{throw error('محتوای پل معتبر نیست.');}
  return parseEndpoint(contents,contents?.protocol||'A');
}
function parseFalcon(text){
  if(typeof text!=='string'||text.length>300)throw error('دامنهٔ فالکن معتبر نیست.');
  let host=text.trim();
  if(/^https?:\/\//i.test(host)){
    let u;try{u=new URL(host);}catch{throw error('دامنهٔ فالکن معتبر نیست.');}
    if(u.username||u.password||u.port||(u.pathname&&u.pathname!=='/')||u.search||u.hash)throw error('فقط دامنهٔ فالکن را وارد کن.');
    host=u.hostname;
  }
  return parseEndpoint({server:host,port:443,headers:{Host:'AUTO'}});
}
function parseSignedConfig(input){
  if(typeof input!=='string'||Buffer.byteLength(input)>262144)throw error('فهرست آرگو معتبر نیست.');
  let text=input.trim();
  // The API of the repository answers with the same signed list inside a
  // small JSON envelope, and the content is base64 there.
  if(text.startsWith('{')){
    let envelope;
    try{envelope=JSON.parse(text);}catch{throw error('فهرست آرگو معتبر نیست.');}
    if(!envelope||envelope.encoding!=='base64'||typeof envelope.content!=='string')throw error('فهرست آرگو معتبر نیست.');
    text=Buffer.from(envelope.content,'base64').toString('utf8').trim();
  }
  const parts=text.split('.');
  if(parts.length!==6||parts[0]!=='v1'||parts[1]!=='snowcfg'||!/^[1-9][0-9]{0,18}$/.test(parts[2])||!/^[0-9]{1,19}$/.test(parts[3]))throw error('قالب فهرست آرگو پشتیبانی نمی‌شود.');
  if(!/^[A-Za-z0-9_-]+$/.test(parts[5]))throw error('امضای فهرست معتبر نیست.');
  const signature=Buffer.from(parts[5],'base64url');
  if(signature.length<8||signature.length>256||!crypto.verify('sha256',Buffer.from(parts.slice(0,5).join('.'),'ascii'),publicKey(CONFIG_KEY),signature))throw error('امضای فهرست آرگو تأیید نشد.');
  const raw=fromBase64(parts[4].replace(/\s/g,''),262144),decoded=Buffer.allocUnsafe(raw.length);
  for(let i=0;i<raw.length;i++)decoded[i]=raw[raw.length-1-i]^255;
  let obj;try{obj=JSON.parse(zlib.inflateSync(decoded,{maxOutputLength:1048576}).toString('utf8'));}catch{throw error('محتوای فهرست آرگو معتبر نیست.');}
  if(!obj||!obj.parameters||typeof obj.parameters!=='object'||Array.isArray(obj.parameters))throw error('محتوای فهرست آرگو معتبر نیست.');
  const candidates=[];
  for(const [key,value] of Object.entries(obj.parameters)){
    if(!/^server_global_[a-z0-9]+$/i.test(key)||typeof value!=='string'||value.length>4096)continue;
    try{candidates.push(parseEndpoint(JSON.parse(value)));}catch{}
    if(candidates.length>=30)break;
  }
  if(!candidates.length)throw error('در فهرست آرگو سرور عمومی پشتیبانی‌شده‌ای نیست.');
  return {serial:parts[2],issuedAt:Number(parts[3]),candidates};
}
function sendHttps({host,port=443,ip,authorization,signal,timeout=10000,path='/'}){
  return new Promise((resolve,reject)=>{
    let done=false,req;const chunks=[];let total=0;
    const finish=(err,result)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);if(err){req?.destroy();reject(err);}else resolve(result);};
    const onAbort=()=>finish(error('درخواست آرگو لغو شد.'));
    const timer=setTimeout(()=>finish(error('زمان انتظار آرگو تمام شد.')),timeout);
    if(signal?.aborted)return onAbort();signal?.addEventListener('abort',onAbort,{once:true});
    try{
      req=https.request({hostname:ip||host,port,servername:host,path,method:'GET',rejectUnauthorized:true,agent:false,
        headers:{Host:port===443?host:`${host}:${port}`,'User-Agent':'LML-Argo-Experimental/1.0',Accept:'*/*',...(authorization?{Authorization:authorization}:{})}},res=>{
        res.on('data',chunk=>{total+=chunk.length;if(total>262144)finish(error('پاسخ آرگو بیش از حد بزرگ است.'));else chunks.push(chunk);});
        res.once('error',finish);res.once('aborted',()=>finish(error('پاسخ آرگو قطع شد.')));
        res.once('end',()=>finish(null,{status:res.statusCode,body:Buffer.concat(chunks).toString('utf8')}));
      });req.once('error',finish);req.end();
    }catch(e){finish(e);}
  });
}
async function loadPublic({signal,send=sendHttps,onSource=null}={}){
  // Every mirror is tried in turn. The signed list is short lived, so a
  // single source that is blocked, stale or slow must not stop the search.
  let lastError=null;
  for(const raw of CONFIG_URLS){
    if(signal?.aborted)throw error('درخواست آرگو لغو شد.');
    try{
      const u=new URL(raw),res=await send({host:u.hostname,path:u.pathname+u.search,signal,timeout:10000});
      if(res.status!==200){lastError=error('فهرست آرگو پاسخ نداد.');continue;}
      const parsed=parseSignedConfig(res.body);
      if(onSource)try{onSource(raw,parsed);}catch{}
      return parsed;
    }catch(e){if(signal?.aborted)throw e;lastError=e;}
  }
  throw error('دریافت فهرست امضاشدهٔ آرگو ممکن نشد؛ اینترنت، DNS و ساعت ویندوز را بررسی کن یا یک پل از سایت آرگو بگیر.');
}
async function resolveEndpointAddresses(endpoint,{lookup=dns.lookup,signal}={}){
  if(signal?.aborted)throw error('درخواست آرگو لغو شد.');
  const answers=await new Promise((resolve,reject)=>{
    let done=false;
    const finish=(e,v)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);e?reject(e):resolve(v);};
    const abort=()=>finish(error('درخواست آرگو لغو شد.'));
    const timer=setTimeout(()=>finish(error('زمان پیدا کردن سرور آرگو تمام شد.')),10000);
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)return abort();
    Promise.resolve().then(()=>lookup(endpoint.server,{family:4,all:true})).then(v=>finish(null,v),e=>finish(e));
  });
  if(signal?.aborted)throw error('درخواست آرگو لغو شد.');
  const addresses=[];
  for(const result of Array.isArray(answers)?answers:[]){
    // Pin only public IPv4 answers. Limit work and ignore duplicates; never
    // fall back to an unvalidated address or silently bypass TLS validation.
    try{if(net.isIP(result.address)===4&&isPublicIP(result.address)&&!addresses.includes(result.address))addresses.push(result.address);}catch{}
    if(addresses.length>=4)break;
  }
  if(!addresses.length)throw error('نشانی عمومی سرور آرگو پیدا نشد.');
  return addresses;
}
async function resolveEndpoint(endpoint,options={}){return (await resolveEndpointAddresses(endpoint,options))[0];}
async function authenticate(endpoint,{signal,send=sendHttps,lookup=dns.lookup}={}){
  // A blocked CDN edge should not prevent trying the next public DNS answer.
  // Every attempt has fresh authentication material and verifies TLS.
  const addresses=await resolveEndpointAddresses(endpoint,{lookup,signal});let lastError;
  for(const ip of addresses){
    if(signal?.aborted)throw error('درخواست آرگو لغو شد.');
    try{
      const attempt=newAuthentication(endpoint.protocol);
      const res=await send({host:endpoint.host,port:endpoint.port,ip,authorization:attempt.header,signal,timeout:12000});
      if(res.status<200||res.status>=300)throw error(`سرور آرگو درخواست را نپذیرفت (HTTP ${Number(res.status)||0}).`);
      return {...endpoint,ip,...unpackAuthentication(res.body,attempt)};
    }catch(e){if(signal?.aborted)throw e;lastError=e;}
  }
  throw lastError||error('احراز هویت آرگو ممکن نشد.');
}
// A minimal POST helper for the bridge page. The page is a normal HTTPS
// endpoint; the response body is bounded and the certificate is verified.
function sessionHeader(session,action){
  if(!['keepalive','disconnect'].includes(action))throw error('عملیات نشست آرگو معتبر نیست.');
  const id=crypto.createHash('sha256').update(session.uuid+(session.token||'')).digest('hex');
  return requestHeader({request:action,sessionId:id,t:Date.now(),version:3});
}
// HTTPS through the local HTTP CONNECT proxy. No request or credential is
// sent outside the tunnel once it is up; TLS verifies the destination name.
function sessionThroughProxy(session,proxyPort,action,{signal,timeout=8000}={}){
  // The action is validated before any socket is opened. Validating it deeper
  // in the flow would throw from an asynchronous TLS callback, where nothing
  // can catch it and the whole program would go down on bad input.
  if(!['keepalive','disconnect'].includes(action))return Promise.reject(error('عملیات نشست آرگو معتبر نیست.'));
  return new Promise((resolve,reject)=>{
    let finished=false,tunnel,secure,request;const chunks=[];let bytes=0;
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);request?.destroy();secure?.destroy();tunnel?.destroy();};
    const finish=(err,result)=>{if(finished)return;finished=true;cleanup();if(err)reject(err);else resolve(result);};
    const abort=()=>finish(error('درخواست نشست آرگو لغو شد.'));
    const timer=setTimeout(()=>finish(error('زمان انتظار نشست آرگو تمام شد.')),timeout);
    if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});
    try{
      tunnel=http.request({host:'127.0.0.1',port:proxyPort,method:'CONNECT',path:`${session.host}:${session.port}`});
      tunnel.once('error',finish);
      tunnel.once('connect',(res,socket,head)=>{
        if(res.statusCode!==200){socket.destroy();return finish(error('پراکسی نشست آرگو در دسترس نیست.'));}
        if(head?.length)socket.unshift(head);
        secure=tls.connect({socket,servername:session.host,rejectUnauthorized:true});secure.once('error',finish);
        secure.once('secureConnect',()=>{
          // Nothing below may throw outside the promise: a throw here cannot
          // be caught by the caller and would end the main process.
          let header;
          try{header=sessionHeader(session,action);}catch(e){return finish(e);}
          const agent=new https.Agent({keepAlive:false});agent.createConnection=()=>secure;
          request=https.request({hostname:session.host,port:session.port,path:'/',method:'GET',agent,
            headers:{Host:session.port===443?session.host:`${session.host}:${session.port}`,Authorization:header,Connection:'close'}},response=>{
            response.on('data',chunk=>{bytes+=chunk.length;if(bytes>65536)finish(error('پاسخ نشست آرگو بیش از حد بزرگ است.'));else chunks.push(chunk);});
            response.once('error',finish);response.once('end',()=>{const body=Buffer.concat(chunks).toString('utf8');if(response.statusCode!==200||body.length%2!==1)finish(error('نشست آرگو پذیرفته نشد.'));else finish(null,true);});
          });request.once('error',finish);request.end();
        });
      });tunnel.end();
    }catch(e){finish(e);}
  });
}
async function closeSession(session,options={}){
  try{await sendHttps({host:session.host,port:session.port,ip:session.ip,authorization:sessionHeader(session,'disconnect'),timeout:3000,...options});}catch{}
}
module.exports={parseBridge,parseFalcon,parseSignedConfig,parseEndpoint,newAuthentication,unpackAuthentication,requestHeader,sendHttps,loadPublic,resolveEndpoint,authenticate,sessionHeader,sessionThroughProxy,closeSession};
