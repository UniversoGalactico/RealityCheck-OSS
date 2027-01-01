import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { sampleColorSprite, analyzeColorSprite } from '../src/color-sprite.mjs';
import { checkRule } from '../src/manifest.mjs';
const rule = {
  kind: 'stableColorSprite',
  region: { x: 0, y: 0, width: 1, height: 1 },
  color: '#23ce9a',
  tolerance: 10,
  minPixels: 5,
  maxAreaRatio: 2,
  maxAspectRatio: 2,
  maxDurationMs: 170,
};
function draw(w = 240, h = 120, rects = []) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < p.data.length; i += 4) {
    p.data.set([12, 20, 23, 255], i);
  }
  for (const [x, y, r, s, ...rgb] of rects) {
    const col = rgb.length ? rgb : [35, 206, 154, 255];
    for (let j = Math.round(h * y); j < Math.round(h * (y + s)); j++)
      for (let i = Math.round(w * x); i < Math.round(w * (x + r)); i++)
        p.data.set(col, (j * w + i) * 4);
  }
  return p;
}
const box = [0.2, 0.3, 0.1, 0.2],
  move = [0.5, 0.3, 0.1, 0.2],
  stretch = [0.2, 0.3, 0.2, 0.1];
const obs = (rects, i, w = 240) => ({
  at: i * 20,
  sprite: sampleColorSprite(draw(w, w / 2, rects), rule),
});
test('normalization makes a sprite in endpoint and compositor images agree', () => {
  const a = obs([box], 0, 960),
    b = obs([box], 1, 480);
  assert.equal(a.sprite.state, 'seen');
  assert.deepEqual(a.sprite.box, b.sprite.box);
  assert.equal(a.sprite.pixels, b.sprite.pixels);
});
test('comparable competing blobs abstain, while isolated specks do not cause an identity switch', () => {
  assert.equal(obs([box, move], 0).sprite.state, 'ambiguous');
  assert.equal(obs([box, [0.02, 0.02, 0.01, 0.01]], 0).sprite.state, 'seen');
  assert.equal(obs([], 0).sprite.state, 'missing');
});
test('opt-in RGB bounds, transparency and ROI are respected', () => {
  const local = { ...rule, region: { x: 0.55, y: 0, width: 0.4, height: 1 } };
  assert.equal(sampleColorSprite(draw(240, 120, [box]), local).state, 'missing');
  assert.equal(obs([[0.2, 0.3, 0.1, 0.2, 37, 208, 152, 255]], 0).sprite.state, 'seen');
  assert.equal(obs([[0.2, 0.3, 0.1, 0.2, 35, 206, 154, 100]], 0).sprite.state, 'missing');
});
test('capture separates short visibility and shape excursions from a simple translation', () => {
  let r = analyzeColorSprite([obs([box], 0), obs([], 1), obs([box], 2)], rule);
  assert.equal(r.status, 'fail');
  assert.match(r.description, /visibility/);
  r = analyzeColorSprite([obs([box], 0), obs([stretch], 1), obs([box], 2)], rule);
  assert.equal(r.status, 'fail');
  assert.match(r.description, /shape/);
  assert.equal(
    analyzeColorSprite([obs([box], 0), obs([move], 1), obs([move], 2)], rule).status,
    'pass',
  );
});
test('missing baseline, ambiguous identity and incomplete recovery never silently pass', () => {
  for (const f of [
    [obs([], 0), obs([], 1), obs([], 2)],
    [obs([box, move], 0), obs([box, move], 1), obs([box, move], 2)],
    [obs([box], 0), obs([box], 1), obs([], 2)],
  ])
    assert.equal(analyzeColorSprite(f, rule).status, 'inconclusive');
});
test('color observations reject arbitrary palettes or resource-unbounded tolerances', () => {
  checkRule(rule);
  for (const changes of [
    { color: 'lime' },
    { tolerance: 61 },
    { minPixels: 2000 },
    { region: { x: 1, y: 0, width: 0.1, height: 0.1 } },
  ])
    assert.throws(() => checkRule({ ...rule, ...changes }));
});
