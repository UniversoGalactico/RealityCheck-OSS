import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { assess } from '../src/first-review.mjs';
import { openingReport } from '../src/opening-report.mjs';
import { groupCases, verdict } from '../src/report-verdict.mjs';
import { checkStep, checkRule } from '../src/manifest.mjs';
import { main } from '../src/cli.mjs';

const s = (extra = {}) => ({
  viewport: 390,
  documentWidth: 390,
  overflow: 0,
  measurable: true,
  hints: [],
  brokenImages: [],
  ...extra,
});
test('opening verdict requires stable layout; missing content and external dependencies are never green', () => {
  assert.equal(assess(s(), s(), 0, {}, true).status, 'clear');
  assert.equal(assess(s({ overflow: 2 }), s({ overflow: 2 }), 0, {}, true).status, 'inspect');
  assert.equal(assess(s({ overflow: 1 }), s({ overflow: 1 }), 0, {}, true).status, 'clear');
  assert.equal(assess(s({ overflow: 5 }), s(), 0, {}, true).status, 'incomplete');
  assert.equal(assess(s(), s({ measurable: false }), 0, {}, true).status, 'incomplete');
  assert.equal(assess(s(), s(), 0, { script: 1 }, true).status, 'incomplete');
  assert.equal(assess(s(), s(), 0, { font: 1 }, true).status, 'clear');
  assert.equal(assess(s(), s(), 0, {}, true, { stylesheet: 1 }).status, 'incomplete');
  assert.equal(assess(s(), s(), 1, {}, true).status, 'inspect');
});
test('a stable missing visible image merits inspection; a blocked remote is not called a local defect', () => {
  const v = s({ brokenImages: [{ element: 'img#icon', width: 12, height: 12 }] });
  assert.equal(assess(v, v, 0, {}, true).status, 'inspect');
  assert.equal(assess(v, v, 0, { image: 1 }, true).status, 'incomplete');
});
test('clean/unknown/omitted reports have appropriately scoped tops; data rendered as text', () => {
  const grp = (x) => groupCases(x.map((classification) => ({ classification })));
  assert.match(verdict(grp([])).title, /No checks/);
  assert.match(verdict(grp(['unrecognized'])).title, /not verified/);
  assert.match(verdict(grp(['fixed', 'blocked'])).title, /not verified/);
  assert.match(verdict(grp(['inconclusive', 'finding'])).line, /not verified/);
  assert.match(verdict(grp(['unchanged pass', 'clean'])).title, /2 checks passed/);
  const html = openingReport({
    project: '<script>bad</script>',
    browser: '0',
    scope: 'ordinary',
    results: [
      {
        edition: 'current',
        device: 'small',
        width: 300,
        height: 500,
        status: 'incomplete',
        reasons: ['<b>test</b>'],
        samples: [],
      },
    ],
  });
  assert.ok(!html.includes('<script>bad'));
  assert.match(html, /incomplete/);
  assert.match(html, /&lt;b&gt;/);
});
test('single ordinary keys and bounded Tab routes accepted; chords or general text are rejected', () => {
  for (const k of ['r', 'R', '0', '9', 'ArrowUp', 'Shift+Tab'])
    assert.doesNotThrow(() => checkStep({ op: 'key', key: k }));
  for (const k of ['rr', 'Control+R', 'F12', ' ', null, 1])
    assert.throws(() => checkStep({ op: 'key', key: k }));
  assert.doesNotThrow(() => checkRule({ kind: 'tabReachable', id: 'reset' }));
  for (const maxTabs of [0, 97, 0.5, '8'])
    assert.throws(() => checkRule({ kind: 'tabReachable', id: 'reset', maxTabs }));
});
test('short help hides advanced detail without removing it; meaningless flags reject without changing files', async () => {
  let brief, ref;
  await main(['help'], { log: (x) => (brief = x) });
  await main(['help', 'all'], { log: (x) => (ref = x) });
  assert.ok(brief.split('\n').length < 12);
  assert.match(brief, /review/);
  assert.match(ref, /--strict-build/);
  await assert.rejects(main(['add', 'x', 'y', '--out', 'z']), /--out requires --run/);
  await assert.rejects(main(['review', 'some', 'extra', '--out', 'z']), /Usage/);
  const schema = JSON.parse(
    await fs.readFile(new URL('../schema/realitycheck.schema.json', import.meta.url)),
  );
  assert.match(JSON.stringify(schema), /tabReachable/);
});
