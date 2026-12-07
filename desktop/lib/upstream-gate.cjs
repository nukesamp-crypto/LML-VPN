'use strict';
// A loopback-only, byte-counting TCP gate from the Psiphon process to the
// Aether HTTP proxy. It never dials the requested target or logs destinations.
// Closing it closes existing streams; it has no alternate network route.
const net=require('node:net');
class UpstreamGate {
  constructor(targetPort){
    if(!Number.isInteger(targetPort)||targetPort<1||targetPort>65535)throw new Error('پورت مسیر اول نامعتبر است.');
    this.targetPort=targetPort;this.server=null;this.port=0;this.closed=false;this.startJob=null;this.stopJob=null;this.sockets=new Set();
    this.connections=0;this.uploadBytes=0;this.downloadBytes=0;
  }
  stats(){return {connections:this.connections,uploadBytes:this.uploadBytes,downloadBytes:this.downloadBytes};}
  track(socket){this.sockets.add(socket);socket.once('close',()=>this.sockets.delete(socket));socket.on('error',()=>socket.destroy());return socket;}
  start(){
    if(this.startJob||this.server||this.closed)return Promise.reject(new Error('گذرگاه زنجیره آماده نیست.'));
    const server=this.server=net.createServer(client=>{
      this.track(client);if(this.closed){client.destroy();return;}
      this.connections++;
      const upstream=this.track(net.createConnection({host:'127.0.0.1',port:this.targetPort}));
      client.on('data',chunk=>{this.uploadBytes+=chunk.length;});upstream.on('data',chunk=>{this.downloadBytes+=chunk.length;});
      client.once('close',()=>upstream.destroy());upstream.once('close',()=>client.destroy());
      client.pipe(upstream);upstream.pipe(client);
    });
    const job=new Promise((resolve,reject)=>{
      const failed=()=>{server.removeListener('listening',ready);reject(new Error('گذرگاه محلی زنجیره ساخته نشد.'));};
      const ready=()=>{server.removeListener('error',failed);server.on('error',()=>{});this.port=server.address().port;resolve(this.port);};
      server.once('error',failed);server.once('listening',ready);server.listen(0,'127.0.0.1');
    });
    this.startJob=job;return job;
  }
  stop(){
    if(this.stopJob)return this.stopJob;
    this.closed=true;
    const job=(async()=>{
      if(this.startJob)await this.startJob.catch(()=>{});
      for(const socket of this.sockets)socket.destroy();this.sockets.clear();
      const server=this.server;this.server=null;this.port=0;
      if(server)await new Promise(resolve=>{try{server.close(()=>resolve());}catch{resolve();}});
    })();this.stopJob=job;return job;
  }
}
module.exports={UpstreamGate};
