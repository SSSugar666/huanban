'use strict';
const crypto=require('node:crypto');
const {NativeRpc}=require('./rpc.cjs');
function nativeId(profile){const h=crypto.createHash('sha256').update(profile.userId+'\0'+profile.accountId).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
class NativeAccountSource {
  constructor({engine,home,vault,createRpc=()=>new NativeRpc(engine,home,{nativeAuthSourceOnly:true})}){Object.assign(this,{vault,createRpc});}
  async read({refresh=false}={}){
    const rpc=this.createRpc();
    try{
      await rpc.initialize();
      const status=await rpc.request('getAuthStatus',{includeToken:true,refreshToken:refresh});
      if(!status.authToken)throw Error('SIGN_IN_REQUIRED');
      const auth={tokens:{access_token:status.authToken,refresh_token:'managed-by-original-native-store'}};
      const profile=this.vault.identity(auth);
      return{id:nativeId(profile),kind:'native',profile,auth};
    }finally{await rpc.close();}
  }
  async remember(){
    const current=await this.read();
    return this.vault.locked(async()=>{
      const value=await this.vault.read();
      const existing=value.accounts.find(a=>a.profile.userId===current.profile.userId&&a.profile.accountId===current.profile.accountId);
      if(existing)return existing.id;
      if(value.accounts.length>=30)throw Error('ACCOUNT_LIMIT');
      // Only a reference and public profile are persisted. The original
      // credential file/keychain remains owned and refreshed by the native app.
      value.accounts.push({id:current.id,kind:'native',profile:current.profile});
      await this.vault.save(value);return current.id;
    });
  }
  async resolve(entry){
    const current=await this.read({refresh:true});
    if(current.profile.userId!==entry.profile.userId||current.profile.accountId!==entry.profile.accountId)throw Error('ORIGINAL_ACCOUNT_CHANGED');
    return{...entry,profile:current.profile,auth:current.auth};
  }
}
module.exports={NativeAccountSource,nativeId};
