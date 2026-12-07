'use strict';
// A country is only an approximate Cloudflare classification for this single
// HTTPS request through the active local proxy; it is not a server label or a
// guarantee that every app/destination follows that route.
const net=require('node:net');
const {getViaProxy,TRACE}=require('./aether-probes.cjs');
function parseExitCountry(body){
 if(typeof body!=='string'||body.length>65536)return '';
 const ip=/(?:^|\n)ip=([^\r\n]+)\r?(?:\n|$)/.exec(body)?.[1];
 const country=/(?:^|\n)loc=([A-Z]{2})\r?(?:\n|$)/.exec(body)?.[1];
 return net.isIP(ip)&&country&&!['XX','T1'].includes(country)?country:'';
}
async function exitCountryViaProxy(port,{signal=null,timeout=8000,fetcher=getViaProxy}={}){
 if(!Number.isInteger(port)||port<1||port>65535||signal?.aborted)return '';
 const r=await fetcher(port,{...TRACE,requireLoc:true},{signal,timeout});
 return r?.status===200?parseExitCountry(r.body):'';
}
class ExitCountry {
 constructor({probe=exitCountryViaProxy,clock=()=>Date.now(),interval=60000}={}){this.probe=probe;this.clock=clock;this.interval=interval;this.key='';this.code='';this.job=null;this.abort=null;this.last=0;this.generation=0;}
 update(current,marker=''){
  const port=Number(current?.httpPort);
  const key=current?.state==='connected'&&Number.isInteger(port)&&port>0&&port<=65535?`${marker}:${port}:${current.connectedAt||0}`:'';
  if(key!==this.key){this.generation++;this.abort?.abort();this.abort=null;this.job=null;this.key=key;this.code='';this.last=0;}
  if(!key)return {code:'',pending:false};
  if(!this.job&&(!this.last||this.clock()-this.last>=this.interval)){
   const gen=this.generation,ctl=new AbortController();this.abort=ctl;this.last=this.clock();
   const job=Promise.resolve().then(()=>this.probe(port,{signal:ctl.signal})).then(code=>{
    if(gen===this.generation&&!ctl.signal.aborted)this.code=/^[A-Z]{2}$/.test(code)?code:'';
   }).catch(()=>{if(gen===this.generation)this.code='';}).finally(()=>{if(this.job===job){this.job=null;this.abort=null;}});
   this.job=job;
  }
  return {code:this.code,pending:!!this.job};
 }
 stop(){this.generation++;this.abort?.abort();this.key='';this.code='';this.abort=null;this.job=null;}
}
module.exports={parseExitCountry,exitCountryViaProxy,ExitCountry};
