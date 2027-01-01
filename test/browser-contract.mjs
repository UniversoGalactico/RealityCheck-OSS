import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)),
  temp = await fs.mkdtemp(path.join(root, '.rc-contract-'));
let passed = 0;
const run = (args, code) => {
  const x = spawnSync(process.execPath, [path.join(root, 'bin', 'realitycheck.mjs'), ...args], {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
    timeout: 90000,
  });
  assert.equal(x.status, code, x.error?.message ?? x.stderr + '\n' + x.stdout);
  return x.stdout;
};
const test = async (title, fn) => {
  await fn();
  passed++;
  console.log('✓ ' + title);
};
try {
  await test('doctor launches a real browser', async () =>
    assert.match(run(['doctor'], 0), /Chromium/));
  let red, report;
  await test('CLI finds a stale selection and creates evidence/minimal witness', async () => {
    red = path.join(temp, 'redgreen');
    run(['demo', '--case', 'stale-briefing', '--out', red], 0);
    report = JSON.parse(await fs.readFile(path.join(red, 'run.json')));
    const c = report.cases[0];
    assert.equal(c.classification, 'fixed');
    assert.equal(c.results[0].observation.actual, 'Amber');
    assert.equal(c.results[1].observation.actual, 'Tide');
    assert.equal(c.reduction.verified, true);
    assert.equal(c.reduction.retained, 3);
    for (const r of c.results)
      assert.ok((await fs.stat(path.join(red, r.artifacts['final.png']))).size > 500);
  });
  await test('replay is red on original and green on fix', async () => {
    const f = path.join(red, report.cases[0].exports.replay);
    assert.equal(JSON.parse(run(['replay', f, '--variant', 'before'], 1)).status, 'fail');
    assert.equal(JSON.parse(run(['replay', f], 0)).status, 'pass');
  });
  await test('exported ordinary Playwright test really fails AND passes', async () => {
    const cfg = path.join(red, 'regressions', 'playwright.config.mjs');
    for (const [ed, expected] of [
      ['before', 1],
      ['after', 0],
    ]) {
      const x = spawnSync(
        process.execPath,
        [path.join(root, 'node_modules', 'playwright', 'cli.js'), 'test', '--config', cfg],
        { cwd: root, env: { ...process.env, RC_EDITION: ed }, encoding: 'utf8', timeout: 50000 },
      );
      assert.equal(x.status, expected, x.stderr + '\n' + x.stdout);
      assert.match(x.stdout, ed === 'before' ? /1 failed/ : /1 passed/);
    }
  });
  await test('reversed editions are classified as regression with failing exit code', async () => {
    const dir = path.join(temp, 'rev');
    run(
      [
        'compare',
        '--case',
        'small-screen',
        '--before',
        'after',
        '--after',
        'before',
        '--no-shrink',
        '--out',
        dir,
      ],
      1,
    );
    assert.equal(
      JSON.parse(await fs.readFile(path.join(dir, 'run.json'))).cases[0].classification,
      'regression',
    );
  });
  await test('single edition failure returns 1, not an infrastructure error', async () => {
    run(
      [
        'run',
        '--variant',
        'before',
        '--case',
        'keyboard-return',
        '--out',
        path.join(temp, 'single'),
      ],
      1,
    );
  });
  await test('missing controls are blocked rather than fabricated product failures', async () => {
    const m = JSON.parse(await fs.readFile(path.join(root, 'examples', 'skyline.json')));
    m.root = path.relative(temp, path.join(root, 'fixture'));
    m.journeys = m.journeys.filter((j) => j.id === 'normal-dispatch');
    m.journeys[0].steps = [{ op: 'click', id: 'no-such-normal-control' }];
    const file = path.join(temp, 'blocked.json'),
      out = path.join(temp, 'blocked');
    await fs.writeFile(file, JSON.stringify(m));
    run(['run', '--project', file, '--out', out], 2);
    assert.equal(
      JSON.parse(await fs.readFile(path.join(out, 'run.json'))).cases[0].classification,
      'blocked',
    );
  });
  await test('replay refuses a changed oracle instead of silently changing test meaning', async () => {
    const f = path.join(red, report.cases[0].exports.replay);
    const o = JSON.parse(await fs.readFile(f));
    o.check.right = 'selected';
    const changed = path.join(path.dirname(f), 'changed.replay.json');
    await fs.writeFile(changed, JSON.stringify(o));
    assert.match(run(['replay', changed], 2), /^$/);
  });
  await test('refuses to replace a nonempty output directory', async () => {
    run(['run', '--out', red], 2);
    assert.ok(await fs.stat(path.join(red, 'run.json')));
  });
  console.log('Passed ' + passed + ' real CLI/Chromium contracts.');
} finally {
  await fs.rm(temp, { force: true, recursive: true });
}
