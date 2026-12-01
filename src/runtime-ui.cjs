'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const messages = {
  TASK_RUNNING: '请等所有任务完成后再切换账号。',
  BUSY_UNKNOWN: '暂时无法确认任务状态，未切换账号。',
  TURN_INTERRUPT_FAILED: '旧任务未能停止，请重试切换。',
  TURN_INTERRUPT_PENDING: '已请求停止旧任务，尚未确认结束，请再点一次账号。',
  SWITCH_BUSY: '正在处理账号，请稍候。',
  LOGIN_PENDING: '请先完成或取消正在添加的账号。',
  PLUGIN_DISABLED: '账号菜单插件已停用或暂时无法核实。',
  FEATURE_DISABLED:'账号菜单已停用，可重新运行安装程序启用。',
  ORIGINAL_ACCOUNT_CHANGED:'原生登录来源已变更，请通过添加账号重新登录此账号。',
  ORIGINAL_ACCOUNT_UNAVAILABLE:'原生登录来源暂不可用，请通过添加账号重新登录。',
  LOGIN_CANCELLED: '已取消添加账号。',
  SWITCH_UNCONFIRMED: '当前身份尚未核实，请先核实当前账号。',
  ACTIVE_ACCOUNT: '请先切换到其他账号，再移除此账号。',
  SIGN_IN_REQUIRED: '此账号需要重新登录。',
  LOGIN_TIMEOUT: '登录已超时，请重新添加。',
  BROWSER_OPEN_FAILED: '浏览器未能打开，请点击重新打开登录页。',
  THREADS_STILL_LOADED: '仍有会话占用连接，请关闭其他会话后再试。',
  IDENTITY_UNKNOWN: '当前登录不在已保存的账号中，请通过添加账号保存。',
};
function publicFailure(error) {
  const code = Object.hasOwn(messages, error?.message) ? error.message : 'OPERATION_FAILED';
  return { ok: false, code, message: messages[code] ?? '操作未完成，请检查连接或重新登录。' };
}
class CdpConnection extends EventEmitter {
  constructor(url) {
    super();
    this.next = 0;
    this.pending = new Map();
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'ws:' ||
      parsed.hostname !== '127.0.0.1' ||
      parsed.username ||
      parsed.password ||
      parsed.hash
    )
      throw Error('INVALID_DEBUG_ENDPOINT');
    this.ws = new WebSocket(url);
    this.opened = new Promise((resolve, reject) => {
      this.openTimer = setTimeout(() => {
        reject(Error('DEBUG_CONNECTION_TIMEOUT'));
        this.close();
      }, 8000);
      this.openTimer.unref();
      this.ws.onopen = () => {
        clearTimeout(this.openTimer);
        resolve();
      };
      this.ws.onerror = () => {
        clearTimeout(this.openTimer);
        reject(Error('DEBUG_CONNECTION_FAILED'));
      };
    });
    this.ws.onmessage = ({ data }) => {
      let value;
      try {
        value = JSON.parse(data);
      } catch {
        return;
      }
      if (value.method) {
        this.emit(value.method, value.params);
        return;
      }
      const pending = this.pending.get(value.id);
      if (pending) {
        this.pending.delete(value.id);
        clearTimeout(pending.timer);
        value.error
          ? pending.reject(Error('DEBUG_REQUEST_REJECTED'))
          : pending.resolve(value.result);
      }
    };
    this.ws.onclose = () => {
      clearTimeout(this.openTimer);
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(Error('DEBUG_CONNECTION_CLOSED'));
      }
      this.pending.clear();
      this.emit('closed');
    };
  }
  async call(method, params = {}) {
    await this.opened;
    if (this.ws.readyState !== WebSocket.OPEN) throw Error('DEBUG_CONNECTION_CLOSED');
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('DEBUG_TIMEOUT'));
      }, 8000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}
function verifyListener(port, pid, appExe, created) {
  if(process.platform==='darwin'){
    if(!Number.isInteger(port)||port<1024||port>65535||!Number.isInteger(pid)||pid<=0||typeof created!=='string')return Promise.reject(Error('INVALID_GUI_IDENTITY'));
    return require('./macos-process.cjs').host('verify-listener',{port,pid,appExe,created});
  }
  // Bound values are numeric; no user-supplied source text is interpolated into
  // PowerShell. The expected executable arrives through stdin as JSON.
  return new Promise((resolve, reject) => {
    if (
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      !Number.isInteger(pid) ||
      pid <= 0
    )
      return reject(Error('INVALID_GUI_IDENTITY'));
    const source = `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$c=@(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction Stop);$w=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}';if($c.Count -ne 1 -or $c[0].LocalAddress -ne '127.0.0.1' -or $c[0].OwningProcess -ne ${pid} -or $w.ExecutablePath -ne $p.appExe -or ($p.created -and $w.CreationDate.ToUniversalTime().ToString('o') -ne $p.created)){exit 1}`;
    const helper = path.join(__dirname, '..', 'bin', 'ListenerIdentity.exe');
    const nativeHelper = fs.existsSync(helper);
    const check = spawn(
      nativeHelper ? helper : 'powershell.exe',
      nativeHelper ? [] : [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(source, 'utf16le').toString('base64'),
      ],
      {
        env: {
          ...process.env,
          PSModulePath: path.join(
            process.env.WINDIR,
            'System32',
            'WindowsPowerShell',
            'v1.0',
            'Modules',
          ),
        },
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'ignore'],
      },
    );
    const timer = setTimeout(() => {
      check.kill();
      reject(Error('LISTENER_IDENTITY_TIMEOUT'));
    }, 8000);
    check.stdin.on('error', () => {});
    check.stdin.end(JSON.stringify({ port, pid, appExe, created }));
    check.once('error', () => {
      clearTimeout(timer);
      reject(Error('LISTENER_IDENTITY_UNKNOWN'));
    });
    check.once('exit', (code) => {
      clearTimeout(timer);
      code === 0 ? resolve() : reject(Error('LISTENER_IDENTITY_MISMATCH'));
    });
  });
}
function bridgeScript(binding, receiver, snapshot) {
  return `(()=>{
    if(window!==window.top||location.protocol!=='app:'||location.host!=='-')return;
    const key=Symbol.for('codex-account-menu:runtime-ui:v1');
    const state=globalThis[key]||(globalThis[key]={pending:new Map(),listeners:new Set()});
    for(const p of state.pending.values()){clearTimeout(p.timer);p.resolve({ok:false,message:'本机连接已恢复，请核实当前账号后再操作。'})}
    state.pending.clear();
    if(state.receiver&&state.receiver!==${JSON.stringify(receiver)})delete globalThis[state.receiver];
    state.receiver=${JSON.stringify(receiver)};
    ${snapshot === undefined ? '' : `state.snapshot=${JSON.stringify(snapshot)};`}
    state.send=v=>globalThis[${JSON.stringify(binding)}](JSON.stringify(v));
    Object.defineProperty(globalThis,${JSON.stringify(receiver)},{configurable:true,value:event=>{
      if(event.type==='changed'){state.snapshot=event.state;for(const f of state.listeners)f(event.state);return}
      const p=state.pending.get(event.requestId);if(p){state.pending.delete(event.requestId);clearTimeout(p.timer);p.resolve(event.result)}
    }});
    state.api=state.api||Object.freeze({
      request:(action,id)=>new Promise(resolve=>{const requestId=crypto.randomUUID();const timer=setTimeout(()=>{state.pending.delete(requestId);resolve({ok:false,message:'本机连接暂时不可用，请稍后再试。'})},20*60*1000);state.pending.set(requestId,{resolve,timer});state.send({type:'request',requestId,action,id})}),
      report:status=>state.send({type:'status',status}),
      getSnapshot:()=>state.snapshot,
      onChanged:f=>{state.listeners.add(f);return()=>state.listeners.delete(f)}
    });
    globalThis.localAccountMenu=state.api;
  })();`;
}
async function attachMenu(target, service, log) {
  const connection = new CdpConnection(target.webSocketDebuggerUrl);
  try {
    connection.on('Runtime.executionContextsCleared', () => { log('ui', 'execution_context_cleared');connection.close(); });
    const binding = '__cam_' + crypto.randomBytes(16).toString('hex');
    const receiver = binding + '_receive';
    let contextId, frameId;
    connection.on('Runtime.executionContextCreated', ({ context }) => {
      if (
        context.auxData?.isDefault &&
        context.auxData.frameId === frameId &&
        context.origin === 'app://-'
      )
        contextId = context.id;
    });
    connection.on('Runtime.bindingCalled', async (event) => {
      if (
        event.name !== binding ||
        event.executionContextId !== contextId ||
        event.payload.length > 4096
      )
        return;
      let payload;
      try {
        payload = JSON.parse(event.payload);
      } catch {
        return;
      }
      if (payload.type === 'status') {
        if (['renderer_ready', 'avatar_controls_mounted'].includes(payload.status))
          log('ui', payload.status);
        return;
      }
      if (
        payload.type !== 'request' ||
        typeof payload.requestId !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(payload.requestId)
      )
        return;
      let result;
      try {
        result = { ok: true, data: await service.command(payload.action, payload.id) };
      } catch (error) {
        result = publicFailure(error);
      }
      if (['add','openLogin','cancel','reconcile','switch','forget'].includes(payload.action))
        log('account_action', payload.action + ':' + (result.ok ? 'completed' : result.code));
      await connection
        .call('Runtime.evaluate', {
          contextId,
          expression: `globalThis[${JSON.stringify(receiver)}]?.(${JSON.stringify({ type: 'response', requestId: payload.requestId, result })})`,
        })
        .catch(() => {});
    });
    const tree = await connection.call('Page.getFrameTree');
    if (!tree.frameTree?.frame?.url?.startsWith('app://-/')) throw Error('INVALID_MAIN_FRAME');
    frameId = tree.frameTree.frame.id;
    await connection.call('Runtime.enable');
    if (!contextId) throw Error('MAIN_CONTEXT_UNAVAILABLE');
    const ready = await connection.call('Runtime.evaluate', {
      contextId,
      expression: '!!(document.head && document.body)',
      returnByValue: true,
    });
    if (ready.result?.value !== true) throw Error('DOCUMENT_NOT_READY');
    await connection.call('Runtime.addBinding', { name: binding, executionContextId: contextId });
    // Populate public account metadata before mounting, instead of first
    // displaying the native header and waiting for a second CDP round trip.
    const snapshot = await service.list();
    const bootstrap = bridgeScript(binding, receiver, snapshot);
    const injected = await connection.call('Runtime.evaluate', {
      contextId,
      expression:
        bootstrap +
        '\n' +
        fs.readFileSync(path.join(__dirname, 'menu.js'), 'utf8') +
        '\n;({installed:!!globalThis.__localAccountMenuInstalled,bridge:!!globalThis.localAccountMenu})',
      returnByValue: true,
    });
    if (
      injected.exceptionDetails ||
      !injected.result?.value?.installed ||
      !injected.result?.value?.bridge
    )
      throw Error('MENU_SCRIPT_UNAVAILABLE');
    let revision = 0;
    const changed = async (state) => {
      const own = ++revision;
      let snapshot = state;
      try {
        if (state.enabled !== false) snapshot = await service.list();
      } catch { return; }
      if (own !== revision) return;
      void connection
        .call('Runtime.evaluate', {
          contextId,
          expression: `globalThis[${JSON.stringify(receiver)}]?.(${JSON.stringify({ type: 'changed', state: snapshot })})`,
        })
        .catch(() => {});
    };
    service.on('changed', changed);
    changed({ enabled: service.gate.enabled });
    connection.once('closed', () => service.off('changed', changed));
    log('runtime', 'renderer_attached');
    return connection;
  } catch (error) {
    connection.close();
    throw error;
  }
}
async function startUi(planPath, service, log, onAttached = () => {}) {
  const clients = new Map();
  let timer;
  const rapidUntil = Date.now() + 15000;
  let busy = false,
    closed = false,
    verified = false;
  const scan = async () => {
    if (closed || service.relay?.closed || busy) return;
    busy = true;
    try {
      const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
      if (!plan.guiPid || !plan.debugPort) return;
      let checked = false;
      if (!verified) {
        await verifyListener(plan.debugPort, plan.guiPid, plan.appExe, plan.guiCreated);
        verified = true;
        checked = true;
      }
      const response = await fetch(`http://127.0.0.1:${plan.debugPort}/json/list`, {
        signal: AbortSignal.timeout(3000),
      });
      const targets = await response.json();
      for (const target of targets) {
        if(closed||service.relay?.closed)return;
        if (target.type !== 'page' || !target.url.startsWith('app://-/') || clients.has(target.id))
          continue;
        if (new URL(target.webSocketDebuggerUrl).port !== String(plan.debugPort)) continue;
        if (!checked) {
          await verifyListener(plan.debugPort, plan.guiPid, plan.appExe, plan.guiCreated);
          checked = true;
        }
        const connection = await attachMenu(target, service, log);
        if(closed||service.relay?.closed){connection.close();return;}
        clients.set(target.id, connection);
        connection.once('closed', () => {
          clients.delete(target.id);
          if (!closed) { clearTimeout(timer); timer = setTimeout(scan, 0); timer.unref(); }
        });
        onAttached();
      }
    } catch {
      /* Original GUI continues unchanged while attachment is unavailable. */
    } finally {
      busy = false;
      if (!closed) {
        clearTimeout(timer);
        timer = setTimeout(scan, clients.size ? 2000 : Date.now() < rapidUntil ? 100 : 500);
        timer.unref();
      }
    }
  };
  void scan();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      for (const client of clients.values()) client.close();
    },
  };
}
module.exports = {
  CdpConnection,
  attachMenu,
  verifyListener,
  startUi,
  publicFailure,
  bridgeScript,
};
