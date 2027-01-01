import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadProject } from '../src/manifest.mjs';
import { writeStarter } from '../src/init.mjs';
import { analyzePulse } from '../src/visual.mjs';
import { PROFILES, sampleSteps } from '../src/profiles.mjs';
test('unfinished bright pulse yields inconclusive, not pass', () => {
  assert.equal(
    analyzePulse(
      [
        { at: 0, bright: 0.12 },
        { at: 16, bright: 0.09 },
        { at: 32, bright: 1 },
      ],
      { minBrightFraction: 0.94, maxDurationMs: 250 },
    ).status,
    'inconclusive',
  );
});
test('independent static roots point to different genuine builds', async () => {
  const p = await loadProject(fileURLToPath(new URL('../examples/tickets.json', import.meta.url)));
  assert.notEqual(p.variantConfigs.v1.root, p.variantConfigs.v2.root);
  const html = await Promise.all(
    Object.values(p.variantConfigs).map((v) => fs.readFile(path.join(v.root, v.entry), 'utf8')),
  );
  assert.notEqual(html[0], html[1]);
});
test('init writes a runnable manifest without touching existing directory', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-init-'));
  try {
    const dest = path.join(tmp, 'starter');
    await writeStarter(dest);
    const p = await loadProject(path.join(dest, 'project.json'));
    assert.equal(p.name, 'My first RealityCheck');
    await assert.rejects(writeStarter(dest), /already exists/);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
test('bounded chaotic profile is reproducible with variable timing', () => {
  const actions = Array.from({ length: 15 }, () => ({ op: 'click', id: 'a' }));
  const a = sampleSteps(actions, 'chaotic', 211);
  assert.deepEqual(a, sampleSteps(actions, 'chaotic', 211));
  assert.ok(new Set(a.map((s) => s.paceMs)).size >= 8);
  assert.ok(a.every((s) => s.paceMs <= PROFILES.chaotic.pace[1]));
});

import { canonical } from '../src/canonical.mjs';
import { main } from '../src/cli.mjs';
test('recording equivalence ignores object key order but not input order', () => {
  assert.equal(canonical({ v: 1, a: { g: 0, f: 2 } }), canonical({ a: { f: 2, g: 0 }, v: 1 }));
  assert.notEqual(canonical([1, 2]), canonical([2, 1]));
});
test('invalid command-specific flags fail before opening a browser', async () => {
  await assert.rejects(main(['compare', '--variant', 'after']), /not used/);
  await assert.rejects(main(['profiles', 'surprise']), /Unexpected/);
});

import { checkStep, checkRule } from '../src/manifest.mjs';
test('mistyped keys and string thresholds do not silently weaken an observation', () => {
  assert.throws(() => checkStep({ op: 'click', id: 'abc', times: 4 }), /unknown action property/);
  assert.throws(
    () => checkRule({ kind: 'noBlankPulse', minBrightFraction: '0.94', maxDurationMs: 200 }),
    /bounds/,
  );
});
