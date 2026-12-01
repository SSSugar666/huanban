(() => {
  'use strict';
  if (globalThis.__localAccountMenuInstalled || !globalThis.localAccountMenu) return;
  globalThis.__localAccountMenuInstalled = true;
  const api = globalThis.localAccountMenu;
  api.report?.('renderer_ready');
  let reportedMenu = false;
  let stateEpoch = 0;
  let menuEpoch = 0;
  let readQueued=false;
  let state = api.getSnapshot?.() ?? { accounts: [], connected: false, enabled: false },
    loading = false,
    message = '',
    lastRead = api.getSnapshot?.() ? Date.now() : 0,
    signature = '',
    menuRoot = null;
  const style = document.createElement('style');
  style.textContent = `
  [data-cam]{font:inherit;color:inherit;box-sizing:border-box}
  .cam-section{width:100%;min-width:0;padding:3px 0;margin:0 0 4px;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}
  .cam-row{width:100%;display:flex;align-items:center;gap:8px;background:transparent;color:inherit;border:0;border-radius:var(--radius-sm,6px);padding:7px 10px;text-align:left;cursor:pointer;font:inherit;line-height:1.35}
  .cam-row:not(:disabled):hover,.cam-row:focus-visible{background:color-mix(in srgb,currentColor 5%,transparent);outline:none}
  .cam-row:disabled{opacity:1;cursor:default}.cam-avatar{display:grid;place-items:center;flex:0 0 22px;width:22px;height:22px;border-radius:50%;background:var(--cam-avatar-background,#da66a4);color:white;font-size:9px;font-weight:500}
  .cam-row[aria-current=true]{opacity:1}.cam-accounts{max-height:240px;overflow-y:auto;overflow-x:hidden}.cam-account-wrap{position:relative;padding-right:14px}.cam-forget{position:absolute;right:0;top:50%;transform:translateY(-50%);width:14px;height:24px;border:0;background:none;color:inherit;opacity:0;cursor:pointer;padding:0;font:inherit}.cam-account-wrap:hover .cam-forget,.cam-forget:focus-visible{opacity:.6}.cam-account-wrap .cam-row{min-width:0;padding:8px 4px 8px 10px}
  .cam-lines{min-width:0;flex:1}.cam-name{display:flex;align-items:baseline;gap:4px;min-width:0;white-space:nowrap}.cam-name-text,.cam-email{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cam-name-text{min-width:0;font-weight:500}.cam-email{font-size:.9em;opacity:.82;margin-top:2px}.cam-row[aria-current=true] .cam-name-text{color:var(--color-text-success,#16834a)}.cam-add{font-size:18px;width:22px;text-align:center;font-weight:300}
  .cam-status{font-size:11px;line-height:1.5;padding:5px 12px;max-width:300px;white-space:normal;opacity:.9}.cam-uncertain{color:#b66a18}
  .cam-status[role=status]{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%)}.cam-section[aria-busy=true] .cam-row{cursor:progress}
  [data-cam-native-header]{display:none!important}.cam-quota-grid{display:flex;align-items:center;gap:6px;flex:0 0 58px;width:58px}.cam-quota{display:flex;flex-direction:column;align-items:center;gap:2px;line-height:1}.cam-quota svg{width:26px;height:26px;display:block}.cam-quota-track{stroke:currentColor;opacity:.15}.cam-quota-value{stroke:currentColor;opacity:.75;stroke-linecap:round}.cam-quota text{fill:currentColor;font:500 10px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central}.cam-quota-label{font-size:9px;opacity:.85}.cam-plan{flex:none;font-size:.75em;opacity:.8}.cam-save-current{font-size:.8em;padding-left:40px;opacity:.85}
  `;
  document.head.append(style);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.dataset.cam = '';
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  async function read(force = false) {
    if(loading){if(force)readQueued=true;return;}
    if(!force&&Date.now()-lastRead<1200)return;
    loading = true;
    const epoch = stateEpoch;
    try {
      const r = await api.request('list');
      if (r.ok && epoch === stateEpoch) {
        state = r.data;
        if(['本机连接已恢复，请核实当前账号后再操作。','本机连接暂时不可用，请稍后再试。','账号菜单暂时无法连接。'].includes(message)&&state.connected&&!state.uncertain)message='';
        lastRead = Date.now();
      } else if (!r.ok && epoch === stateEpoch) message = r.message;
    } catch {
      if (epoch === stateEpoch) {
        state = { ...state, enabled: false };
        message = '账号菜单暂时无法连接。';
      }
    } finally {
      loading = false;
      if (epoch === stateEpoch) lastRead = Date.now();
      signature = '';
      render();
      if(readQueued){readQueued=false;void read(true);}
    }
  }
  async function action(name, id) {
    if (state.working || state.loginPending || state.uncertain) {
      if (!['cancel', 'openLogin', 'reconcile'].includes(name)) return;
    }
    if (name === 'switch') state.working = true;
    message = '';
    const actionMenuEpoch = menuEpoch;
    render();
    try {
      const r = await api.request(name, id);
      if (actionMenuEpoch !== menuEpoch) return;
      message = r.ok
        ? name === 'add'
          ? '账号已添加'
          : ''
        : r.code === 'LOGIN_CANCELLED' ? '' : r.message;
    } catch {
      if (actionMenuEpoch === menuEpoch) message = '连接中断，请核实当前账号后再操作。';
    } finally {
      state.working = false;
      await read(true);
      signature = '';
      render();
    }
  }
  function button(text, onClick, disabled = false) {
    const b = el('button', 'cam-row');
    b.camClick = onClick;
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.disabled = disabled;
    if (text) b.textContent = text;
    for (const event of ['pointerdown', 'pointerup', 'mousedown', 'mouseup'])
      b.addEventListener(event, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.camClick(b);
    });
    return b;
  }
  function section() {
    const root = el('div', 'cam-section');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', '本机账号');
    root.setAttribute('aria-busy', String(!!state.working));
    const list = el('div', 'cam-accounts');
    root.append(list);
    const blocked = state.working || state.loginPending || state.uncertain;
    for (const account of state.accounts) {
      const current = state.grouped ? account.current === true : account.id === state.activeId;
      const b = button(
        '',
        () => account.needsLogin?action('add'):action('switch', account.id),
        blocked || current || !state.connected,
      );
      b.dataset.accountId = account.id;
      b.title = [account.name, account.email, account.plan].filter(Boolean).join('\n');
      b.setAttribute('aria-label', `切换到 ${account.email}`);
      const avatar = el('span', 'cam-avatar', account.name.slice(0, 2).toUpperCase());
      const lines = el('span', 'cam-lines');
      const name = el('div', 'cam-name');
      name.append(el('span','cam-name-text',account.name));
      if(account.needsLogin)name.append(el('span','cam-plan','需登录'));
      lines.append(name, el('div', 'cam-email', account.email || (current ? '当前账号' : '')));
      const quota = el('div', 'cam-quota-grid');
      for (const [label, key] of [['5h', 'fiveHour'], ['每周', 'weekly']]) {
        const value = account.usage?.[key];
        const cell = el('div', 'cam-quota');
        const remaining=value?Math.max(0,Math.min(100,value.remainingPercent)):null;
        const reset=value?.resetsAt?`，重置 ${new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value.resetsAt*1000))}`:'';
        const unavailable=account.usage?.status==='loading'?'正在读取额度':account.usage?.status==='ready'?`当前账号未提供${label}额度`:'额度暂不可用，稍后自动重试';
        const updated=account.usage?.fetchedAt?`，更新于 ${new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(account.usage.fetchedAt))}`:'';
        cell.title=`${label}：${remaining===null?unavailable:`剩余 ${remaining}%`}${reset}${updated}`;
        cell.setAttribute('aria-label',cell.title);
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 28 28');svg.setAttribute('aria-hidden','true');
        for(const [cls,offset] of [['cam-quota-track',0],['cam-quota-value',remaining===null?100:100-remaining]]){
          const ring=document.createElementNS('http://www.w3.org/2000/svg','circle');ring.setAttribute('cx','14');ring.setAttribute('cy','14');ring.setAttribute('r','11');ring.setAttribute('fill','none');ring.setAttribute('stroke-width','2');ring.setAttribute('class',cls);ring.setAttribute('pathLength','100');ring.setAttribute('stroke-dasharray','100');ring.setAttribute('stroke-dashoffset',String(offset));ring.setAttribute('transform','rotate(-90 14 14)');svg.append(ring);
        }
        const number=document.createElementNS('http://www.w3.org/2000/svg','text');number.setAttribute('x','14');number.setAttribute('y','14');number.textContent=remaining===null?'—':String(remaining);svg.append(number);
        cell.append(svg,el('span','cam-quota-label',label));
        quota.append(cell);
      }
      b.append(avatar, lines, quota);
      if (current) {
        b.setAttribute('aria-current', 'true');
      }
      const wrap = el('div', 'cam-account-wrap');
      wrap.dataset.camKey = account.id;
      wrap.append(b);
      list.append(wrap);
      if (current && account.id === '@native') {
        const save = button('保存当前账号以便切回', () => action('add'), blocked);
        save.classList.add('cam-save-current');list.append(save);
      }
      if (!current) {
        let armed = false;
        const forget = button(
          '×',
          (currentButton) => {
            if (!armed) {
              armed = true;
              currentButton.textContent = '✓';
              currentButton.title = '再次点击，从本机列表移除此账号';
              return;
            }
            void action('forget', account.id);
          },
          blocked,
        );
        forget.className = 'cam-forget';
        forget.setAttribute('aria-label', `移除 ${account.email}`);
        forget.title = '从本机移除（不会撤销其他设备登录）';
        wrap.append(forget);
      }
    }
    const add = button(
      '',
      () => action('add'),
      state.working || state.loginPending || state.uncertain,
    );
    add.append(el('span', 'cam-add', '＋'), el('span', '', state.working ? '正在切换…' : '添加账号'));
    root.append(add);
    if (state.loginPending) {
      root.append(el('div', 'cam-status', state.loginOpenFailed ? '浏览器未能打开，请重试打开登录页。' : state.loginReady === false ? '正在准备官方登录页…' : '请在浏览器中完成官方登录，当前账号保持不变。'));
      if (state.loginReady) root.append(button('重新打开登录页', () => action('openLogin')));
      root.append(button('取消添加', () => action('cancel')));
    }
    if (state.working) {
      const status = el('div', 'cam-status', '正在核验并切换账号…');
      status.setAttribute('role', 'status');
      root.append(status);
    }
    if (state.uncertain)
      root.append(button('核实当前账号', () => action('reconcile'), state.working));
    if (!state.connected) root.append(el('div', 'cam-status', '正在等待本机 Codex 连接…'));
    if (message) root.append(el('div', 'cam-status', message));
    return root;
  }
  // Keep rows, focus and pointer targets alive while status/quota text changes.
  // Handlers are replaced with the latest closure without accumulating listeners.
  function patch(existing, next) {
    if (existing.nodeType !== next.nodeType || existing.nodeName !== next.nodeName) {
      existing.replaceWith(next); return next;
    }
    if (next.nodeType !== 1) {
      if (existing.nodeValue !== next.nodeValue) existing.nodeValue = next.nodeValue;
      return existing;
    }
    for (const attr of [...existing.attributes])
      if (!next.hasAttribute(attr.name)) existing.removeAttribute(attr.name);
    for (const attr of next.attributes)
      if (existing.getAttribute(attr.name) !== attr.value) existing.setAttribute(attr.name, attr.value);
    if (next.camClick) existing.camClick = next.camClick;
    let cursor = existing.firstChild;
    for (const child of [...next.childNodes]) {
      const key = child.nodeType === 1 ? child.dataset?.camKey : null;
      let match = key ? [...existing.children].find(n => n.dataset.camKey === key) : cursor;
      if (!key && match?.nodeType === 1 && match.dataset?.camKey) match = null;
      if (match) {
        if (match !== cursor) existing.insertBefore(match, cursor);
        const result = patch(match, child);
        cursor = result.nextSibling;
      } else existing.insertBefore(child, cursor);
    }
    while (cursor) { const after = cursor.nextSibling; cursor.remove(); cursor = after; }
    return existing;
  }
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      render();
    });
  }
  function findMenu() {
    // The avatar popup is small; avoid walking every conversation button on
    // each unrelated application mutation while it is open.
    const scope = menuRoot?.isConnected && menuRoot.getClientRects().length ? menuRoot : document;
    const candidates = [...scope.querySelectorAll('[role="menuitem"],button')].filter(
      (n) =>
        !n.hasAttribute('data-cam') &&
        /^(退出登录|Log out|Sign out)$/i.test(n.textContent?.trim() ?? '') &&
        n.getClientRects().length,
    );
    for (const n of candidates) {
      const p = n.closest('[role="menu"]') ?? n.closest('[data-state="open"]');
      if (p && p.getClientRects().length) return p;
    }
    return null;
  }
  function render() {
    const target = findMenu();
    if (target && state.enabled !== false) {
      const next = JSON.stringify({
        accounts: state.accounts,
        active: state.activeId,
        working: state.working,
        pending: state.loginPending,
        loginReady: state.loginReady,
        loginOpenFailed: state.loginOpenFailed,
        uncertain: state.uncertain,
        connected: state.connected,
        grouped: state.grouped,
        message,
      });
      if (menuRoot !== target || signature !== next) {
        if (state.grouped) {
          const native = [...target.querySelectorAll('button,[role="menuitem"],header')].find(n => !n.hasAttribute('data-cam') && /(?:Pro|Plus|Free|Team|Business|Enterprise|Go)\s*$/i.test(n.textContent?.trim() || '') && !n.querySelector('[role="menuitem"]'));
          if (native) native.setAttribute('data-cam-native-header', '');
        }
        const s = section();
        const first = target.querySelector('[role="menuitem"]');
        const fontSource=[...target.querySelectorAll('[role="menuitem"],button')].find(n=>!n.hasAttribute('data-cam')&&!n.hasAttribute('data-cam-native-header'));
        if(fontSource){const computed=getComputedStyle(fontSource);s.style.font=computed.font;s.style.color=computed.color;}
        const existing = target.querySelector('.cam-section');
        if (existing) patch(existing, s);
        else if (first) first.before(s);
        else target.prepend(s);
        menuRoot = target;
        signature = next;
        if (!reportedMenu && s.isConnected) {
          reportedMenu = true;
          api.report?.('avatar_controls_mounted');
        }
      }
      void read();
    } else {
      if (menuRoot) { menuEpoch++; message = ''; }
      menuRoot?.querySelector('.cam-section')?.remove();
      menuRoot?.querySelectorAll('[data-cam-native-header]').forEach(n => n.removeAttribute('data-cam-native-header'));
      menuRoot = null;
      signature = '';
      if (target) void read();
    }
  }
  new MutationObserver((records) => {
    if (
      records.some(
        (r) =>
          (r.type === 'attributes' && !r.target.hasAttribute('data-cam')) ||
          ![...r.addedNodes, ...r.removedNodes].every(
            (n) => n.nodeType !== 1 || n.hasAttribute?.('data-cam'),
          ),
      )
    )
      schedule();
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-state', 'hidden', 'style', 'aria-hidden'],
  });
  api.onChanged((snapshot) => {
    if (snapshot?.enabled === false) {
      stateEpoch++;
      state = { ...state, enabled: false };
      signature = '';
      lastRead = 0;
      render();
      return;
    }
    if (Array.isArray(snapshot?.accounts)) {
      stateEpoch++;
      state = snapshot;
      lastRead = Date.now();
      signature = '';
      render();
      return;
    }
    void read(true);
  });
  window.addEventListener('focus', () => void read());
  // A stationary open menu receives no DOM/focus events; refresh it explicitly.
  const refreshTimer=setInterval(()=>{if(menuRoot?.isConnected&&menuRoot.getClientRects().length&&state.enabled!==false)void read(true);},15000);
  window.addEventListener('pagehide',()=>clearInterval(refreshTimer),{once:true});
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !document.activeElement?.hasAttribute('data-cam') ||
        !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
      )
        return;
      const menu = document.activeElement.closest('[role=menu]');
      if (!menu) return;
      const items = [...menu.querySelectorAll('[role=menuitem]')].filter(
        (n) => !n.disabled && n.getClientRects().length,
      );
      const at = items.indexOf(document.activeElement);
      const index =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      e.preventDefault();
      e.stopPropagation();
      items[index]?.focus();
    },
    true,
  );
  if (!api.getSnapshot?.()) void read(true);
  render();
})();
