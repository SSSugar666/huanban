'use strict';
const path=require('node:path'),os=require('node:os');
function platformPaths({platform=process.platform,env=process.env,home=os.homedir()}={}){
  if(platform==='win32'){
    if(!env.LOCALAPPDATA)throw Error('LOCAL_APP_DATA_REQUIRED');
    return{data:path.join(env.LOCALAPPDATA,'CodexAccountMenu'),vault:'accounts.dpapi',vaultHelper:'VaultCrypt.exe'};
  }
  if(platform==='darwin')return{data:path.join(home,'Library','Application Support','Huanban'),vault:'accounts.sealed',vaultHelper:'VaultCrypt'};
  throw Error('PLATFORM_NOT_IMPLEMENTED');
}
module.exports={platformPaths};
