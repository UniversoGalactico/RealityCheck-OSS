import fs from 'node:fs/promises';
import { compareAssets } from './provenance.mjs';
import path from 'node:path';
import { exercise } from './runner.mjs';
import { matchesFailure } from './minimize.mjs';
export function sameObservation(a, b) {
  return (
    a.status === b.status &&
    compareAssets(a.assets, b.assets).status !== 'changed' &&
    (a.status !== 'fail' || matchesFailure(a, b))
  );
}
export function confirmSummary(first, extra) {
  const outcomes = [first, ...extra],
    counts = {};
  for (const o of outcomes) counts[o.status] = (counts[o.status] ?? 0) + 1;
  return {
    runs: outcomes.length,
    counts,
    stable: outcomes.every((r) => sameObservation(r, first)),
    statuses: outcomes.map((o) => o.status),
  };
}
export async function confirmJourney(lab, j, condition, steps, initial, opts) {
  const n = opts.confirm ?? 1;
  if (n <= 1) return null;
  const variants = {},
    by = initial.map((r) => [r, []]);
  let divergent = null;
  for (let i = 2; i <= n; i++)
    for (const [first, extra] of by) {
      const r = await exercise(lab, {
        journey: j,
        variant: first.variant,
        condition,
        steps,
        proof: !divergent,
      });
      extra.push({ status: r.status, observation: r.observation, assets: r.assets });
      if (!divergent && !sameObservation(r, first)) {
        const relative = path.posix.join('artifacts', j.id, 'confirmation-' + i, r.variant);
        const arts = {};
        for (const [name, b] of Object.entries(r.artifacts ?? {})) {
          await fs.mkdir(path.join(opts.out, relative), { recursive: true });
          await fs.writeFile(path.join(opts.out, relative, name), b);
          arts[name] = path.posix.join(relative, name);
        }
        divergent = {
          edition: r.variant,
          trial: i,
          first: first.status,
          observed: r.status,
          build: compareAssets(first.assets, r.assets),
          observation: r.observation,
          artifacts: arts,
        };
      }
    }
  for (const [first, extra] of by) variants[first.variant] = confirmSummary(first, extra);
  return {
    requested: n,
    mode: 'same recorded input & conditions; fresh browser context each trial',
    stable: Object.values(variants).every((x) => x.stable),
    variants,
    firstDivergence: divergent,
  };
}
