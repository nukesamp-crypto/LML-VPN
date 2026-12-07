'use strict';
// Lantern is a system/TUN route, not an HTTP proxy. This probe asks a remote
// HTTPS service what address it sees on the current OS route. Lantern's split
// routing may send this particular destination directly: this is not proof
// of a Lantern exit or of the route used by other destinations/applications.
const https=require('node:https');
const net=require('node:net');
const {parseExitCountry}=require('./exit-country.cjs');

const no4=new net.BlockList();
for(const [ip,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]
])no4.addSubnet(ip,bits,'ipv4');
const global6=new net.BlockList(),no6=new net.BlockList();
global6.addSubnet('2000::',3,'ipv6');
for(const [ip,bits] of [['2001:db8::',32],['2001:2::',48],['2001:10::',28]])no6.addSubnet(ip,bits,'ipv6');
function publicIP(value){
  if(typeof value!=='string'||value.length>64)return '';
  const s=value.trim(),family=net.isIP(s);
  if(family===4)return no4.check(s,'ipv4')?'':s;
  if(family===6&&global6.check(s,'ipv6')&&!no6.check(s,'ipv6')){
    try{return new URL('http://['+s+']/').hostname.slice(1,-1);}catch{return '';}
  }
  return '';
}
function parseResponse(body,trace){
  if(typeof body!=='string'||body.length>8192)return {ip:'',code:''};
  const value=trace?/(?:^|\n)ip=([^\r\n]+)\r?(?:\n|$)/.exec(body)?.[1]:body;
  const ip=publicIP(value||'');
  return {ip,code:ip&&trace?parseExitCountry(body):''};
}
function getSystem(target,{signal=null,timeout=6500,request=https.request}={}){
  return new Promise(resolve=>{
    let done=false,req=null,body='',res=null;
    const finish=value=>{
      if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);
      try{req?.destroy();}catch{}try{res?.destroy();}catch{}resolve(value);
    };
    const abort=()=>finish(null),timer=setTimeout(abort,timeout);timer.unref?.();
    if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});
    try{
      req=request({host:target.host,port:443,path:target.path,method:'GET',servername:target.host,
        rejectUnauthorized:true,agent:false,headers:{'Accept-Encoding':'identity','Cache-Control':'no-store'}},reply=>{
        res=reply;if(reply.statusCode!==200)return finish(null);reply.setEncoding('utf8');
        reply.on('data',chunk=>{body+=chunk;if(body.length>8192)finish(null);});
        reply.once('error',()=>finish(null));reply.once('end',()=>finish(body));
      });
      req.once('error',()=>finish(null));req.end();
    }catch{finish(null);}
  });
}
const TARGETS=Object.freeze([
  {host:'www.cloudflare.com',path:'/cdn-cgi/trace',trace:true},
  {host:'api.ipify.org',path:'/',trace:false}
]);
async function systemPublicIP({signal=null,timeout=6500,fetcher=getSystem}={}){
  for(const target of TARGETS){
    if(signal?.aborted)return {ip:'',code:''};
    const body=await fetcher(target,{signal,timeout});
    if(signal?.aborted)return {ip:'',code:''};
    const value=parseResponse(body,target.trace);if(value.ip)return value;
  }
  return {ip:'',code:''};
}
class LanternPublicIP {
  constructor({probe=systemPublicIP,clock=()=>Date.now(),interval=60000}={}){
    this.probe=probe;this.clock=clock;this.interval=interval;this.key='';this.value={ip:'',code:''};this.last=null;
    this.generation=0;this.controller=null;this.job=null;
  }
  update(current){
    const key=current?.state==='connected'?String(current.connectedAt||'connected'):'';
    if(key!==this.key){this.generation++;this.controller?.abort();this.controller=null;this.job=null;this.key=key;this.value={ip:'',code:''};this.last=null;}
    if(!key)return {...this.value,pending:false};
    if(!this.job&&(this.last===null||this.clock()-this.last>=this.interval)){
      const gen=this.generation,ctl=new AbortController();this.controller=ctl;this.last=this.clock();
      const job=Promise.resolve().then(()=>this.probe({signal:ctl.signal})).then(value=>{
        if(gen!==this.generation||ctl.signal.aborted)return;
        const ip=publicIP(value?.ip||'');this.value={ip,code:ip&&/^[A-Z]{2}$/.test(value?.code||'')&&!['XX','T1'].includes(value.code)?value.code:''};
      }).catch(()=>{if(gen===this.generation&&!ctl.signal.aborted)this.value={ip:'',code:''};})
        .finally(()=>{if(this.job===job){this.job=null;this.controller=null;}});
      this.job=job;
    }
    return {...this.value,pending:!!this.job};
  }
  stop(){this.generation++;this.controller?.abort();this.controller=null;this.job=null;this.key='';this.value={ip:'',code:''};this.last=null;}
}
module.exports={publicIP,parseResponse,getSystem,systemPublicIP,LanternPublicIP,TARGETS};
