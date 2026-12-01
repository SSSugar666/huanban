'use strict';
const fs=require('node:fs'),path=require('node:path');
const {NativeRpc}=require('./rpc.cjs');
const {execFile}=require('node:child_process');
async function checkCompatibility(engine,parent,{createRpc=(home)=>new NativeRpc(engine,home)}={}){
  fs.mkdirSync(parent,{recursive:true});const home=fs.mkdtempSync(path.join(parent,'compat-'));
  let stage='prepare';
  try{
    fs.writeFileSync(path.join(home,'config.toml'),'chatgpt_base_url="http://127.0.0.1:9"\nanalytics.enabled=false\n');
    const rpc=createRpc(home);
    try{
      stage='initialize';await rpc.initialize();
      stage='loaded-threads';
      if(!Array.isArray((await rpc.request('thread/loaded/list',{})).data))throw Error('CONTRACT');
      for(const name of ['a','b']){
        const claims={sub:'compat-'+name,email:name+'@example.invalid',exp:9999999999,'https://api.openai.com/auth':{chatgpt_user_id:'compat-'+name,chatgpt_account_id:'compat-'+name}};
        const token='e30.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.synthetic-invalid-signature';
        stage='external-login';const result=await rpc.request('account/login/start',{type:'chatgptAuthTokens',accessToken:token,chatgptAccountId:'compat-'+name,chatgptPlanType:'plus'});
        stage='identity-read';
        if(result.type!=='chatgptAuthTokens'||(await rpc.request('getAuthStatus',{includeToken:true,refreshToken:false})).authToken!==token)throw Error('CONTRACT');
      }
      // Metadata reads may require a real service identity. Inspect the exact
      // installed protocol schema instead of making provider calls with fake
      // credentials or declaring an auth rejection to be incompatibility.
      stage='protocol-schema';const output=path.join(home,'schema');
      const env={...process.env,CODEX_HOME:home,CODEX_SQLITE_HOME:home};
      for(const key of ['OPENAI_API_KEY','CODEX_API_KEY','CODEX_ACCESS_TOKEN','CODEX_CLI_PATH','CAM_RUNTIME_PLAN'])delete env[key];
      await new Promise((resolve,reject)=>execFile(engine,['app-server','generate-json-schema','--experimental','--out',output],{env,windowsHide:true,timeout:15000,maxBuffer:1024*1024},error=>error?reject(error):resolve()));
      const schema=JSON.stringify(JSON.parse(fs.readFileSync(path.join(output,'ClientRequest.json'),'utf8')));
      for(const method of ['account/read','account/rateLimits/read','account/login/start','thread/loaded/list','thread/read','thread/unsubscribe','turn/interrupt'])if(!schema.includes(JSON.stringify(method)))throw Error('CONTRACT');
      if(fs.existsSync(path.join(home,'auth.json')))throw Error('UNEXPECTED_PERSISTENCE');
      return{ok:true,isolated:true,externalTokens:true};
    }finally{await rpc.close();}
  }catch{const error=Error('CODEX_VERSION_INCOMPATIBLE');error.checkStage=stage;throw error;}
  finally{if(path.dirname(home)!==path.resolve(parent)||!path.basename(home).startsWith('compat-'))throw Error('COMPATIBILITY_BOUNDARY');fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
}
module.exports={checkCompatibility};
