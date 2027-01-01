import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeVisualRule } from '../src/import-visual-rule.mjs';
import { checkRule } from '../src/manifest.mjs';
const a = {
    kind: 'noBlankPulse',
    region: { x: 0.2, y: 0.1, width: 0.7, height: 0.4 },
    minBrightFraction: 0.7,
    minContrastDelta: 0.5,
    maxDurationMs: 300,
  },
  b = {
    kind: 'stableColorSprite',
    region: a.region,
    color: '#00fe22',
    tolerance: 60,
    minPixels: 3,
    maxAreaRatio: 1.4,
    maxAspectRatio: 50,
    maxDurationMs: 1200,
  };
test('Lab exports satisfy the same scoped bounds as the manifest', () => {
  for (const x of [a, b]) {
    assert.equal(decodeVisualRule(x), x);
    checkRule(x);
  }
});
test('Lab rejects extra behavior, invalid bounding boxes, unsafe data types and strange kinds', () => {
  for (const x of [
    null,
    [],
    {},
    { ...a, steps: [] },
    { ...a, path: 'a' },
    { ...a, kind: '__proto__' },
    { ...a, region: { ...a.region, x: 0.4 } },
    { ...a, region: { ...a.region, x: '0.1' } },
    { ...a, region: { ...a.region, width: 0.01 } },
    { ...b, tolerance: 61 },
    { ...b, minPixels: 2 },
    { ...b, maxAreaRatio: 100 },
    JSON.parse('{"kind":"constructor"}'),
  ])
    assert.throws(() => decodeVisualRule(x));
});
