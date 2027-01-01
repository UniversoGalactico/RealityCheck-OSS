import { canonical } from './canonical.mjs';
// Delta debugging over the recorded inputs. Never rewrite/remap step identity or tempo.
export async function reduceSteps(original, keepFailure, budget = 23) {
  let best = [...original],
    tries = 0,
    accepted = 0,
    exhausted = false;
  const seen = new Set([JSON.stringify(best)]),
    history = [];
  async function attempt(proposal) {
    const k = JSON.stringify(proposal);
    if (seen.has(k)) return false;
    if (tries >= budget) {
      exhausted = true;
      return false;
    }
    seen.add(k);
    tries++;
    const ok = await keepFailure(proposal);
    history.push({ stepIds: proposal.map((s) => s.stepId), accepted: ok });
    if (ok) {
      best = proposal;
      accepted++;
    }
    return ok;
  }
  if (best.length && (await attempt([])))
    return { steps: best, tries, accepted, exhausted, history };
  let chunks = 2;
  while (best.length > 0 && tries < budget) {
    const width = Math.ceil(best.length / chunks);
    let reduced = false;
    for (let i = 0; i < best.length && tries < budget; i += width) {
      if (await attempt(best.slice(0, i).concat(best.slice(i + width)))) {
        reduced = true;
        break;
      }
    }
    if (reduced) {
      chunks = Math.max(2, chunks - 1);
      continue;
    }
    if (chunks >= best.length) break;
    chunks = Math.min(best.length, chunks * 2);
  }
  if (tries >= budget) exhausted = true;
  return { steps: best, tries, accepted, exhausted, history };
}
export function matchesFailure(observed, reference) {
  if (observed.status !== 'fail' || reference.status !== 'fail') return false;
  if (observed.observation.description || reference.observation.description)
    return observed.observation.description === reference.observation.description;
  return (
    canonical([observed.observation.expected, observed.observation.actual]) ===
    canonical([reference.observation.expected, reference.observation.actual])
  );
}
