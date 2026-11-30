'use strict';
const fs=require('node:fs'),path=require('node:path');
class LocalGate {
  constructor(file,onChange=()=>{}){this.file=path.resolve(file);this.onChange=onChange;this.enabled=false;this.known=false;}
  async refresh(){
    let enabled=false,known=false;
    try{if(fs.lstatSync(this.file).isSymbolicLink())throw Error('REDIRECTED_SETTINGS');const value=JSON.parse(fs.readFileSync(this.file,'utf8'));known=value.format===1&&typeof value.enabled==='boolean';enabled=known&&value.enabled;}catch{}
    const changed=this.enabled!==enabled||this.known!==known;this.enabled=enabled;this.known=known;if(changed)this.onChange({enabled,known});return enabled;
  }
  invalidate(){const changed=this.enabled||this.known;this.enabled=false;this.known=false;if(changed)this.onChange({enabled:false,known:false});}
  async requireEnabled(){if(!await this.refresh())throw Error('FEATURE_DISABLED');}
  watch(){try{const watcher=fs.watch(path.dirname(this.file),(_event,name)=>{if(name==null||String(name)===path.basename(this.file)){this.invalidate();void this.refresh();}});watcher.on('error',()=>this.invalidate());return{close:()=>watcher.close()};}catch{return{close(){}};}}
}
module.exports={LocalGate};
