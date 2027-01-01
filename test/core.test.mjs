import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { sampleSteps, randomStream, hashWord, PROFILES } from '../src/profiles.mjs';
import { checkStep, checkRule, loadProject } from '../src/manifest.mjs';
import { validateDelivery, deliveryFor } from '../src/delivery.mjs';
import { reduceSteps, matchesFailure } from '../src/minimize.mjs';
import { brightFraction, analyzePulse, contactSheet } from '../src/visual.mjs';
import { analyzeGeometry, geometrySvg } from '../src/geometry.mjs';
import { classify } from '../src/analysis.mjs';
import { main, parseArgs, exitStatus } from '../src/cli.mjs';
import { makeWalk } from '../src/walks.mjs';
import { matrixSummary } from '../src/cli-meta.mjs';
test('same seed has identical inputs, no mutation', () => {
  const s = [
    { op: 'click', id: 'a' },
    { op: 'click', id: 'b' },
  ];
  assert.deepEqual(sampleSteps(s, 'competitive', 47), sampleSteps(s, 'competitive', 47));
  assert.ok(s.every((x) => !('paceMs' in x)));
});
test('profile controls speed and modality; seeds alter timing', () => {
  const s = Array.from({ length: 10 }, () => ({ op: 'click', id: 'a' })),
    a = sampleSteps(s, 'relaxed', 1),
    b = sampleSteps(s, 'keyboard', 2);
  assert.ok(a.every((x) => x.paceMs >= 95 && x.paceMs <= 140));
  assert.ok(b.every((x) => x.modality === 'keyboard'));
  assert.notDeepEqual(sampleSteps(s, 'relaxed', 5), a);
});
test('seed 0 and uint32 upper bound both deterministic', () => {
  for (const n of [0, 4294967295]) {
    const a = randomStream(n),
      b = randomStream(n);
    for (let i = 0; i < 10; i++) assert.equal(a(), b());
  }
  assert.notEqual(hashWord('abc'), hashWord('cba'));
});
test('rejects non-scenario actions & invalid bounds', () => {
  for (const s of [
    { op: 'unknown' },
    { op: 'click', id: 'x:y' },
    { op: 'viewport', width: 5000, height: 900 },
    { op: 'wait', ms: -1 },
    { op: 'key', key: 'Delete' },
  ])
    assert.throws(() => checkStep(s));
  assert.throws(() => checkRule({ kind: 'noBlankPulse', minBrightFraction: 0, maxDurationMs: 5 }));
});
test('all demo projects validate', async () => {
  for (const id of ['skyline', 'radar', 'tickets'])
    assert.ok(
      (await loadProject(fileURLToPath(new URL('../examples/' + id + '.json', import.meta.url))))
        .journeys.length,
    );
});
test('controlled duplicate / dropped input keeps original stable ID', () => {
  const c = { inputDelivery: { 2: { copies: 0 }, 4: { copies: 2, delayMs: 17 } } };
  validateDelivery(c.inputDelivery);
  assert.deepEqual(deliveryFor({ op: 'click', stepId: 4 }, c), { copies: 2, delayMs: 17 });
  assert.equal(deliveryFor({ op: 'key', stepId: 2 }, c).copies, 0);
  assert.equal(deliveryFor({ op: 'settle', stepId: 4 }, c).copies, 1);
});
test('invalid delivery maps never result in unbounded input', () => {
  for (const x of [
    { 1: { copies: 99 } },
    { 0: { copies: 1 } },
    { 1: { delayMs: -1 } },
    { 2: { oops: 2 } },
    [],
  ])
    assert.throws(() => validateDelivery(x));
});
test('shrinker preserves prerequisites, order, original IDs and seed-derived tempo', async () => {
  const a = sampleSteps(
    Array.from({ length: 6 }, (_, i) => ({ op: 'click', id: 'n' + i })),
    'relaxed',
    123,
  );
  const r = await reduceSteps(
    a,
    async (xs) => xs.some((x) => x.id === 'n2') && xs.some((x) => x.id === 'n4'),
  );
  assert.deepEqual(r.steps, [a[2], a[4]]);
  assert.ok(r.tries <= 23);
});
test('zero-input defects and budget exhaustion are explicit', async () => {
  const a = [{ stepId: 1 }, { stepId: 2 }];
  assert.deepEqual((await reduceSteps(a, async () => true)).steps, []);
  const x = await reduceSteps(a, async () => false, 1);
  assert.equal(x.exhausted, true);
  assert.deepEqual(x.steps, a);
});
test('different failure or blocked precondition is not accepted while shrinking', () => {
  const a = { status: 'fail', observation: { expected: 'Tide', actual: 'Amber' } };
  assert.ok(matchesFailure(a, a));
  assert.equal(matchesFailure({ ...a, status: 'blocked' }, a), false);
  assert.equal(
    matchesFailure({ ...a, observation: { expected: 'Tide', actual: 'Orbit' } }, a),
    false,
  );
});
const pulse = { minBrightFraction: 0.94, maxDurationMs: 200 };
const frame = (at, bright) => ({ at, bright });
test('a single captured flash bracketed by darker frames is detected', () => {
  const r = analyzePulse([frame(0, 0.02), frame(17, 1), frame(34, 0.02)], pulse);
  assert.equal(r.status, 'fail');
  assert.deepEqual(r.context, [0, 1, 2]);
  assert.equal(r.msToNextDarkerFrame, 17);
});
test('persistent bright page and long transition not called a brief flash', () => {
  assert.equal(
    analyzePulse([frame(0, 1), frame(20, 1), frame(33, 1)], pulse).status,
    'inconclusive',
  );
  assert.equal(analyzePulse([frame(0, 0.1), frame(20, 1), frame(2000, 0.1)], pulse).status, 'pass');
});
test('noisy or too few samples never called a flash', () => {
  assert.equal(
    analyzePulse([frame(0, 0.1), frame(30, 0.93), frame(60, 0.2)], pulse).status,
    'pass',
  );
  assert.equal(analyzePulse([frame(0, 1)], pulse).status, 'inconclusive');
});
test('PNG signal is obtained from actual RGBA, and sheet is readable', () => {
  const im = new PNG({ width: 2, height: 2 });
  im.data.fill(255);
  assert.equal(brightFraction(im), 1);
  im.data[0] = 0;
  assert.equal(brightFraction(im), 0.75);
  const buf = PNG.sync.write(im);
  assert.equal(PNG.sync.read(contactSheet([buf, buf, buf])).width, 938);
});
const spr = (at, width = 10, visible = true) => ({ at, width, height: width, visible });
const gr = { maxAreaRatio: 3, maxDurationMs: 180 };
test('layout tracker distinguishes temporary scale, missing and movement-only geometry', () => {
  assert.equal(
    analyzeGeometry([spr(0), spr(16), spr(32, 38), spr(48), spr(64)], gr).status,
    'fail',
  );
  assert.match(
    analyzeGeometry([spr(0), spr(16), spr(32, 10, false), spr(48), spr(64)], gr).description,
    /visibility/,
  );
  assert.equal(
    analyzeGeometry(
      Array.from({ length: 10 }, (_, i) => ({ ...spr(16 * i), x: i * 20 })),
      gr,
    ).status,
    'pass',
  );
});
test('layout tracker ignores lasting intentional resize; all-hidden is inconclusive', () => {
  assert.equal(
    analyzeGeometry([spr(0), spr(16), spr(32, 30), spr(48, 30), spr(64, 30)], gr).status,
    'pass',
  );
  assert.equal(
    analyzeGeometry(
      Array.from({ length: 6 }, (_, i) => spr(i * 16, 0, false)),
      gr,
    ).status,
    'inconclusive',
  );
  assert.match(geometrySvg([spr(0), spr(16)]), /svg/);
});
test('status matrix preserves unknowns and reverse regressions', () => {
  const f = (...x) => classify(x.map((status) => ({ status })));
  assert.equal(f('fail', 'pass'), 'fixed');
  assert.equal(f('pass', 'fail'), 'regression');
  assert.equal(f('pass', 'blocked'), 'blocked');
  assert.equal(f('fail', 'inconclusive'), 'inconclusive');
  assert.equal(f('fail', 'fail'), 'still failing');
});
test('CLI exit codes align with CI semantics', () => {
  assert.equal(exitStatus([{ classification: 'fixed' }]), 0);
  assert.equal(exitStatus([{ classification: 'finding' }]), 1);
  assert.equal(exitStatus([{ classification: 'inconclusive' }]), 2);
});
test('CLI help, duplicate/unknown flag behavior', async () => {
  let text = '';
  assert.equal(await main(['--help'], { log: (x) => (text = x) }), 0);
  assert.match(text, /review/);
  assert.ok(text.split('\n').length < 12);
  assert.equal(await main(['help', 'all'], { log: (x) => (text = x) }), 0);
  assert.match(text, /replay/);
  assert.throws(() => parseArgs(['run', '--unknown', 'n']));
  assert.throws(() => parseArgs(['run', '--seed', '1', '--seed', '2']));
});
test('seeded playbook stays within allowed controls; different seeds yield variation', async () => {
  const w = (await loadProject(fileURLToPath(new URL('../examples/skyline.json', import.meta.url))))
    .walks[0];
  const a = makeWalk(w, 19);
  assert.deepEqual(a, makeWalk(w, 19));
  assert.ok(a.steps.filter((x) => x.op === 'click').every((x) => w.controls.includes(x.id)));
  assert.ok(
    new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(makeWalk(w, i).steps))).size > 4,
  );
});
test('failure groups retain representative replay with each symptom', () => {
  const row = {
    generatedFrom: { walk: 'r' },
    id: 'a',
    check: { kind: 'sameText', left: 'selected' },
    results: [{ status: 'fail', observation: { expected: 'A', actual: 'B' } }],
  };
  const g = matrixSummary([row, { ...row, id: 'b' }]);
  assert.deepEqual(g[0].cases, ['a', 'b']);
  assert.equal(g[0].count, 2);
});
