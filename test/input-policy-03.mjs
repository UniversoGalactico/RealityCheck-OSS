/** Exercise keyboard rules and the environment classifier via the real user CLI. */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url)),
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'RC ordinary keyboard '));
const cli = async (args) =>
  new Promise((res, rej) => {
    const c = spawn(process.execPath, [path.join(root, 'bin/realitycheck.mjs'), ...args], {
      cwd: tmp,
      env: process.env,
    });
    let text = '';
    c.stdout.on('data', (x) => (text += x));
    c.stderr.on('data', (x) => (text += x));
    c.on('error', rej);
    c.on('close', (code) => res({ code, text }));
  });
const fresh = path.join(tmp, 'app');
await fs.mkdir(fresh);
try {
  await fs.writeFile(
    path.join(fresh, 'index.html'),
    `<!doctype html><meta charset=utf-8><title>Ordinary inputs</title>
 <button id=first>First button</button><button id=second>Second button</button>
 <a id=pointer tabindex=-1>Pointer-only control</a><input id=toggle type=checkbox><button id=off disabled>Disabled</button>
 <button id=calc>Calculate constant</button><output id=value>0</output><output id=key>Idle</output>
 <script>const out=document.getElementById('value');document.getElementById('calc').onclick=()=>{try{out.textContent=String(Function('return 2 + 3')())}catch{out.textContent='Unavailable'}};addEventListener('keydown',e=>{if(e.key==='r')document.getElementById('key').textContent='Restarted'});</script>`,
  );
  const make = (id, steps, check, profile = 'relaxed') => ({
      id,
      title: id,
      steps,
      check,
      profile,
      condition: 'desk',
    }),
    click = (id) => ({ op: 'click', id });
  const ids = ['first', 'second', 'pointer', 'toggle', 'off', 'calc', 'value', 'key'];
  const m = {
    schema: 1,
    name: 'Input and policy controls',
    root: './app',
    entry: 'index.html',
    variants: { current: '' },
    controls: Object.fromEntries(ids.map((x) => [x, { domId: x }])),
    conditions: { desk: { viewport: { width: 800, height: 600 } } },
    journeys: [
      make('native-tab', [], { kind: 'tabReachable', id: 'second' }),
      make('skipped-control', [], { kind: 'tabReachable', id: 'pointer' }),
      make('pointer-pre-focus', [click('pointer')], { kind: 'tabReachable', id: 'pointer' }),
      make('short-route', [], { kind: 'tabReachable', id: 'calc', maxTabs: 1 }),
      make('disabled-control', [], { kind: 'tabReachable', id: 'off' }),
      make(
        'standard-checkbox',
        [click('toggle')],
        { kind: 'checked', id: 'toggle', value: true },
        'keyboard',
      ),
      make('game-shortcut', [{ op: 'key', key: 'r' }], {
        kind: 'text',
        id: 'key',
        value: 'Restarted',
      }),
      make('blocked-expression', [click('calc')], { kind: 'text', id: 'value', value: '5' }),
      make('unrelated-assertion-after-policy', [click('calc')], { kind: 'visible', id: 'first' }),
      make('true-mismatch', [], { kind: 'text', id: 'value', value: '5' }),
    ],
  };
  const mf = path.join(tmp, 'project.json');
  await fs.writeFile(mf, JSON.stringify(m));
  const out = path.join(tmp, 'results');
  const x = await cli([
    'run',
    '--project',
    mf,
    '--variant',
    'current',
    '--out',
    out,
    '--confirm',
    '2',
  ]);
  assert.equal(x.code, 2, x.text);
  const j = JSON.parse(await fs.readFile(path.join(out, 'run.json'))),
    cs = Object.fromEntries(j.cases.map((c) => [c.id, c]));
  const expected = {
    'native-tab': 'clean',
    'skipped-control': 'finding',
    'pointer-pre-focus': 'finding',
    'short-route': 'inconclusive',
    'disabled-control': 'inconclusive',
    'standard-checkbox': 'clean',
    'game-shortcut': 'clean',
    'blocked-expression': 'inconclusive',
    'unrelated-assertion-after-policy': 'clean',
    'true-mismatch': 'finding',
  };
  for (const [k, v] of Object.entries(expected)) {
    assert.equal(cs[k].classification, v, k + ': ' + JSON.stringify(cs[k].results[0].observation));
    assert(cs[k].confirmation.stable);
  }
  assert.equal(cs['standard-checkbox'].results[0].log[0].activationKey, 'Space');
  assert.equal(
    cs['blocked-expression'].results[0].observation.environmentLimit,
    'script-evaluation',
  );
  assert.deepEqual(cs['unrelated-assertion-after-policy'].results[0].environment, [
    'script-evaluation',
  ]);
  assert.equal(cs['true-mismatch'].results[0].environment.length, 0);
  assert.equal(cs['short-route'].results[0].observation.tabCount, 1);
  assert(cs['skipped-control'].results[0].observation.cycleLength >= 2);
  const html = await fs.readFile(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /inconclusive/);
  assert.match(html, /Content Security Policy/);
  console.log(
    '10 real Chromium cases, each repeated twice: keyboard success/omission/budget/disabled, pointer-prefocus, checkbox Space, ordinary game key, policy incompatibility, unaffected passing check and actual unrelated failure.',
  );
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
