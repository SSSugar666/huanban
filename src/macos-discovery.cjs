'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
function discover({platform=process.platform,home=os.homedir(),candidates,run=execFileSync}={}){
  if(platform!=='darwin')throw Error('MACOS_REQUIRED');
  const apps=candidates||['/Applications',path.join(home,'Applications')].flatMap(base=>['Codex.app','ChatGPT.app'].map(name=>path.join(base,name)));
  return apps.filter(app=>fs.existsSync(path.join(app,'Contents','Info.plist'))).map(app=>{
    const base=path.resolve(app),plist=path.join(base,'Contents','Info.plist');
    const info=JSON.parse(run('/usr/bin/plutil',['-convert','json','-o','-',plist],{encoding:'utf8',timeout:3000,maxBuffer:1024*1024}));
    const name=info.CFBundleExecutable;
    if(typeof name!=='string'||!name||name==='.'||name==='..'||/[\\/]/.test(name))throw Error('INVALID_BUNDLE_EXECUTABLE');
    const appExe=path.join(base,'Contents','MacOS',name),engine=path.join(base,'Contents','Resources','codex');
    const regular=file=>{try{return fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink()}catch{return false}};
    let signatureValid=false;
    try{run('/usr/bin/codesign',['--verify','--deep','--strict',base],{stdio:'ignore',timeout:5000});signatureValid=true}catch{}
    return{bundle:base,bundleId:info.CFBundleIdentifier||null,version:info.CFBundleShortVersionString||null,
      appExecutablePresent:regular(appExe),enginePresent:regular(engine),signatureValid,
      vendorVerified:false,runtimeReady:false,reason:'MACOS_DESKTOP_ADAPTER_IN_DEVELOPMENT'};
  });
}
module.exports={discover};
