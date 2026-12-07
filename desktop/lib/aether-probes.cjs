'use strict';
// Every destination is accessed through the local core proxy and TLS is always
// verified. A blocked trace endpoint is not the same as a broken tunnel.
const http=require('node:http');
const https=require('node:https');
const tls=require('node:tls');
const dgram=require('node:dgram');
const crypto=require('node:crypto');
const net=require('node:net');
const {performance}=require('node:perf_hooks');

function traceEgress(text){
  const m=/(?:^|\n)ip=([^\r\n]+)\r?(?:\n|$)/.exec(text);
  return m&&net.isIP(m[1])&&/(?:^|\n)warp=(?:on|plus)\r?(?:\n|$)/.test(text)?m[1]:null;
}
function result(ok,started,egress=null,verification=null){return {ok:!!ok,ms:ok?Math.max(1,Math.round(performance.now()-started)):null,...(ok&&egress?{egress}:{}),...(ok&&verification?{verification}:{})};}
const TRACE={host:'www.cloudflare.com',path:'/cdn-cgi/trace',trace:true};
const FALLBACKS=Object.freeze([{host:'cp.cloudflare.com',path:'/generate_204'},{host:'www.gstatic.com',path:'/generate_204'}]);
function getViaProxy(port,target,{timeout=9000,signal=null}={}){
  return new Promise(resolve=>{
    let done=false,req=null,secure=null,socket=null,buffer='';
    const finish=value=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);try{req?.destroy();}catch{}try{secure?.destroy();}catch{}try{socket?.destroy();}catch{}resolve(value);};
    const abort=()=>finish(null),timer=setTimeout(()=>finish(null),timeout);
    if(signal?.aborted)return finish(null);signal?.addEventListener('abort',abort,{once:true});
    const parsed=()=>{const at=buffer.indexOf('\r\n\r\n');if(at<0)return null;const m=/^HTTP\/1\.[01] (\d{3})\b/.exec(buffer);return m?{status:Number(m[1]),body:buffer.slice(at+4)}:null;};
    try{
      req=http.request({host:'127.0.0.1',port,method:'CONNECT',path:target.host+':443',headers:{Host:target.host+':443'},agent:false});
      req.on('error',()=>finish(null));req.once('response',res=>{res.resume();finish(null);});
      req.once('connect',(res,s,head)=>{
        socket=s;if(res.statusCode!==200)return finish(null);if(head?.length)s.unshift(head);
        secure=tls.connect({socket:s,servername:target.host,rejectUnauthorized:true},()=>{
          secure.write(`GET ${target.path} HTTP/1.1\r\nHost: ${target.host}\r\nConnection: close\r\nAccept-Encoding: identity\r\n\r\n`);
        });
        secure.setEncoding('utf8');secure.on('data',v=>{
          buffer+=v;if(buffer.length>65536)return finish(null);const x=parsed();
          if(!x)return;
          if(!target.trace||((traceEgress(x.body)||/(?:^|\n)warp=off\r?(?:\n|$)/.test(x.body))&&(!target.requireLoc||/(?:^|\n)loc=[A-Z]{2}\r?(?:\n|$)/.test(x.body))))finish(x);
        });
        secure.on('error',()=>finish(null));secure.once('end',()=>finish(parsed()));secure.once('close',()=>finish(parsed()));
      });req.end();
    }catch{finish(null);}
  });
}
// A successful fallback proves real TLS-authenticated HTTPS through this core,
// but is explicitly labelled 'https' rather than pretending WARP was verified.
// A trace that explicitly says warp=off is never overridden by a fallback.
async function traceViaProxy(port,{timeout=9000,signal=null,requireWarp=false,fetcher=getViaProxy}={}){
  const started=performance.now();if(signal?.aborted)return result(false,started);
  const ctl=new AbortController(),abort=()=>ctl.abort();signal?.addEventListener('abort',abort,{once:true});
  const limit=Math.max(1,Math.min(60000,Number(timeout)||9000));
  try{
    const fallback=requireWarp?null:Promise.any(FALLBACKS.map(async t=>{
      const r=await fetcher(port,t,{timeout:limit,signal:ctl.signal});
      if(!r||r.status!==204)throw new Error('probe failed');return true;
    })).catch(()=>false);
    const trace=await fetcher(port,TRACE,{timeout:Math.min(limit,2500),signal:ctl.signal});
    if(signal?.aborted)return result(false,started);
    if(trace?.status===200){
      const ip=traceEgress(trace.body||'');if(ip)return result(true,started,ip,'warp');
      if(/(?:^|\n)warp=off\r?(?:\n|$)/.test(trace.body||''))return {...result(false,started),reason:'warp-off'};
    }
    if(requireWarp)return result(false,started);
    if(await fallback&&!signal?.aborted)return result(true,started,null,'https');
    return result(false,started);
  }catch{return result(false,started);}
  finally{signal?.removeEventListener('abort',abort);ctl.abort();}
}
function traceSystem({timeout=9000,signal=null}={}){
  const started=performance.now();
  return new Promise(resolve=>{
    let done=false,req=null,body='';
    const finish=(ok,egress=null)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);try{req?.destroy();}catch{}resolve(result(ok,started,egress));};
    const abort=()=>finish(false),timer=setTimeout(()=>finish(false),timeout);
    if(signal?.aborted)return finish(false);signal?.addEventListener('abort',abort,{once:true});
    try{
      req=https.request({hostname:'www.cloudflare.com',path:'/cdn-cgi/trace',method:'GET',family:4,agent:false,rejectUnauthorized:true,headers:{'Accept-Encoding':'identity'}},res=>{
        if(res.statusCode!==200){res.resume();return finish(false);}
        res.setEncoding('utf8');res.on('data',v=>{body+=v;if(body.length>65536)return finish(false);const egress=traceEgress(body);if(egress)finish(true,egress);});
        res.once('end',()=>finish(false));res.once('error',()=>finish(false));
      });req.once('error',()=>finish(false));req.end();
    }catch{finish(false);}
  });
}
function udpDNS({timeout=6500,signal=null}={}){
  return new Promise(resolve=>{
    let done=false;const sock=dgram.createSocket('udp4'),id=crypto.randomBytes(2);
    // A single DNS response checks one UDP path, not all applications or destinations.
    const query=Buffer.concat([id,Buffer.from('01000001000000000000','hex'),Buffer.from([7]),Buffer.from('example'),Buffer.from([3]),Buffer.from('com'),Buffer.from([0,0,1,0,1])]);
    const finish=ok=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(retry);signal?.removeEventListener('abort',abort);try{sock.close();}catch{}resolve(!!ok);};
    const abort=()=>finish(false),timer=setTimeout(()=>finish(false),timeout),retry=setTimeout(()=>{try{sock.send(query,53,'1.1.1.1');}catch{}},Math.max(300,Math.floor(timeout/2)));
    if(signal?.aborted)return finish(false);signal?.addEventListener('abort',abort,{once:true});
    sock.once('error',()=>finish(false));
    sock.on('message',(msg,rinfo)=>{if(rinfo.address==='1.1.1.1'&&rinfo.port===53&&msg.length>=12&&msg[0]===id[0]&&msg[1]===id[1]&&(msg[2]&0x80)!==0&&(msg[3]&0x0f)===0&&msg.readUInt16BE(6)>0)finish(true);});
    try{sock.send(query,53,'1.1.1.1');}catch{finish(false);}
  });
}
// SOCKS5 UDP ASSOCIATE: keep the TCP control stream open, send a DNS query
// through the proxy relay, and check the returned DNS transaction. One query
// does not prove universal UDP support and never sends the query directly.
function udpViaSocks(port,{timeout=6500,signal=null}={}){
  return new Promise(resolve=>{
    let done=false,tcp=null,sock=null,buffer=Buffer.alloc(0),phase=0;
    const id=crypto.randomBytes(2);
    const query=Buffer.concat([id,Buffer.from('01000001000000000000','hex'),Buffer.from([7]),Buffer.from('example'),Buffer.from([3]),Buffer.from('com'),Buffer.from([0,0,1,0,1])]);
    const packet=Buffer.concat([Buffer.from([0,0,0,1,1,1,1,1,0,53]),query]);
    const finish=ok=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);try{tcp?.destroy();}catch{}try{sock?.close();}catch{}resolve(!!ok);};
    const abort=()=>finish(false),timer=setTimeout(()=>finish(false),timeout);
    if(signal?.aborted)return finish(false);signal?.addEventListener('abort',abort,{once:true});
    try{
      tcp=net.createConnection({host:'127.0.0.1',port});tcp.once('error',()=>finish(false));tcp.once('close',()=>finish(false));
      tcp.once('connect',()=>tcp.write(Buffer.from([5,1,0])));
      tcp.on('data',chunk=>{
        buffer=Buffer.concat([buffer,chunk]);if(buffer.length>1024)return finish(false);
        if(phase===0&&buffer.length>=2){if(buffer[0]!==5||buffer[1]!==0)return finish(false);buffer=buffer.subarray(2);phase=1;tcp.write(Buffer.from([5,3,0,1,0,0,0,0,0,0]));}
        if(phase===1&&buffer.length>=10){
          if(buffer[0]!==5||buffer[1]!==0||buffer[3]!==1)return finish(false);
          const relay=buffer.readUInt16BE(8);if(!relay)return finish(false);phase=2;
          sock=dgram.createSocket('udp4');sock.once('error',()=>finish(false));
          sock.on('message',(data,from)=>{
            if(from.address!=='127.0.0.1'||from.port!==relay||data.length<22||data[0]!==0||data[1]!==0||data[2]!==0||data[3]!==1)return;
            if(data[4]!==1||data[5]!==1||data[6]!==1||data[7]!==1||data.readUInt16BE(8)!==53)return;
            const d=data.subarray(10);if(d[0]===id[0]&&d[1]===id[1]&&(d[2]&0x80)!==0&&(d[3]&15)===0&&d.readUInt16BE(6)>0)finish(true);
          });
          sock.send(packet,relay,'127.0.0.1');
        }
      });
    }catch{finish(false);}
  });
}
module.exports={traceViaProxy,traceSystem,udpDNS,udpViaSocks,traceEgress,getViaProxy,TRACE,FALLBACKS};
