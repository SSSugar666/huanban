'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
function host(action,input,{root=path.resolve(__dirname,'..'),spawnProcess=spawn}={}){
  if(!['inspect-process','inventory','verify-listener','activate','quit'].includes(action))return Promise.reject(Error('INVALID_MAC_HOST_ACTION'));
  return new Promise((resolve,reject)=>{
    const child=spawnProcess(path.join(root,'bin','RuntimeHost'),[action],{stdio:['pipe','pipe','ignore']});
    let output='',bytes=0,done=false;
    const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value)};
    const timer=setTimeout(()=>{child.kill();finish(Error('MAC_HOST_TIMEOUT'))},5000);
    child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>65536){child.kill();finish(Error('MAC_HOST_OUTPUT_LIMIT'));return}output+=chunk});
    child.stdin.on('error',()=>{});
    child.once('error',()=>finish(Error('MAC_HOST_UNAVAILABLE')));
    child.once('close',code=>{if(code!==0)return finish(Error('MAC_HOST_REJECTED'));try{finish(null,JSON.parse(output))}catch{finish(Error('MAC_HOST_UNREADABLE'))}});
    child.stdin.end(JSON.stringify(input));
  });
}
module.exports={host};
