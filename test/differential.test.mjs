import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWatch, usableReading, decide } from '../src/differential.mjs';
const o = (v) => ({ state: 'observed', value: v });
test('observational divergence requires independent agreement within both editions', () => {
  assert.equal(decide([o('a'), o('a')], [o('b'), o('b')]), 'changed');
  assert.equal(decide([o(true), o(true)], [o(true), o(true)]), 'agrees');
  assert.equal(decide([o(0), o(1)], [o(3), o(3)]), 'unstable');
  assert.equal(decide([o(1)], [o(1)]), 'unobservable');
  assert.equal(decide([o('x'), o('x')], [o('y'), { state: 'unobservable' }]), 'unobservable');
});
test('differential watches do not accept code, arbitrary selectors or unbounded reading values', () => {
  assert.deepEqual(parseWatch('count:cards'), { kind: 'count', id: 'cards' });
  for (const s of ['secret:foo', 'text:#anything', 'value:name:other', 'text:'])
    assert.throws(() => parseWatch(s));
  assert.equal(
    usableReading({ kind: 'text' }, { status: 'blocked', observation: { actual: 'foo' } }).state,
    'unobservable',
  );
  assert.equal(
    usableReading({ kind: 'text' }, { status: 'pass', observation: { actual: 'x'.repeat(190) } })
      .state,
    'unobservable',
  );
  assert.equal(
    usableReading({ kind: 'checked' }, { status: 'fail', observation: { actual: false } }).value,
    false,
  );
});
