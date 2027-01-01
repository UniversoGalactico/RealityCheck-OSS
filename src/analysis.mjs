import path from 'node:path';
import fs from 'node:fs/promises';
import { confirmJourney } from './confirm.mjs';
import { exercise } from './runner.mjs';
import { sampleSteps, hashWord } from './profiles.mjs';
import { matchesFailure, reduceSteps } from './minimize.mjs';

export async function saveEvidence(root, key, outcome) {
  const relDir = path.join('artifacts', key, outcome.variant),
    dir = path.join(root, relDir);
  const { artifacts, ...rest } = outcome;
  const links = {};
  for (const [name, bytes] of Object.entries(artifacts ?? {})) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), bytes);
    links[name] = path.posix.join('artifacts', key, outcome.variant, name);
  }
  return { ...rest, artifacts: links };
}
export function classify(outcomes) {
  if (outcomes.length === 1)
    return { pass: 'clean', fail: 'finding', blocked: 'blocked', inconclusive: 'inconclusive' }[
      outcomes[0].status
    ];
  const [old, next] = outcomes.map((x) => x.status);
  if (old === 'blocked' || next === 'blocked') return 'blocked';
  if (old === 'inconclusive' || next === 'inconclusive') return 'inconclusive';
  if (old === 'fail' && next === 'pass') return 'fixed';
  if (old === 'pass' && next === 'fail') return 'regression';
  if (old === 'fail' && next === 'fail') return 'still failing';
  return 'unchanged pass';
}
export async function analyzeJourney(lab, j, opts) {
  const condition = opts.condition ?? j.condition,
    profile = opts.profile ?? j.profile;
  const seed =
    (opts.seed ^
      hashWord(
        j.generatedFrom ? [j.generatedFrom.walk, j.generatedFrom.seed, profile].join('|') : j.id,
      )) >>>
    0;
  const steps = sampleSteps(j.steps, profile, seed, lab.project.profiles),
    results = [],
    key = j.id;
  for (const variant of opts.variants)
    results.push(
      await exercise(lab, {
        journey: j,
        variant,
        condition,
        steps,
        proof: true,
        trace: opts.trace === true,
      }),
    );
  const classification = classify(results);
  const record = {
    generatedFrom: j.generatedFrom ?? null,
    id: j.id,
    title: j.title,
    profile,
    condition,
    seed,
    check: j.check,
    classification,
    steps,
    results: [],
    reduction: null,
  };
  for (const r of results) record.results.push(await saveEvidence(opts.out, key, r));
  if ((opts.confirm ?? 1) > 1) {
    record.confirmation = await confirmJourney(lab, j, condition, steps, results, opts);
    if (!record.confirmation.stable) record.classification = 'unconfirmed';
  }
  if (['regression', 'fixed'].includes(record.classification) && opts.reduce) {
    const anchor = results.find((r) => r.status === 'fail'),
      good = results.find((r) => r.status === 'pass');
    async function reproduces(candidate) {
      const a = await exercise(lab, {
        journey: j,
        variant: anchor.variant,
        condition,
        steps: candidate,
      });
      if (!matchesFailure(a, anchor)) return false;
      const b = await exercise(lab, {
        journey: j,
        variant: good.variant,
        condition,
        steps: candidate,
      });
      return b.status === 'pass';
    }
    const r = await reduceSteps(steps, reproduces, opts.maxTries ?? 18);
    // Independent verification: do not present an unverified minimized witness.
    const verified = await reproduces(r.steps);
    const fullVerified = verified
      ? true
      : r.steps.length === steps.length
        ? false
        : await reproduces(steps);
    if (!fullVerified) record.classification = 'unconfirmed';
    record.reduction = {
      ...r,
      verified,
      fullSequenceRechecked: !verified,
      fullVerified,
      retained: verified ? r.steps.length : null,
      original: steps.length,
      badVariant: anchor.variant,
      goodVariant: good.variant,
    };
  }
  return record;
}
export function summary(cases) {
  const counts = {};
  for (const c of cases) counts[c.classification] = (counts[c.classification] ?? 0) + 1;
  return counts;
}
