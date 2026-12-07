'use strict';
// Loopback-only HTTP proxy over the core's SOCKS5 listener. DNS names are sent
// to SOCKS rather than resolved on the host. This is a data bridge, not a
// fallback to a direct connection. No payload or destination is logged.
const net=require('node:net');
const http=require('node:http');
const {domainToASCII}=require('node:url');

function ipv6Bytes(host){
  let s=host.toLowerCase();
  if(s.includes('.')){
    const i=s.lastIndexOf(':'),v4=s.slice(i+1).split('.').map(Number);
    if(v4.length!==4||v4.some(n=>!Number.isInteger(n)||n<0||n>255))throw new Error('invalid IPv6');
    s=s.slice(0,i+1)+((v4[0]<<8)|v4[1]).toString(16)+':'+((v4[2]<<8)|v4[3]).toString(16);
  }
  const pieces=s.split('::');if(pieces.length>2)throw new Error('invalid IPv6');
  const left=pieces[0]?pieces[0].split(':'):[],right=pieces[1]?pieces[1].split(':'):[];
  const n=8-left.length-right.length;if((pieces.length===1&&n!==0)||(pieces.length===2&&n<1))throw new Error('invalid IPv6');
  const groups=[...left,...Array(n).fill('0'),...right];const bytes=Buffer.alloc(16);
  groups.forEach((x,i)=>{if(!/^[0-9a-f]{1,4}$/.test(x))throw new Error('invalid IPv6');bytes.writeUInt16BE(parseInt(x,16),i*2);});return bytes;
}
function socksAddress(host,port){
  host=String(host||'').replace(/^\[|\]$/g,'');
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('invalid port');
  if(/[\s\/@?#\\]/.test(host))throw new Error('invalid host');
  const family=net.isIP(host);let addr;
  if(family===4)addr=Buffer.from([1,...host.split('.').map(Number)]);
  else if(family===6)addr=Buffer.concat([Buffer.from([4]),ipv6Bytes(host)]);
  else {
    const ascii=domainToASCII(host);
    if(!ascii||ascii.length>253||ascii.includes('\0')||!ascii.split('.').every(x=>/^(?!-)[a-z0-9-]{1,63}(?<!-)$/i.test(x)))throw new Error('invalid host');
    const value=Buffer.from(ascii,'ascii');addr=Buffer.concat([Buffer.from([3,value.length]),value]);
  }
  const p=Buffer.alloc(2);p.writeUInt16BE(port);return Buffer.concat([Buffer.from([5,1,0]),addr,p]);
}
function socksConnect(socksPort,host,port,{timeout=10000}={}){
  let packet;try{packet=socksAddress(host,port);}catch(e){return Promise.reject(e);}
  return new Promise((resolve,reject)=>{
    const s=net.createConnection({host:'127.0.0.1',port:socksPort});let buffer=Buffer.alloc(0),phase=0,finished=false;
    const finish=(err)=>{
      if(finished)return;finished=true;clearTimeout(timer);s.removeListener('data',data);s.removeListener('error',fail);s.removeListener('close',closed);
      if(err){s.destroy();return reject(err);}s.pause();if(buffer.length)s.unshift(buffer);resolve(s);
    };
    const fail=()=>finish(new Error('SOCKS connection failed'));
    const closed=()=>finish(new Error('SOCKS connection closed'));
    const timer=setTimeout(()=>finish(new Error('SOCKS timeout')),timeout);timer.unref?.();
    const data=chunk=>{
      buffer=Buffer.concat([buffer,chunk]);if(buffer.length>65536)return fail();
      if(phase===0&&buffer.length>=2){
        if(buffer[0]!==5||buffer[1]!==0)return fail();buffer=buffer.subarray(2);phase=1;s.write(packet);
      }
      if(phase===1&&buffer.length>=4){
        if(buffer[0]!==5||buffer[1]!==0||buffer[2]!==0)return fail();
        const type=buffer[3];let n=type===1?10:type===4?22:type===3?(buffer.length>=5?7+buffer[4]:0):0;
        if(!n&&type!==3)return fail();if(!n||buffer.length<n)return;
        buffer=buffer.subarray(n);finish();
      }
    };
    s.once('error',fail);s.once('close',closed);s.on('data',data);s.once('connect',()=>s.write(Buffer.from([5,1,0])));
  });
}
function authority(value,defaultPort){
  if(typeof value!=='string'||!value||/[\r\n]/.test(value))throw new Error('invalid authority');
  const u=new URL('http://'+value);
  if(u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error('invalid authority');
  const host=u.hostname.replace(/^\[|\]$/g,''),port=u.port?Number(u.port):defaultPort;socksAddress(host,port);return {host,port};
}
class HttpSocksBridge {
  constructor({socksPort,httpPort}){
    this.socksPort=socksPort;this.httpPort=httpPort;this.server=null;this.sockets=new Set();this.tx=0;this.rx=0;this.closed=false;
  }
  track(socket){this.sockets.add(socket);socket.once('close',()=>this.sockets.delete(socket));socket.on('error',()=>{});return socket;}
  totals(){return {uploadBytes:this.tx,downloadBytes:this.rx};}
  async start(){
    if(this.server)throw new Error('bridge already started');
    const server=this.server=http.createServer((req,res)=>void this.request(req,res));
    server.maxConnections=512;server.headersTimeout=15000;server.requestTimeout=0;
    server.on('connection',s=>this.track(s));server.on('connect',(req,client,head)=>void this.connect(req,client,head));
    server.on('clientError',(_err,s)=>{try{s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');}catch{}});
    await new Promise((resolve,reject)=>{
      const bad=e=>{server.removeListener('listening',good);reject(e);};const good=()=>{server.removeListener('error',bad);resolve();};
      server.once('error',bad);server.once('listening',good);server.listen(this.httpPort,'127.0.0.1');
    });
    server.on('error',()=>{});this.httpPort=server.address().port;return this.httpPort;
  }
  async connect(req,client,head){
    client.pause();let up;
    try{
      if(this.closed)throw new Error('closed');const {host,port}=authority(req.url,443);
      up=this.track(await socksConnect(this.socksPort,host,port));if(this.closed||client.destroyed){up.destroy();return;}
      client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: LML\r\n\r\n');
      if(head?.length){this.tx+=head.length;up.write(head);}
      client.on('data',b=>{this.tx+=b.length;});up.on('data',b=>{this.rx+=b.length;});
      client.pipe(up);up.pipe(client);up.resume();client.resume();
    }catch{if(up)up.destroy();if(!client.destroyed)client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');}
  }
  async request(req,res){
    req.pause();let up,forward;
    try{
      if(this.closed)throw new Error('closed');const u=new URL(req.url);
      if(u.protocol!=='http:'||u.username||u.password)throw new Error('unsupported request');
      const host=u.hostname.replace(/^\[|\]$/g,''),port=u.port?Number(u.port):80;socksAddress(host,port);
      up=this.track(await socksConnect(this.socksPort,host,port));if(this.closed||req.destroyed){up.destroy();return;}
      const headers={...req.headers};for(const k of ['proxy-authorization','proxy-connection','connection','keep-alive','transfer-encoding','upgrade','te','trailer'])delete headers[k];
      headers.host=u.host;headers.connection='close';
      const agent=new http.Agent({keepAlive:false});agent.createConnection=()=>up;
      forward=http.request({hostname:host,port,path:u.pathname+u.search,method:req.method,headers,agent},reply=>{
        res.writeHead(reply.statusCode||502,reply.headers);reply.on('data',b=>{this.rx+=b.length;});reply.pipe(res);
      });
      forward.on('error',()=>{if(!res.headersSent)res.writeHead(502,{'connection':'close'});res.end();});
      req.on('data',b=>{this.tx+=b.length;});req.on('error',()=>forward.destroy());req.pipe(forward);up.resume();req.resume();
    }catch{if(up)up.destroy();if(forward)forward.destroy();if(!res.headersSent)res.writeHead(502,{'connection':'close'});res.end();}
  }
  async stop(){
    if(this.closed)return;this.closed=true;for(const s of this.sockets)s.destroy();this.sockets.clear();
    const server=this.server;this.server=null;if(server)await new Promise(resolve=>{try{server.close(()=>resolve());}catch{resolve();}});
  }
}
module.exports={HttpSocksBridge,socksConnect,socksAddress,ipv6Bytes,authority};
