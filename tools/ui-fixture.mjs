import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(repo, '.build', 'menu-fixture.html');
const ui = fs.readFileSync(path.join(repo, 'src/menu.js'), 'utf8');
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Account Menu UI fixture</title>
<style>body{margin:0;background:#eff5f8;font:13px 'Segoe UI',sans-serif;color:#36383e}.shell{margin:55px auto;width:330px}.label{font-size:11px;letter-spacing:2px;color:#77818f;margin:0 0 18px 12px}.menu{border:1px solid #dde1e5;border-radius:16px;padding:7px;background:white;box-shadow:0 10px 35px #26324816}.identity{padding:12px 12px 9px;display:flex;gap:10px;align-items:center}.avatar{border-radius:50%;width:30px;height:30px;display:grid;place-items:center;background:#da66a4;color:white;font-size:11px}.muted{font-size:11px;color:#989ca3;margin-top:3px}.native{display:block;width:100%;padding:9px 12px;border:0;text-align:left;background:none;font:inherit;color:inherit;border-radius:8px}.native:hover{background:#f1f3f5}.note{font-size:11px;color:#939aa4;line-height:1.6;margin:16px 12px}</style>
<main class="shell"><p class="label">CODEX ACCOUNT MENU · PREVIEW</p><div class="menu" role="menu"><header class="identity"><span class="avatar">AL</span><span>Alex Lin<div class="muted">Pro</div></span></header><button class="native" role="menuitem">显示智能伙伴</button><button class="native" role="menuitem">个性化</button><button class="native" role="menuitem">个人资料</button><button class="native" role="menuitem">设置</button><button class="native" role="menuitem">帮助</button><button class="native" role="menuitem">退出登录</button></div><p class="note">隔离界面测试 · 所有账号均为虚构示例<br>实际使用时只显示本机登录的账号</p></main>
<script>document.querySelector('.menu').hidden=true;globalThis.fixtureCalls=[];let listener,holdNextList;let data={connected:true,working:false,loginPending:false,uncertain:false,activeId:'11111111-1111-1111-1111-111111111111',accounts:[{id:'11111111-1111-1111-1111-111111111111',name:'Alex Lin',email:'alex@example.invalid'},{id:'22222222-2222-2222-2222-222222222222',name:'工作账号',email:'work@example.invalid'}]};globalThis.localAccountMenu={request:async(action,id)=>{fixtureCalls.push(action);if(action==='list'&&holdNextList){const snapshot=structuredClone(data),hold=holdNextList;holdNextList=null;await hold();return{ok:true,data:snapshot}}if(action==='switch'){await new Promise(r=>setTimeout(r,100));data.activeId=id;}return{ok:true,data:structuredClone(data)}},onChanged:fn=>listener=fn};</script>
<script>const fixtureSnapshot=new URL(location.href).searchParams.has('snapshot');if(fixtureSnapshot){localAccountMenu.getSnapshot=()=>structuredClone(data);document.querySelector('.menu').hidden=false;}</script>
<script>${ui}</script>
<script>if(fixtureSnapshot){document.body.dataset.firstMount=(document.querySelectorAll('[data-account-id]').length===2&&fixtureCalls.length===0)?'passed':'failed';document.querySelector('.menu').hidden=true;}</script>
<script>setTimeout(async()=>{
  const wait=()=>new Promise(r=>setTimeout(r,80));
  const show=async(value)=>{menu.hidden=!value;listener();window.dispatchEvent(new Event('focus'));await wait();};
  const check=(value,reason)=>{if(!value)throw Error(reason)};
  const outside=()=>[...document.querySelectorAll('[data-cam]')].some(n=>!n.closest('.menu'));
  const menu=document.querySelector('.menu');
  data.grouped=true;
  const originalRequest=localAccountMenu.request;
  localAccountMenu.request=async(...args)=>{const result=await originalRequest(...args);if(result.data?.grouped)result.data.accounts=result.data.accounts.map(account=>({...account,current:account.id===result.data.activeId}));return result;};
  data.accounts[0].usage={status:'ready',fiveHour:{remainingPercent:80,resetsAt:Math.floor(Date.now()/1000)+3600},weekly:{remainingPercent:65,resetsAt:Math.floor(Date.now()/1000)+86400}};
  data.accounts[1].usage={status:'ready',fiveHour:{remainingPercent:25,resetsAt:Math.floor(Date.now()/1000)+7200},weekly:{remainingPercent:42,resetsAt:Math.floor(Date.now()/1000)+172800}};
  try{
    check(!document.querySelector('[data-cam]'),'closed-menu');
    await show(true);
    let section=menu.querySelector('.cam-section'),rows=section?.querySelectorAll('[data-account-id]');
    check(rows?.length===2&&section.textContent.includes('添加账号'),'avatar-items');
    check(section.querySelectorAll('.cam-quota svg').length===4&&section.querySelector('.cam-quota').title.includes('80%')&&section.querySelectorAll('.cam-quota-grid')[1].querySelector('.cam-quota').title.includes('25%'),'separate-account-quotas');
    check(!section.textContent.includes('重置')&&!section.textContent.includes('读取中'),'minimal-quota-labels');
    check(menu.querySelector('.identity').hasAttribute('data-cam-native-header'),'native-header-grouped');
    check(!outside(),'outside-menu');
    rows[1].click();
    check(menu.textContent.includes('正在核验并切换账号')&&!outside(),'inline-switch-status');
    check(menu.querySelector('.cam-section')===section&&menu.querySelectorAll('[data-account-id]')[1]===rows[1],'working-keeps-section-and-clicked-row');
    check(section.getBoundingClientRect().height>0&&section.getAttribute('aria-busy')==='true','immediate-working-feedback');
    await wait();await wait();
    check(menu.querySelector('[aria-current=true]')?.dataset.accountId==='22222222-2222-2222-2222-222222222222','switch-selection');
    check(menu.querySelector('.cam-section')===section&&menu.querySelectorAll('[data-account-id]')[1]===rows[1],'confirmed-switch-keeps-row-nodes');
    const countBeforePush=fixtureCalls.length;
    listener({...structuredClone(data),accounts:data.accounts.map(account=>({...account,current:account.id===data.activeId}))});
    check(fixtureCalls.length===countBeforePush,'full-push-does-not-request-list-again');
    check(!menu.querySelector('.cam-check')&&!section.textContent.includes('✓'),'no-account-checkmark');
    const selected=menu.querySelector('[aria-current=true] .cam-name-text'),other=menu.querySelector('[data-account-id]:not([aria-current=true]) .cam-name-text');
    check(selected&&other&&getComputedStyle(selected).color!==getComputedStyle(other).color,'selected-name-green-only');
    check(getComputedStyle(menu.querySelector('[aria-current=true] .cam-email')).color===getComputedStyle(menu.querySelector('[data-account-id]:not([aria-current=true]) .cam-email')).color,'email-color-unchanged');
    check(Number(getComputedStyle(menu.querySelector('.cam-email')).opacity)>=.8,'email-readable-opacity');
    check(Number(getComputedStyle(menu.querySelector('.cam-quota-label')).opacity)>=.8,'quota-label-readable-opacity');
    check(Number(getComputedStyle(menu.querySelector('[aria-current=true]')).opacity)===1,'disabled-account-remains-readable');
    // The inactive row has a remove action; it must not shift its quota columns.
    data.accounts[0].name='long-account-name-without-spaces';data.accounts[0].plan='pro';
    data.accounts[1].name='demo-account-02';data.accounts[1].plan='plus';
    data.accounts[1].usage.weekly.remainingPercent=100;listener();await wait();
    for(const width of [230,280]){
      menu.style.width=width+'px';menu.style.boxSizing='border-box';await wait();
      const accountRows=[...menu.querySelectorAll('[data-account-id]')];
      const rects=accountRows.map(row=>row.getBoundingClientRect());
      const quotaRects=accountRows.map(row=>row.querySelector('.cam-quota-grid').getBoundingClientRect());
      check(Math.abs(quotaRects[0].x-quotaRects[1].x)<.5,'quota-columns-aligned-'+width);
      check(Math.abs(rects[0].height-rects[1].height)<.5,'account-row-heights-'+width);
      check(accountRows.every(row=>row.querySelector('.cam-name-text').getBoundingClientRect().right<=row.querySelector('.cam-quota-grid').getBoundingClientRect().left),'name-does-not-overlap-quota-'+width);
      check(menu.scrollWidth<=menu.clientWidth&&menu.querySelector('.cam-accounts').scrollWidth<=menu.querySelector('.cam-accounts').clientWidth,'no-horizontal-overflow-'+width);
      check(getComputedStyle(menu.querySelector('[aria-current=true]')).backgroundColor==='rgba(0, 0, 0, 0)','no-selected-card-background');
    }
    menu.style.width='230px';
    await show(false);
    check(!document.querySelector('[data-cam]'),'closed-after-switch');
    const saved=structuredClone(data);data.activeId=null;data.accounts=[];listener();await wait();
    check(!document.querySelector('[data-cam]'),'no-first-login-floating-entry');
    await show(true);
    check(menu.textContent.includes('添加账号')&&!outside(),'empty-avatar-menu');
    data=saved;data.loginPending=true;data.loginReady=true;data.loginOpenFailed=true;listener();await wait();
    const reopen=[...menu.querySelectorAll('button')].find(b=>b.textContent==='重新打开登录页');
    check(reopen&&menu.textContent.includes('浏览器未能打开'),'browser-retry-visible');reopen.click();await wait();
    check(fixtureCalls.includes('openLogin'),'browser-retry-action');
    data.loginPending=false;data.loginReady=false;data.loginOpenFailed=false;listener();await wait();
    let releaseOldList;holdNextList=()=>new Promise(r=>releaseOldList=r);listener();
    data.enabled=false;listener({enabled:false});
    check(!document.querySelector('[data-cam]'),'disable-hides-without-waiting-for-inventory');
    check(!menu.querySelector('.identity').hasAttribute('data-cam-native-header'),'disable-restores-native-header');
    releaseOldList();await wait();await wait();
    check(!document.querySelector('[data-cam]'),'stale-positive-cannot-restore-disabled-menu');
    data.enabled=true;listener();await wait();
    check(menu.querySelector('.cam-section')&&!outside(),'reinstalled-plugin-restores-menu');
    document.body.dataset.result='passed';
  }catch(error){document.body.dataset.result='failed';document.body.dataset.reason=error.message;}
},100);</script></html>`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(out);
