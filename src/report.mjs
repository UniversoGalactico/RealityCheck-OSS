import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { handoffFiles } from './handoff.mjs';
import {
  evidenceDetail,
  timelineHtml,
  scopeHtml,
  individualFrames,
  assetReceipts,
} from './report-details.mjs';
import { groupCases, verdict } from './report-verdict.mjs';
const css = readFileSync(new URL('./templates/report.css', import.meta.url), 'utf8');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const val = (x) => (typeof x === 'object' ? JSON.stringify(x) : String(x ?? ''));
const chip = (s) =>
  '<span class="chip ' +
  ({
    pass: 'good',
    clean: 'good',
    fixed: 'good',
    fail: 'bad',
    finding: 'bad',
    regression: 'bad',
    'still failing': 'bad',
    blocked: 'warn',
    unconfirmed: 'warn',
    inconclusive: 'warn',
  }[s] ?? 'quiet') +
  '">' +
  esc(s) +
  '</span>';
export function summaryLine(o) {
  if (o.environmentLimit) return o.description;
  if (o.reason || o.description) return o.reason ?? o.description;
  const actual = o.actual;
  if (Number.isFinite(actual?.documentWidth) && Number.isFinite(actual?.viewport)) {
    const diff = actual.documentWidth - actual.viewport;
    return (
      'Document width ' +
      actual.documentWidth +
      ' px in a ' +
      actual.viewport +
      ' px viewport' +
      (diff > 1 ? ' (' + diff + ' px wider).' : '; fits within tolerance.')
    );
  }
  if (Array.isArray(actual) && actual.length === 0 && o.expected === 'No uncaught page exceptions')
    return 'No uncaught page exceptions observed.';
  return 'Expected ' + val(o.expected) + ' · observed ' + val(actual);
}
function observation(r) {
  const o = r.observation ?? {},
    a = r.artifacts ?? {},
    line = summaryLine(o),
    im = a['frames.png'] ?? a['geometry.svg'] ?? a['final.png'];
  return (
    '<section class="shot"><div class="row"><strong>' +
    esc(r.variant) +
    '</strong>' +
    chip(r.status) +
    '</div><p>' +
    esc(line) +
    '</p>' +
    (im
      ? '<a href="' +
        esc(im) +
        '"><img loading="lazy" src="' +
        esc(im) +
        '" alt="' +
        esc(r.variant) +
        ' browser evidence"></a>'
      : '') +
    '<details class="technical"><summary>Technical evidence</summary>' +
    (r.environment?.length
      ? '<p>Environment note: ' +
        esc(r.environment.join(', ')) +
        ' was restricted by browser policy. A passing local assertion does not prove the whole app works.</p>'
      : '') +
    evidenceDetail(o) +
    individualFrames(r) +
    assetReceipts(r) +
    timelineHtml(r) +
    (a['trace.zip'] ? '<a href="' + esc(a['trace.zip']) + '">Local Playwright trace</a>' : '') +
    '</details></section>'
  );
}
function card(c, open = false) {
  const red = c.reduction,
    links = c.exports ?? {},
    seq = red?.verified ? red.steps : (c.steps ?? []);
  const witness = seq.length
    ? seq.map((s) => s.op + (s.id ? ' ' + s.id : s.key ? ' ' + s.key : '')).join(' → ')
    : 'Opening screen; no inputs.';
  const repeat = c.confirmation
    ? '<p class="repeat">Repeat check: <b>' +
      (c.confirmation.stable ? 'consistent' : 'not consistent') +
      '</b> · ' +
      Object.entries(c.confirmation.variants ?? {})
        .map(([k, v]) => esc(k) + ': ' + esc(v.statuses.join(' / ')))
        .join(' · ') +
      (c.confirmation.firstDivergence?.artifacts?.['final.png']
        ? ' · <a href="' +
          esc(c.confirmation.firstDivergence.artifacts['final.png']) +
          '">First differing screenshot</a>'
        : '') +
      '</p>'
    : '';
  const download = [
    ['replay', 'Replay JSON'],
    ['spec', 'Playwright test'],
    ['portable', 'Independent spec'],
  ]
    .filter(([k]) => links[k])
    .map(([k, n]) => '<a href="' + esc(links[k]) + '">' + n + '</a>')
    .join(' · ');
  return (
    '<details class="case" id="case-' +
    esc(c.id) +
    '"' +
    (open ? ' open' : '') +
    '><summary>' +
    chip(c.classification) +
    '<span class="summary-name">' +
    esc(c.title) +
    '</span></summary><div class="case-body"><p class="case-meta">' +
    esc(c.profile) +
    ' tester · ' +
    esc(c.condition) +
    '</p><div class="shots">' +
    (c.results ?? []).map(observation).join('') +
    '</div>' +
    repeat +
    '<details class="repro"><summary>Replay this check' +
    (red?.verified
      ? ' · ' + red.retained + ' verified step' + (red.retained === 1 ? '' : 's')
      : '') +
    '</summary><p>' +
    esc(witness) +
    '</p>' +
    (red
      ? '<p class="muted">' +
        (red.verified
          ? 'Verified reduction: ' + red.original + ' → ' + red.retained + ' steps.'
          : 'A shorter witness was not verified; full inputs are retained.') +
        '</p>'
      : '') +
    '<p>' +
    download +
    '</p></details></div></details>'
  );
}
export function reportHtml(r) {
  const g = groupCases(r.cases),
    v = verdict(g);
  let primary = true;
  const sections = [];
  for (const [k, title] of [
    ['attention', 'Needs attention'],
    ['unknown', 'Not verified'],
    ['fixed', 'Changed from failing to passing'],
    ['clean', 'Passing checks'],
  ]) {
    const cs = g[k];
    if (!cs.length) continue;
    if (k === 'clean' && !primary) {
      sections.push(
        '<details class="fold"><summary>' +
          title +
          ' (' +
          cs.length +
          ')</summary><div class="foldinner">' +
          cs.map((c) => card(c)).join('') +
          '</div></details>',
      );
      continue;
    }
    sections.push(
      '<section class="segment"><h2>' +
        title +
        '</h2>' +
        cs.map((c, i) => card(c, primary && i === 0 && k !== 'clean')).join('') +
        '</section>',
    );
    primary = false;
  }
  const variantList = (r.variants ?? []).map(esc).join(' → ');
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>' +
    esc(v.title) +
    ' · ' +
    esc(r.projectName) +
    ' · RealityCheck</title><style>' +
    css +
    '</style></head><body><main><div class="brand"><b aria-hidden="true">R</b><strong>RealityCheck</strong> / ' +
    esc(r.projectName) +
    '</div><header class="hero ' +
    v.tone +
    '"><div class="eyebrow">BROWSER CHECK · ' +
    esc(variantList || r.mode) +
    '</div><h1>' +
    esc(v.title) +
    '</h1><p>' +
    esc(v.line) +
    '</p></header>' +
    sections.join('') +
    '<details class="run-info"><summary>Run context &amp; coverage</summary><div class="tools-body"><p>' +
    esc(r.mode) +
    ' · seed ' +
    esc(r.seed) +
    ' · Chromium ' +
    esc(r.browserVersion) +
    '</p>' +
    scopeHtml(r) +
    (r.coverage ? '<p><a href="coverage.html">Full ordered-pair grid</a></p>' : '') +
    '</div></details><details class="tools"><summary>Exports for developers</summary><div class="tools-body"><a href="TRIAGE.md">Triage brief</a><a href="handoff.json">Agent handoff</a><a href="junit.xml">JUnit XML</a><a href="run.json">Run JSON</a></div></details><footer>Passing checks describe only the screens and interactions that ran. Screenshots are local evidence, not a continuous recording.</footer></main></body></html>'
  );
}
export async function writeReport(out, r) {
  await handoffFiles(out, r);
  await fs.writeFile(path.join(out, 'run.json'), JSON.stringify(r, null, 2) + '\n');
  await fs.writeFile(path.join(out, 'index.html'), reportHtml(r));
}
