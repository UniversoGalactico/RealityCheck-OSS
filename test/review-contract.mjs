/** Real read-only local opening checks, keyboard/touch authoring, repeatable CLI handoff and controls. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const repo = fileURLToPath(new URL('../', import.meta.url)),
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'RealityCheck 03 local ñ '));
let browser;
let contacted = 0;
const other = http.createServer((_, r) => {
  contacted++;
  r.writeHead(200);
  r.end('/* fixture */');
});
await new Promise((r) => other.listen(0, '127.0.0.1', r));
const json = async (f) => JSON.parse(await fs.readFile(f));
const complete = [];
const ok = (x) => {
  complete.push(x);
  console.log('✓ ' + x);
};
async function cli(args, code) {
  const result = await new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [path.join(repo, 'bin/realitycheck.mjs'), ...args], {
      cwd: tmp,
      env: process.env,
    });
    let msg = '';
    c.stdout.on('data', (b) => (msg += b));
    c.stderr.on('data', (b) => (msg += b));
    c.on('error', reject);
    c.on('close', (exit) => resolve({ exit, msg }));
  });
  assert.equal(result.exit, code, result.msg);
  return result.msg;
}
const base =
  '<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:12px;font:16px system-ui}</style>';
async function build(name, body) {
  let directory = path.join(tmp, name);
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, 'index.html'), '<!doctype html>' + base + body);
  return directory;
}
async function review(buildName, expected, opts = []) {
  let dest = path.join(tmp, buildName + ' report');
  await cli(['review', path.join(tmp, buildName), '--out', dest, ...opts], expected);
  return [dest, await json(path.join(dest, 'review.json'))];
}
try {
  await build(
    'healthy',
    '<title>Counter field kit</title><h1>Counter</h1><button data-testid="raise">Raise</button><button data-testid="lower">Lower</button><output role="status" data-testid="total">0</output><div><span data-key="7">7</span><span data-key="8" hidden>8</span><span data-key="9">Different</span></div><script>const o=document.querySelector("output");document.querySelectorAll("button").forEach((button,i)=>button.onclick=()=>o.textContent=String(Number(o.textContent)+(i?-1:1)));</script>',
  );
  const sourceRoot = path.join(tmp, 'unbuilt'),
    guessedOutput = path.join(tmp, 'never-guessed');
  await fs.mkdir(path.join(sourceRoot, 'dist'), { recursive: true });
  await fs.writeFile(path.join(sourceRoot, 'dist', 'index.html'), '<h1>Build exists</h1>');
  const missing = await cli(['review', sourceRoot, '--out', guessedOutput], 2);
  assert.match(missing, /No HTML entry.*dist\/.*explicitly/);
  await assert.rejects(fs.stat(guessedOutput), { code: 'ENOENT' });
  ok(
    'A source root instead of the built app gives a useful local hint, without choosing a build or creating a report.',
  );
  const invalidParent = path.join(tmp, 'healthy', 'never-created');
  await cli(
    ['review', path.join(tmp, 'healthy'), '--out', path.join(invalidParent, 'nested', 'qa')],
    2,
  );
  await assert.rejects(fs.stat(invalidParent), { code: 'ENOENT' });
  ok('A nested output typo refuses before writing even an empty directory inside the app.');
  const [qa, h] = await review('healthy', 0);
  assert.deepEqual(
    h.results.map((r) => r.status),
    Array(4).fill('clear'),
  );
  const found = Object.values((await json(path.join(qa, 'project.json'))).controls)
    .filter((d) => d.dataKey)
    .map((d) => d.dataKey);
  assert.deepEqual(found, ['7']);
  ok(
    'Scout identifies the visible labeled keypad button and ignores hidden/nonmatching declared keys.',
  );
  for (const row of h.results) {
    assert.equal(row.samples.length, 2);
    assert.equal(
      (await fs.readFile(path.join(qa, row.screenshot))).subarray(1, 4).toString(),
      'PNG',
    );
  }
  ok(
    'Fresh CLI review produces four real Chromium viewports, measurements, screenshots and an offline editor.',
  );
  await build(
    'width',
    '<style>@media(min-width:900px) and (max-width:900px){#banner{width:938px}}</style><main id="banner">Watch this ordinary banner.</main>',
  );
  const [, w] = await review('width', 0);
  assert.deepEqual(
    w.results.filter((x) => x.status !== 'clear').map((x) => x.device),
    ['square'],
  );
  assert(
    w.results
      .find((x) => x.device === 'square')
      .samples[1].hints.some((i) => i.element === 'main#banner'),
  );
  ok(
    'A stable breakpoint overflow is isolated to the failing screen; fitting widths remain clear.',
  );
  const compared = path.join(tmp, 'comparison');
  await cli(
    [
      'review',
      path.join(tmp, 'healthy'),
      '--candidate',
      path.join(tmp, 'width'),
      '--out',
      compared,
    ],
    0,
  );
  const comparison = await json(path.join(compared, 'review.json')),
    comparisonHTML = await fs.readFile(path.join(compared, 'index.html'), 'utf8');
  assert.equal(comparison.results.length, 8);
  assert.match(comparisonHTML, /Changed opening checks/);
  assert.match(comparisonHTML, /900 × 900: clear → inspect/);
  assert(!comparisonHTML.includes('clear → clear'));
  assert(
    comparisonHTML.indexOf('Screen observations') <
      comparisonHTML.indexOf('Try a real interaction'),
  );
  assert(
    !(await fs.readFile(path.join(qa, 'index.html'), 'utf8')).includes('Changed opening checks'),
  );
  ok(
    'Two unchanged local builds are left untouched; only the differing viewport status is surfaced before the authoring prompt.',
  );
  await build(
    'broken',
    '<h1>Portrait</h1><img id="portrait" src="missing.png" width=45 height=45><img hidden src="another-missing.png">',
  );
  const [, img] = await review('broken', 0);
  assert(
    img.results.every((r) => r.status === 'inspect' && r.samples[1].brokenImages.length === 1),
  );
  await build(
    'clipped',
    '<aside style="width:90px;overflow-x:auto"><div style="width:938px">A deliberate inner scroller.</div></aside><img hidden src="missing.png">',
  );
  const [, clip] = await review('clipped', 0);
  assert(clip.results.every((r) => r.status === 'clear'));
  ok(
    'Visible broken image is reported; hidden missing image and an intentionally scrollable inner panel do not trigger it.',
  );
  await build(
    'offline',
    '<h1>Shell</h1><script src="http://127.0.0.1:' +
      other.address().port +
      '/disposable-test.js?synthetic-private-string"></script>',
  );
  const [, dep] = await review('offline', 2);
  assert(dep.results.every((r) => r.status === 'incomplete' && r.blockedResources.script === 1));
  assert.equal(contacted, 0);
  assert(!JSON.stringify(dep).includes('synthetic-private-string'));
  await build(
    'empty-mount',
    '<main style="position:fixed;inset:0;background:white"><div style="position:absolute;top:200vh">Instructions below the fold</div></main>',
  );
  const [, shell] = await review('empty-mount', 2);
  assert(shell.results.every((r) => r.status === 'incomplete' && !r.samples[1].measurable));
  await build(
    'canvas-only',
    '<canvas width=200 height=120 aria-label="Drawing"></canvas><script>document.querySelector("canvas").getContext("2d").fillRect(15,15,80,80)</script>',
  );
  const [, graphic] = await review('canvas-only', 2);
  assert(
    graphic.results.every(
      (r) =>
        r.samples[1].visualSurface &&
        r.reasons.some((reason) => reason.includes('graphical surface')),
    ),
  );
  ok(
    'A full-screen empty mount with text below the fold is not called healthy. Canvas-only content is explicitly unknown, not labeled broken.',
  );
  await build('empty', '<main style="display:none">Not rendered</main>');
  const [, empty] = await review('empty', 2);
  assert(empty.results.every((r) => r.status === 'incomplete'));
  await build('local-missing', '<h1>Shell</h1><script src="nonexistent-app.js"></script>');
  const [, miss] = await review('local-missing', 2);
  assert(
    miss.results.every((r) => r.status === 'incomplete' && r.failedLocalResources.script === 1),
  );
  ok(
    'Blank builds and missing/blocked app scripts abstain, never green; no request reaches the separate loopback origin.',
  );
  browser = await chromium.launch({
    ...(process.env.REALITYCHECK_CHROMIUM
      ? { executablePath: process.env.REALITYCHECK_CHROMIUM }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    offline: true,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(qa, 'index.html')).href);
  await page.getByRole('link', { name: 'Build a functional check' }).tap();
  await page.getByRole('heading', { name: 'Build a check' }).waitFor();
  assert.equal(await page.locator('#settings').evaluate((e) => e.open), false);
  assert.equal(await page.locator('#control').inputValue(), 'raise');
  assert.equal(await page.locator('#watch').inputValue(), 'total');
  await page.locator('#check').selectOption('count');
  await page.getByRole('button', { name: 'Save check' }).tap();
  assert.match(await page.getByRole('status').innerText(), /whole count/);
  assert(!(await page.locator('#next').isVisible()));
  await page.locator('#check').selectOption('text');
  await page.locator('#add').tap();
  await page.getByLabel('Expected text').fill('1');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save check' }).tap();
  const download = await dl,
    filename = path.join(qa, download.suggestedFilename());
  await download.saveAs(filename);
  const recipe = await json(filename);
  assert.equal(recipe.steps[0].id, 'raise');
  assert.equal(recipe.check.value, '1');
  assert((await page.locator('#next').innerText()).includes('--run'));
  assert.equal(await page.locator('#settings').evaluate((e) => e.open), false);
  await cli(
    ['add', path.join(qa, 'project.json'), filename, '--run', '--out', path.join(tmp, 'first')],
    0,
  );
  // Execute the exact displayed command (no substitution or reliance on a globally installed CLI).
  const shown = (await page.locator('#command').textContent()).trim().split(/\s+/);
  assert.deepEqual(shown, [
    'node',
    'run.mjs',
    'add',
    './project.json',
    './' + download.suggestedFilename(),
    '--run',
  ]);
  const bcmd = await new Promise((resolve, reject) => {
    let txt = '';
    const child = spawn(process.execPath, shown.slice(1), {
      cwd: qa,
      env: { ...process.env, npm_config_offline: 'true' },
    });
    child.stdout.on('data', (s) => (txt += s));
    child.stderr.on('data', (s) => (txt += s));
    child.on('error', reject);
    child.on('close', (exit) => resolve({ exit, txt }));
  });
  assert.equal(bcmd.exit, 0, bcmd.txt);
  assert.match(bcmd.txt, /unchanged/i);
  assert.equal(
    (await fs.readFile(path.join(qa, '.gitignore'), 'utf8')).trim(),
    '.realitycheck-local.json',
  );
  const before = await fs.readFile(path.join(qa, 'project.json'));
  const msg = await cli(
    ['add', path.join(qa, 'project.json'), filename, '--run', '--out', path.join(tmp, 'repeat')],
    0,
  );
  assert.match(msg, /unchanged/);
  assert.deepEqual(await fs.readFile(path.join(qa, 'project.json')), before);
  assert.deepEqual((await json(path.join(tmp, 'repeat', 'run.json'))).summary, { clean: 1 });
  await fs.writeFile(
    filename,
    JSON.stringify({ ...recipe, title: 'Different intention, same ID' }),
  );
  await cli(['add', path.join(qa, 'project.json'), filename, '--run'], 2);
  assert.deepEqual(await fs.readFile(path.join(qa, 'project.json')), before);
  assert.deepEqual(errors, []);
  await context.close();
  ok(
    'A mobile user authors a working counter test without expanding options or naming it; the copied CLI runs twice, and conflicting recipes cannot overwrite it.',
  );
  console.log('Passed ' + complete.length + ' onboarding contracts.');
} finally {
  await browser?.close();
  await new Promise((r) => other.close(r));
  await fs.rm(tmp, { recursive: true, force: true });
}
