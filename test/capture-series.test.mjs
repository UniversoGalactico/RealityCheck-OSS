import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeColorSprite } from '../src/color-sprite.mjs';
const old = JSON.parse(
  fs.readFileSync(
    new URL('../evidence/visual-lab/initial-authoring-inconclusive.json', import.meta.url),
    'utf8',
  ),
);
const rule = { maxAreaRatio: 1.8, maxAspectRatio: 2, maxDurationMs: 380 };
test('The archived desktop user journey separates CDP downscaling from actual deformation', () => {
  for (const r of old.edition) {
    const frames = r.observation.coverage.frames,
      v = analyzeColorSprite(frames, rule);
    assert.equal(v.status, r.edition === 'before' ? 'fail' : 'pass');
    if (v.context) {
      for (const i of v.context) assert.equal(frames[i].source, 'compositor');
      assert(v.msToRecovery > 0 && v.msToRecovery <= rule.maxDurationMs);
    }
  }
});
test('A plausible change at a rasterization boundary is neither a defect nor enough frames to certify a pass', () => {
  const f = old.edition[1].observation.coverage.frames;
  assert.equal(
    analyzeColorSprite(
      f
        .filter((x) => x.source !== 'compositor')
        .concat(f.filter((x) => x.source === 'compositor').slice(0, 1)),
      rule,
    ).status,
    'inconclusive',
  );
  const changed = f.map((x) =>
    x.source === 'ending' ? { ...x, sprite: { state: 'missing' } } : x,
  );
  assert.equal(analyzeColorSprite(changed, rule).status, 'inconclusive');
});
