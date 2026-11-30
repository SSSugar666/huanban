import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import prettier from 'prettier';

const base = process.argv[2];
if (!base) throw Error('Pass an extracted app directory.');
fs.mkdirSync('.build/inspection', { recursive: true });
for (const name of fs
  .readdirSync(path.join(base, '.vite/build'))
  .filter((n) => n.endsWith('.js'))) {
  const source = fs.readFileSync(path.join(base, '.vite/build', name), 'utf8');
  if (
    !source.includes('workspaceSwitching:') &&
    !source.includes('case"account/chatgptAuthTokens/refresh":case"attestation/generate":break')
  )
    continue;
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
  walk.ancestor(ast, {
    SwitchCase(node, ancestors) {
      if (node.test?.value !== 'account/chatgptAuthTokens/refresh') return;
      const sw = ancestors.findLast((n) => n.type === 'SwitchStatement');
      const prior = sw.cases[sw.cases.indexOf(node) - 1];
      if (prior?.test?.value !== 'currentTime/read') return;
      fs.writeFileSync('.build/inspection/refresh.js', source.slice(prior.start, node.end));
      console.log('refresh', name, source.slice(prior.start, node.end));
    },
    Property(node) {
      if (
        node.key?.name !== 'workspaceSwitching' ||
        node.value.type !== 'ConditionalExpression' ||
        node.value.consequent.type !== 'NewExpression'
      )
        return;
      console.log('attach', name, source.slice(node.start, node.end));
    },
  });
}
