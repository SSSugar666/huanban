import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

export const marker = 'LOCAL_ACCOUNT_MENU_V1';
const parse = (source) => acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
function replaceRanges(source, changes) {
  for (const c of changes.sort((a, b) => b.start - a.start))
    source = source.slice(0, c.start) + c.text + source.slice(c.end);
  parse(source);
  return source;
}
export function attachPatch(source) {
  const found = [];
  walk.simple(parse(source), {
    Property(node) {
      if (
        node.key?.name === 'workspaceSwitching' &&
        node.value.type === 'ConditionalExpression' &&
        node.value.consequent.type === 'NewExpression'
      ) {
        const v = node.value;
        const test = source.slice(v.test.start, v.test.end);
        if (!test.endsWith('.workspaceSwitchingEnabled')) return;
        const connection = v.consequent.arguments[0];
        if (connection?.type !== 'Identifier') throw Error('Unsupported connection binding');
        found.push({
          start: v.start,
          end: v.end,
          text: `(globalThis[Symbol.for("cam.attach")]?.(${connection.name}),${source.slice(v.start, v.end)})/*${marker}*/`,
        });
      }
    },
  });
  if (found.length !== 1)
    throw Error(`Native connection contract must match once; found ${found.length}`);
  return replaceRanges(source, found);
}
export function refreshPatch(source) {
  const found = [];
  walk.simple(parse(source), {
    SwitchStatement(sw) {
      for (let i = 0; i < sw.cases.length; i++) {
        const item = sw.cases[i],
          previous = sw.cases[i - 1],
          next = sw.cases[i + 1];
        if (
          item.test?.value !== 'account/chatgptAuthTokens/refresh' ||
          previous?.test?.value !== 'currentTime/read' ||
          next?.test?.value !== 'attestation/generate' ||
          item.consequent.length
        )
          continue;
        const statement = previous.consequent[0];
        const call = statement?.expression;
        if (call?.type !== 'CallExpression' || call.arguments.length !== 3)
          throw Error('Unsupported native response contract');
        const reply = call.arguments[1];
        const id = reply.properties?.find((p) => p.key.name === 'id')?.value;
        if (id?.type !== 'Identifier') throw Error('Unsupported native response id');
        const send = source.slice(call.callee.start, call.callee.end),
          method = source.slice(call.arguments[0].start, call.arguments[0].end),
          thread = source.slice(call.arguments[2].start, call.arguments[2].end);
        // Resolve the request parameter object from the adjacent native threadId.
        if (
          call.arguments[2].type !== 'MemberExpression' ||
          call.arguments[2].object.type !== 'Identifier'
        )
          throw Error('Unsupported native params');
        const params = call.arguments[2].object.name;
        const text = `Promise.resolve().then(()=>globalThis[Symbol.for("cam.refresh")](${params})).then(tokens=>${send}(${method},{id:${id.name},result:tokens},${thread}),()=>${send}(${method},{id:${id.name},error:{code:-32001,message:"Account authorization needs a new sign-in. Open the avatar account menu."}},${thread}));break;/*${marker}*/`;
        found.push({ start: item.end, end: item.end, text });
      }
    },
  });
  if (found.length !== 1)
    throw Error(`Native token-refresh contract must match once; found ${found.length}`);
  return replaceRanges(source, found);
}
export function discover(base) {
  const build = path.join(base, '.vite/build');
  const matches = [];
  for (const name of fs.readdirSync(build).filter((n) => n.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(build, name), 'utf8');
    if (source.includes('workspaceSwitching:') && source.includes('.workspaceSwitchingEnabled?')) {
      try {
        attachPatch(source);
        matches.push(name);
      } catch {}
    }
  }
  if (matches.length !== 1)
    throw Error(`No unique supported desktop connection: ${matches.length}`);
  const host = path.join(build, 'app-server-host.js');
  const preload = path.join(build, 'preload.js');
  if (!fs.existsSync(preload) || !fs.existsSync(host)) throw Error('Unsupported desktop packaging');
  refreshPatch(fs.readFileSync(host, 'utf8'));
  return {
    attach: matches[0],
    host: 'app-server-host.js',
    preload: 'preload.js',
    entry: 'early-bootstrap.js',
  };
}
export function apply(base, contracts, { embedded = false } = {}) {
  const build = path.join(base, '.vite/build');
  const location = embedded ? "__dirname,'..','..'" : 'process.resourcesPath';
  const boot = `;/*${marker}*/require(require('node:path').join(${location},'account-menu','bootstrap.cjs'));\n`;
  const refresh = `;/*${marker}*/require(require('node:path').join(${location},'account-menu','refresh.cjs'));\n`;
  // Sandboxed preloads only allow Electron's built-in require. Inline our
  // restricted bridge rather than widening renderer filesystem access.
  const preload = `\n;/*${marker}*/(()=>{${fs.readFileSync(new URL('../src/preload.cjs', import.meta.url), 'utf8')}\n})();\n`;
  const changes = [
    [contracts.attach, (s) => attachPatch(s)],
    [contracts.host, (s) => refresh + refreshPatch(s)],
    [contracts.entry, (s) => boot + s],
    [contracts.preload, (s) => s + preload],
  ];
  for (const [name, transform] of changes) {
    const file = path.join(build, name),
      source = fs.readFileSync(file, 'utf8');
    if (source.includes(marker)) throw Error('Source is already patched');
    const target = transform(source);
    try {
      parse(target);
    } catch (error) {
      throw Error(`Invalid patched JavaScript: ${name}: ${error.message}`);
    }
    fs.writeFileSync(file, target);
    const cache = file + '.owl-cjs-cache';
    if (fs.existsSync(cache)) fs.unlinkSync(cache);
  }
  return changes.map(([name]) => '.vite/build/' + name);
}
