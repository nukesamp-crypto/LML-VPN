'use strict';
// Clean DNS proxy — the "DNS only" mode of the app.
//
// Plain DNS on a filtered network returns poisoned or dead addresses. This
// local proxy resolves every hostname over DNS-over-HTTPS (Cloudflare and
// Google fallbacks) and then connects straight to the resolved address, so
// the browser and the game launcher get the real IP while the payload stays
// direct. It never logs destinations and it only listens on loopback.
const net=require('node:net');
const http=require('node:http');
const https=require('node:https');
const tls=require('node:tls');
const {domainToASCII}=require('node:url');

const RESOLVERS=Object.freeze([
 {ip:'1.1.1.1',servername:'cloudflare-dns.com',names:['cloudflare-dns.com','one.one.one.one']},
 {ip:'1.0.0.1',servername:'cloudflare-dns.com',names:['cloudflare-dns.com','one.one.one.one']},
 {ip:'8.8.8.8',servername:'dns.google',names:['dns.google']}
]);
const CACHE_TTL=60_000;
function identityFor(names){
 // checkServerIdentity returns undefined on success and throws on failure.
 return (_host,cert)=>{
  for(const name of names){
   try{tls.checkServerIdentity(name,cert);return undefined;}catch{}
  }
  return new Error('گواهی معتبر نیست.');
 };
}
class CleanResolver{
 constructor({timeout=4000}={}){this.timeout=timeout;this.cache=new Map();}
 async resolve(host){
  const name=domainToASCII(String(host||'').toLowerCase().replace(/\.$/,''));
  if(!name||net.isIP(name))return null;
  const hit=this.cache.get(name);
  if(hit&&Date.now()-hit.at<CACHE_TTL)return hit.ip;
  for(const resolver of RESOLVERS){
   const ip=await this.query(name,resolver).catch(()=>null);
   if(ip){this.cache.set(name,{ip,at:Date.now()});return ip;}
  }
  return null;
 }
 query(name,resolver){
  return new Promise(resolve=>{
   let done=false,req;
   const finish=ip=>{if(done)return;done=true;resolve(ip);};
   try{
    req=https.get({host:resolver.ip,port:443,servername:resolver.servername,path:`/dns-query?name=${encodeURIComponent(name)}&type=A`,method:'GET',agent:false,rejectUnauthorized:true,checkServerIdentity:identityFor(resolver.names),headers:{Host:resolver.servername,Accept:'application/dns-json','User-Agent':'Mozilla/5.0 (compatible; LML-CleanDNS/1.0)'},timeout:this.timeout},res=>{
     let body='';
     res.setEncoding('utf8');
     res.on('data',chunk=>{if(body.length<200000)body+=chunk;});
     res.on('end',()=>{
      try{
       const data=JSON.parse(body);
       const answers=Array.isArray(data.Answer)?data.Answer:[];
       for(const item of answers){if(item&&item.type===1&&net.isIP(String(item.data))===4){finish(String(item.data));return;}}
      }catch{}
      finish(null);
     });
    });
    req.on('timeout',()=>{req.destroy();finish(null);});
    req.on('error',()=>finish(null));
   }catch{finish(null);}
  });
 }
}
class CleanDnsProxy{
 constructor({resolver=null,httpPort=0,timeout=10000}={}){
  this.resolver=resolver||new CleanResolver();
  this.httpPort=httpPort;this.timeout=timeout;
  this.server=null;this.sockets=new Set();this.closed=false;this.requests=0;
 }
 track(socket){this.sockets.add(socket);socket.once('close',()=>this.sockets.delete(socket));socket.on('error',()=>{});return socket;}
 async start(){
  if(this.server)throw new Error('پراکسی تمیز در حال اجراست.');
  const server=this.server=http.createServer((req,res)=>void this.request(req,res));
  server.maxConnections=512;server.headersTimeout=15000;server.requestTimeout=0;
  server.on('connection',s=>this.track(s));
  server.on('connect',(req,client,head)=>void this.connect(req,client,head));
  server.on('clientError',(_e,s)=>{try{s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');}catch{}});
  await new Promise((resolve,reject)=>{
   const bad=e=>{server.removeListener('listening',good);reject(e);};
   const good=()=>{server.removeListener('error',bad);resolve();};
   server.once('error',bad);server.once('listening',good);
   server.listen(this.httpPort,'127.0.0.1');
  });
  server.on('error',()=>{});
  this.httpPort=server.address().port;
  return this.httpPort;
 }
 async connect(req,client,head){
  client.pause();let upstream;
  try{
   if(this.closed)throw new Error('بسته است.');
   const raw=String(req.url||'');if(!raw||/[\s]/.test(raw))throw new Error('آدرس نامعتبر است.');
   const [host,portRaw]=raw.split(':');const port=Number(portRaw||443);
   if(!host||!Number.isInteger(port)||port<1||port>65535)throw new Error('آدرس نامعتبر است.');
   const ip=await this.resolver.resolve(host);
   if(!ip)throw new Error('نامشخص');
   upstream=this.track(net.connect({host:ip,port}));
   await new Promise((resolve,reject)=>{upstream.once('connect',resolve);upstream.once('error',reject);});
   let secured=upstream;
   if(port===443){
    const secure=tls.connect({socket:upstream,servername:host,rejectUnauthorized:true},()=>{});
    secure.once('error',()=>{});
    await new Promise((resolve,reject)=>{if(secure.authorized||secure.getPeerCertificate())resolve();else secure.once('secureConnect',resolve);secure.once('error',reject);});
    secured=this.track(secure);
   }
   client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: LML-CleanDNS\r\n\r\n');
   if(head?.length)secured.write(head);
   client.pipe(secured);secured.pipe(client);secured.resume();client.resume();
  }catch{
   if(upstream)upstream.destroy();
   if(!client.destroyed)client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  }
 }
 async request(req,res){
  req.pause();let upstream,forward;
  try{
   if(this.closed)throw new Error('بسته است.');
   const url=new URL(req.url);
   if(url.protocol!=='http:'||url.username||url.password)throw new Error('پروتکل پشتیبانی نمی‌شود.');
   const host=url.hostname.replace(/^\[|\]$/g,'');const port=url.port?Number(url.port):80;
   const ip=await this.resolver.resolve(host);
   if(!ip)throw new Error('نامشخص');
   upstream=this.track(net.connect({host:ip,port}));
   await new Promise((resolve,reject)=>{upstream.once('connect',resolve);upstream.once('error',reject);});
   const headers={...req.headers};
   for(const key of ['proxy-authorization','proxy-connection','connection','keep-alive','transfer-encoding','upgrade','te','trailer'])delete headers[key];
   headers.host=url.host;headers.connection='close';
   const agent=new http.Agent({keepAlive:false});agent.createConnection=()=>upstream;
   forward=http.request({hostname:ip,port,path:url.pathname+url.search,method:req.method,headers,agent},reply=>{
    res.writeHead(reply.statusCode||502,reply.headers);reply.pipe(res);
   });
   forward.on('error',()=>{if(!res.headersSent)res.writeHead(502,{'connection':'close'});res.end();});
   req.pipe(forward);upstream.resume();req.resume();
   this.requests++;
  }catch{
   if(upstream)upstream.destroy();
   if(forward)forward.destroy();
   if(!res.headersSent)res.writeHead(502,{'connection':'close'});
   res.end();
  }
 }
 async stop(){
  if(this.closed)return;this.closed=true;
  for(const socket of this.sockets)socket.destroy();
  this.sockets.clear();
  const server=this.server;this.server=null;
  if(server)await new Promise(resolve=>{try{server.close(()=>resolve());}catch{resolve();}});
 }
}
module.exports={CleanDnsProxy,CleanResolver,RESOLVERS};
