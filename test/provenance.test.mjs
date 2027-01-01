import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAssets } from '../src/provenance.mjs';
const receipt = (paths, mutated = [], overflow = false) => ({ paths, mutated, overflow });
test('asset receipts do not mistake extra or unrequested optional assets for changed bytes', () => {
  const r = compareAssets(
    receipt({ '/a': '1', '/omitted': '2' }),
    receipt({ '/a': '1', '/new': '3' }),
  );
  assert.equal(r.status, 'matching observed paths');
  assert.deepEqual(r.notRequestedThisTime, ['/omitted']);
  assert.deepEqual(r.notInReference, ['/new']);
});
test('receipts distinguish mutation, incomplete coverage and old recordings', () => {
  assert.equal(compareAssets(null, receipt({ '/a': '1' })).status, 'unavailable');
  assert.equal(compareAssets(receipt({ '/a': '1' }), receipt({ '/a': '2' })).status, 'changed');
  assert.equal(
    compareAssets(receipt({ '/a': '1' }), receipt({ '/a': '1' }, ['/a'])).status,
    'changed',
  );
  assert.equal(
    compareAssets(receipt({ '/a': '1' }, [], true), receipt({ '/a': '1' })).status,
    'partial',
  );
});
