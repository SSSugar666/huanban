import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {platformPaths}=require('../src/platform.cjs');
try{
 const paths=platformPaths();
 const report={platform:process.platform,arch:process.arch,dataDirectory:paths.data,vaultBackend:process.platform==='darwin'?'macOS Keychain + AES-GCM':'Windows DPAPI'};
 if(process.platform==='darwin')Object.assign(report,{applications:require('../src/macos-discovery.cjs').discover(),desktopIntegrationReady:false});
 console.log(JSON.stringify(report,null,2));
}catch(error){console.error(JSON.stringify({ok:false,code:error.message}));process.exitCode=1}
