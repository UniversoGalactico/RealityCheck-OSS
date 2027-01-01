import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { validateControls, selectedBindings } from '../src/locators.mjs';
import { aliasFor } from '../src/scout.mjs';
import { checkRule, checkStep } from '../src/manifest.mjs';
import { makePair, schedulePairs, pairCoverage, coverageHtml } from '../src/pairs.mjs';
import { confirmSummary, sameObservation } from '../src/confirm.mjs';
import { brightFraction, analyzePulse, contactSheet } from '../src/visual.mjs';
import { analyzeGeometry, geometrySvg } from '../src/geometry.mjs';
import { junit, fieldGuide } from '../src/handoff.mjs';
import { makeJourney } from '../src/recipes.mjs';
import { validateObservation } from '../src/approve.mjs';
const w = {
  id: 'walk',
  title: 'Visit two items',
  controls: ['a', 'b', 'c'],
  turns: [2, 3],
  finish: [{ op: 'settle' }],
  check: { kind: 'noPageErrors' },
  condition: 'desktop',
  profile: 'relaxed',
};
const demo = {
  controls: { a: { role: 'button', name: 'First' }, b: { domId: 'box' } },
  conditions: { desktop: { viewport: { width: 800, height: 600 } } },
};
const p = {
  schema: 1,
  type: 'realitycheck-journey',
  id: 'choice',
  title: 'A choice is shown',
  profile: 'relaxed',
  condition: 'desktop',
  steps: [{ op: 'click', id: 'a' }],
  check: { kind: 'text', id: 'b', value: 'Ready' },
  bindings: demo.controls,
};
test('roles, public IDs, class, and exact text validate without accepting general selector code', () => {
  validateControls({
    go: { role: 'button', name: 'Go' },
    x: { className: 'chip' },
    y: { text: 'New Game' },
    z: { domId: 'v:3' },
  });
  for (const c of [
    { css: 'main' },
    { className: 'li + button' },
    { domId: '"' },
    { role: 'button', name: 'A', index: 1 },
    { role: 'a-brand-new-role', name: 'Any' },
  ])
    assert.throws(() => validateControls({ x: c }));
});
test('alias generation survives collisions, accent differences, and prototype-shaped strings', () => {
  const used = new Set();
  const keys = ['Café', 'Cafe', 'constructor', '__proto__', '', '改'].map((x) => aliasFor(x, used));
  assert.equal(new Set(keys).size, keys.length);
  assert(!keys.includes('constructor'));
  assert(keys.every((k) => /^[a-z0-9-]+$/.test(k)));
});
test('exported bindings contain only actually observed or interacted selectors', () =>
  assert.deepEqual(
    selectedBindings({ ...demo.controls, unused: { domId: 'z' } }, [{ op: 'click', id: 'a' }], {
      kind: 'sameText',
      left: 'b',
      right: 'c',
    }),
    demo.controls,
  ));
test('form steps and new conditions reject unbounded values, arbitrary keys, incorrect counts and non-Booleans', () => {
  for (const step of [
    { op: 'fill', id: 'a', value: 'x' },
    { op: 'select', id: 'a', value: '2' },
    { op: 'key', key: 'Shift+Tab' },
  ])
    checkStep(step);
  for (const step of [
    { op: 'fill', id: 'a', value: 'x'.repeat(181) },
    { op: 'key', key: 'Unknown' },
  ])
    assert.throws(() => checkStep(step));
  for (const c of [
    { kind: 'count', id: 'a', value: 2 },
    { kind: 'checked', id: 'a', value: false },
    { kind: 'pageFits' },
  ])
    checkRule(c);
  for (const c of [
    { kind: 'count', id: 'a', value: 1.1 },
    { kind: 'checked', id: 'a', value: 'true' },
  ])
    assert.throws(() => checkRule(c));
});
test('explicit recipe with a renamed binding is rejected, not silently reinterpreted', () => {
  assert.equal(makeJourney(p, demo).id, 'choice');
  assert.throws(() => makeJourney({ ...p, bindings: { a: { domId: 'novel' } } }, demo));
});
test('approval observes only a finite, typed set of public values', () => {
  const o = { ...p, type: 'realitycheck-observation', observe: { id: 'b', kind: 'text' } };
  delete o.check;
  assert.deepEqual(validateObservation(o, demo), demo.controls);
  assert.throws(() => validateObservation({ ...o, observe: { kind: 'arbitrary', id: 'b' } }, demo));
});
test('pair planner covers every self/directed edge once and never touches an unapproved control', () => {
  const plan = schedulePairs(w, 191, 'chaotic', 30);
  assert.equal(plan.length, 9);
  const all = plan.map((x) =>
    x.steps
      .slice(0, 2)
      .map((a) => a.id)
      .join('/'),
  );
  assert.equal(new Set(all).size, 9);
  assert(all.includes('a/a') && all.includes('a/b') && all.includes('b/a'));
  assert.deepEqual(plan, schedulePairs(w, 191, 'chaotic', 30));
  assert.notDeepEqual(plan, schedulePairs(w, 192, 'chaotic', 30));
  assert.throws(() => makePair(w, 1, 'chaotic', 9, 0));
  assert.throws(() => schedulePairs({ ...w, turns: [3, 4] }, 1, 'chaotic', 4));
});
test('bounded pair coverage differentiates untested, blocked and evaluated', () => {
  const p = schedulePairs(w, 0, 'relaxed', 2).map((x, i) => ({
    ...x,
    classification: i ? 'blocked' : 'unchanged pass',
    results: [{ status: i ? 'blocked' : 'pass' }],
  }));
  const cov = pairCoverage(p, w);
  assert.equal(cov.scheduled, 2);
  assert.equal(cov.evaluated, 1);
  assert.equal(cov.possible, 9);
  assert.equal(cov.cells.filter((c) => c.classification === 'not scheduled').length, 7);
  assert(coverageHtml(cov).includes('#case-'));
});
test('recurrence distinguishes different failures from the same status', () => {
  const a = { status: 'fail', observation: { expected: 'A', actual: 'B' } },
    b = { status: 'fail', observation: { expected: 'A', actual: 'C' } };
  assert(!sameObservation(a, b));
  assert.equal(confirmSummary(a, [a, b]).stable, false);
  assert.equal(confirmSummary(a, [a, a]).stable, true);
});
test('normalized region reads its own pixels, not the surrounding body', () => {
  const im = new PNG({ width: 40, height: 40 });
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 40; x++) {
      const i = (y * 40 + x) * 4,
        white = x < 20 ? 255 : 0;
      im.data.set([white, white, white, 255], i);
    }
  assert.equal(brightFraction(im), 0.5);
  assert.equal(brightFraction(im, { x: 0, y: 0, width: 0.5, height: 1 }), 1);
  assert.equal(brightFraction(im, { x: 0.5, y: 0, width: 0.5, height: 1 }), 0);
  const buf = contactSheet([PNG.sync.write(im)], { x: 0, y: 0, width: 0.5, height: 1 });
  assert.equal(PNG.sync.read(buf).width, 310);
});
test('invalid rectangular regions and almost-flat brightness changes do not silently become defects', () => {
  const base = { kind: 'noBlankPulse', minBrightFraction: 0.8, maxDurationMs: 220 };
  for (const region of [
    { x: 0.9, y: 0, width: 0.4, height: 1 },
    { x: 0, y: 0, width: 0.01, height: 1 },
    { x: 0, y: 0, width: 0.5, height: NaN },
  ])
    assert.throws(() => checkRule({ ...base, region }));
  const f = [0.79, 0.81, 0.75].map((bright, i) => ({ at: i * 16, bright }));
  assert.equal(analyzePulse(f, base).status, 'fail');
  assert.equal(analyzePulse(f, { ...base, minContrastDelta: 0.2 }).status, 'pass');
});
test('temporary constant-area deformation is different from moving without changing shape', () => {
  const f = (i, w, h) => ({ at: i * 16, width: w, height: h, visible: true, x: 20 + i, y: 10 });
  const frames = [f(0, 10, 10), f(1, 10, 10), f(2, 20, 5), f(3, 10, 10), f(4, 10, 10)];
  const r = { maxAreaRatio: 2, maxDurationMs: 160 };
  assert.equal(analyzeGeometry(frames, r).status, 'pass');
  assert.equal(analyzeGeometry(frames, { ...r, maxAspectRatio: 2 }).status, 'fail');
  assert.equal(
    analyzeGeometry(
      frames.map((s, i) => f(i, 10, 10)),
      { ...r, maxAspectRatio: 2 },
    ).status,
    'pass',
  );
  assert(geometrySvg(frames, [1, 2, 3], true).includes('RELATIVE ASPECT'));
});
test('CI handoff represents blocked results as errors and a demonstrated fix as passing', () => {
  const c = (id, classification) => ({
    id,
    title: id,
    classification,
    steps: [],
    results: [{ variant: 'base', status: 'pass', durationMs: 1 }],
    check: { kind: 'pageFits' },
  });
  const report = {
    projectName: 'A & B',
    cases: [c('x', 'blocked'), c('y', 'regression'), c('z', 'fixed'), c('f', 'unconfirmed')],
    summary: {},
    seed: 0,
  };
  const j = junit(report);
  assert(j.includes('tests="4" failures="1" errors="2"'));
  assert(j.includes('A &amp; B'));
  assert.equal(fieldGuide(report).findings[0].classification, 'regression');
});
