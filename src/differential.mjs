/** Observational differential testing; does not assert that all changes are defects. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createLab, exercise } from './runner.mjs';
import { loadProject, validId } from './manifest.mjs';
import { sampleSteps, hashWord } from './profiles.mjs';
import { schedulePairs } from './pairs.mjs';
import { selectedBindings } from './locators.mjs';
export function parseWatch(raw) {
  const [kind, id, ...more] = String(raw ?? '').split(':');
  if (more.length || !['text', 'value', 'checked', 'count'].includes(kind) || !validId(id))
    throw Error(
      'Supply one explicitly approved --watch text:CONTROL, value:CONTROL, checked:CONTROL or count:GROUP',
    );
  return { kind, id };
}
export function usableReading(o, result) {
  const v = result.observation?.actual;
  if (!['fail', 'pass'].includes(result.status))
    return { state: 'unobservable', reason: result.observation?.reason ?? result.status };
  if (
    o.kind === 'checked'
      ? typeof v === 'boolean'
      : o.kind === 'count'
        ? Number.isInteger(v) && v >= 0 && v <= 10000
        : typeof v === 'string' && v.length <= 180 && (o.kind !== 'text' || v.trim().length > 0)
  )
    return { state: 'observed', value: v };
  return {
    state: 'unobservable',
    reason: 'Public value is empty, unsupported or exceeds the approved literal limit',
  };
}
export function decide(a, b) {
  if (
    !a.length ||
    a.length !== b.length ||
    a.length < 2 ||
    [...a, ...b].some((v) => v.state !== 'observed')
  )
    return 'unobservable';
  if ([a, b].some((g) => g.some((x) => x.value !== g[0].value))) return 'unstable';
  return a[0].value === b[0].value ? 'agrees' : 'changed';
}
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
function dashboard(d) {
  return (
    "<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content=\"width=device-width, initial-scale=1\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';style-src 'unsafe-inline';img-src 'self' data:;base-uri 'none'\"><title>Behavior differences · RealityCheck</title><style>body{margin:0;background:#0d1924;color:#e1eef6;font:16px/1.55 system-ui}main{max-width:900px;margin:auto;padding:clamp(16px,5vw,54px)}small,a{color:#91e1c5}h1{font-size:clamp(32px,6vw,64px);line-height:1;margin:.3em 0}.row{background:#162837;border:1px solid #375165;border-radius:15px;padding:20px;margin:15px 0}.row h2{font-size:20px}.changed{border-left:5px solid #ffe096}.unstable,.unobservable{border-left:5px solid #98b4ff}.agrees{border-left:5px solid #75d8b7}code{overflow-wrap:anywhere}img{width:48%;max-height:230px;object-fit:contain}</style><main><small>REALITYCHECK / REVIEW QUEUE</small><h1>What changed?</h1><p>" +
    esc(d.project) +
    ' · ' +
    esc(d.watch.kind + ':' + d.watch.id) +
    ' · ' +
    d.repeats +
    ' fresh contexts per edition for each action path.</p><p><b>A stable difference is a question, not a bug.</b> The first edition is a reference, not an oracle. Review intended product changes before importing any suggested assertion. An unstable or unavailable reading never creates a proposed test.</p>' +
    d.rows
      .map(
        (r) =>
          '<section class="row ' +
          r.decision +
          '"><small>' +
          r.decision.toUpperCase() +
          '</small><h2>' +
          esc(r.title) +
          '</h2><p>' +
          esc(d.reference) +
          ': <code>' +
          esc(JSON.stringify(r.readings.reference.map((x) => x.value ?? x.reason))) +
          '</code><br>' +
          esc(d.candidate) +
          ': <code>' +
          esc(JSON.stringify(r.readings.candidate.map((x) => x.value ?? x.reason))) +
          '</code></p>' +
          (r.recipe
            ? '<p><a href="' + esc(r.recipe) + '">Review proposed regression recipe</a></p>'
            : '') +
          (r.images ?? [])
            .map(
              (im, i) =>
                '<a href="' +
                esc(im) +
                '"><img src="' +
                esc(im) +
                '" alt="Last frame of ' +
                (i === 0 ? 'reference' : 'candidate') +
                '"></a>',
            )
            .join('') +
          '</section>',
      )
      .join('') +
    '<p><a href="diff.json">Machine-readable observations</a></p></main></html>'
  );
}
export async function diff(local, v, out, log = console.log) {
  const p = await loadProject(local),
    o = parseWatch(v.watch),
    a = v.before,
    b = v.after;
  if (!a || !b || a === b || ![a, b].every((x) => Object.hasOwn(p.variants, x)))
    throw Error('Explicitly name distinct --before REFERENCE and --after CANDIDATE editions');
  if (Boolean(v.walk) === Boolean(v.case))
    throw Error('Choose exactly one authorized --walk or --case');
  const number = (raw, def, lo, hi) => {
    const n = raw ?? def;
    if (!/^\d+$/.test(String(n)) || Number(n) < lo || Number(n) > hi)
      throw Error('Numeric budget out of range ' + lo + '–' + hi);
    return Number(n);
  };
  const n = number(v.repeats, 2, 2, 5),
    seed = number(v.seed, 2027, 0, 4294967295),
    budget = number(v.budget, 4, 1, 12);
  let plans;
  if (v.walk) {
    const w = p.walks?.find((x) => x.id === v.walk);
    if (!w) throw Error('Unknown approved playbook');
    plans = schedulePairs(w, seed, v.profile ?? w.profile, budget);
  } else {
    const j = p.journeys.find((x) => x.id === v.case);
    if (!j) throw Error('Unknown approved journey');
    if (v.budget !== undefined) throw Error('--budget applies to ordered playbooks only');
    plans = [j];
  }
  const engine = await createLab(p),
    rows = [];
  try {
    for (let k = 0; k < plans.length; k++) {
      const j = plans[k],
        id = 'diff-' + k,
        condition = v.condition ?? j.condition,
        profile = v.profile ?? j.profile;
      if (!Object.hasOwn(p.conditions, condition) || !Object.hasOwn(p.profiles, profile))
        throw Error('Unknown profile or condition');
      const by = { reference: [], candidate: [] },
        first = {};
      const check = {
        ...o,
        value:
          o.kind === 'count' ? 0 : o.kind === 'checked' ? false : 'RealityCheck public observation',
      };
      for (let i = 0; i < n; i++) {
        const s = (seed ^ hashWord(j.id) ^ i) >>> 0,
          steps = sampleSteps(j.steps, profile, s, p.profiles);
        for (const side of i % 2 ? ['candidate', 'reference'] : ['reference', 'candidate']) {
          const variant = side === 'reference' ? a : b,
            r = await exercise(engine, {
              journey: { check },
              condition,
              variant,
              steps,
              proof: i === 0,
            });
          by[side].push({ seed: s, ...usableReading(o, r) });
          if (!i) first[side] = r.artifacts?.['final.png'];
        }
      }
      const decision = decide(by.reference, by.candidate),
        row = { id, title: j.title, source: j.id, condition, profile, decision, readings: by };
      if (decision === 'changed') {
        const recipeId = ('diff-' + j.id.slice(0, 39) + '-' + o.id.slice(0, 12) + '-' + k).slice(
          0,
          64,
        );
        const recipe = {
          schema: 1,
          type: 'realitycheck-journey',
          id: recipeId,
          title: ('Review: ' + j.title).slice(0, 150),
          condition,
          profile,
          steps: j.steps,
          check: { ...o, value: by.reference[0].value },
          bindings: selectedBindings(p.controls, j.steps, o),
        };
        row.recipe = id + '.recipe.json';
        await fs.writeFile(path.join(out, row.recipe), JSON.stringify(recipe, null, 2) + '\n');
        row.images = [];
        for (const side of ['reference', 'candidate'])
          if (first[side]) {
            const im = id + '-' + side + '.png';
            await fs.writeFile(path.join(out, im), first[side]);
            row.images.push(im);
          }
      }
      rows.push(row);
      log(decision.padEnd(13) + j.id);
    }
  } finally {
    await engine.close();
  }
  const summary = Object.fromEntries(
    ['agrees', 'changed', 'unstable', 'unobservable'].map((k) => [
      k,
      rows.filter((r) => r.decision === k).length,
    ]),
  );
  const d = {
    schema: 1,
    type: 'public-state-difference',
    project: p.name,
    reference: a,
    candidate: b,
    watch: o,
    repeats: n,
    browser: engine.version,
    seed,
    summary,
    rows,
  };
  await fs.writeFile(path.join(out, 'diff.json'), JSON.stringify(d, null, 2) + '\n');
  await fs.writeFile(path.join(out, 'index.html'), dashboard(d));
  log('Review differences (changes are not automatically bugs): ' + path.join(out, 'index.html'));
  return summary.unstable || summary.unobservable ? 2 : 0;
}
