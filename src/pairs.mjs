import { randomStream, hashWord } from './profiles.mjs';
/** Assesses an invariant after each explicitly approved ordered pair in a fresh context.
 * Coverage is about controls in a playbook, never arbitrary DOM or whole-app coverage. */
export function makePair(w, seed, profile, left, right) {
  const n = w.controls.length;
  if (![left, right].every((i) => Number.isInteger(i) && i >= 0 && i < n))
    throw Error('Invalid recorded pair indices');
  if (w.turns[0] > 2 || w.turns[1] < 2)
    throw Error(
      'This playbook does not allow exactly two actions; set turns to include 2 for pair coverage',
    );
  return {
    id: w.id + '-p' + left + 'x' + right + '-s' + seed,
    title: w.title + ' · ' + w.controls[left] + ' → ' + w.controls[right],
    profile,
    condition: w.condition,
    steps: [
      { op: 'click', id: w.controls[left] },
      { op: 'click', id: w.controls[right] },
      ...w.finish,
    ],
    check: w.check,
    generatedFrom: { strategy: 'pairs', walk: w.id, seed, profile, left, right },
  };
}
export function schedulePairs(w, seed, profile, budget) {
  const pairs = [];
  for (let a = 0; a < w.controls.length; a++)
    for (let b = 0; b < w.controls.length; b++) pairs.push([a, b]);
  const rand = randomStream((seed ^ hashWord(w.id)) >>> 0);
  for (let i = pairs.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [pairs[i], pairs[k]] = [pairs[k], pairs[i]];
  }
  return pairs.slice(0, budget).map(([a, b]) => makePair(w, seed, profile, a, b));
}
export function pairCoverage(cases, w) {
  const by = new Map(cases.map((c) => [c.generatedFrom.left + 'x' + c.generatedFrom.right, c]));
  const cells = [];
  for (let a = 0; a < w.controls.length; a++)
    for (let b = 0; b < w.controls.length; b++) {
      const c = by.get(a + 'x' + b);
      cells.push({
        from: w.controls[a],
        to: w.controls[b],
        case: c?.id ?? null,
        classification: c?.classification ?? 'not scheduled',
        evaluated: c
          ? c.results.every((r) => ['pass', 'fail'].includes(r.status)) &&
            c.classification !== 'unconfirmed'
          : false,
      });
    }
  return {
    strategy: 'fresh-context directed pairs',
    controls: w.controls,
    possible: cells.length,
    scheduled: cases.length,
    evaluated: cells.filter((c) => c.evaluated).length,
    cells,
  };
}
export function coverageHtml(data) {
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
    );
  const table = data.controls
    .map(
      (from, i) =>
        '<tr><th scope="row">' +
        esc(from) +
        '</th>' +
        data.controls
          .map((to, j) => {
            const c = data.cells[i * data.controls.length + j],
              val = esc(c.classification);
            return (
              '<td class="' +
              (c.evaluated ? 'checked' : 'unknown') +
              '">' +
              (c.case
                ? '<a href="index.html#case-' + encodeURIComponent(c.case) + '">' + val + '</a>'
                : val) +
              '</td>'
            );
          })
          .join('') +
        '</tr>',
    )
    .join('');
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RealityCheck · Pair coverage</title><style>body{font:16px/1.5 system-ui;background:#112027;color:#ecf4ed;margin:4vw}table{border-collapse:collapse}td,th{padding:.65em;border:1px solid #526665;text-align:left}.checked{background:#234239}.unknown{color:#ddd1ab}.scroll{overflow-x:auto}a{color:#b2edc8}</style><p><a href="index.html">← Evidence report</a></p><h1>Ordered interaction coverage</h1><p><strong>' +
    data.evaluated +
    ' / ' +
    data.possible +
    '</strong> approved ordered pairs evaluated on both builds. ' +
    data.scheduled +
    ' scheduled. Not all app states or longer action sequences are covered.</p><div class="scroll"><table><caption>Rows: first input. Columns: second input. Each pair starts from a clean context.</caption><thead><tr><th>From / to</th>' +
    data.controls.map((k) => '<th scope="col">' + esc(k) + '</th>').join('') +
    '</tr></thead><tbody>' +
    table +
    '</tbody></table></div></html>'
  );
}
