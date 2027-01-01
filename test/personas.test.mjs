import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileProfiles, PROFILES, sampleSteps } from '../src/profiles.mjs';
import { makeWalk } from '../src/walks.mjs';
import { loadProject } from '../src/manifest.mjs';
test('custom personas use actual tempos and a bounded activation mode; no dynamic programming', () => {
  const map = compileProfiles({
      'arrow-pilot': {
        base: 'competitive',
        paceMs: [7, 7],
        repeatChance: 1,
        activation: 'keyboard',
      },
    }),
    s = sampleSteps([{ op: 'click', id: 'a' }], 'arrow-pilot', 88, map);
  assert.equal(s[0].paceMs, 7);
  assert.equal(s[0].modality, 'keyboard');
  assert.deepEqual(s, sampleSteps([{ op: 'click', id: 'a' }], 'arrow-pilot', 88, map));
  assert.equal(Object.hasOwn(PROFILES, 'arrow-pilot'), false);
});
test('different declared revisit rates produce measurably different plans, independent of the environment', () => {
  const m = compileProfiles({
      stay: { base: 'relaxed', repeatChance: 1 },
      change: { base: 'relaxed', repeatChance: 0 },
    }),
    w = { id: 'p', title: 'p', turns: [10, 10], controls: ['a', 'b', 'c'], finish: [] };
  for (let seed = 0; seed < 12; seed++) {
    const a = makeWalk(w, seed, 'stay', undefined, m).steps.map((s) => s.id),
      b = makeWalk(w, seed, 'change', undefined, m).steps.map((s) => s.id);
    assert.equal(new Set(a).size, 1);
    assert.ok(b.slice(1).every((v, i) => v !== b[i]));
  }
});
test('persona cannot override defaults, splice unknown action properties or exceed timing bounds', () => {
  for (const input of [
    { chaotic: { base: 'relaxed' } },
    { x: { base: 'unknown' } },
    { x: { base: 'keyboard', paceMs: [7, 6] } },
    { x: { base: 'relaxed', repeatChance: 1.01 } },
    { x: { base: 'relaxed', eval: 'external' } },
    { x: { base: 'relaxed', activation: 'other' } },
  ])
    assert.throws(() => compileProfiles(input));
});
test('public holdout manifest loads its declared custom persona', async () => {
  const p = await loadProject(
    fileURLToPath(new URL('../examples/shiftboard.json', import.meta.url)),
  );
  assert.deepEqual(p.profiles['fast-repeat'].pace, [2, 22]);
});
