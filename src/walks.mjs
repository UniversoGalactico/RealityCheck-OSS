import { randomStream, hashWord, repeatBias } from './profiles.mjs';
// Seeded ordinary user journeys, never unconstrained page crawling. The app owner
// enumerates a small set of safe, visible choices and supplies the invariant.
export function validateWalks(list, raw, { validId, checkStep, checkRule, profiles }) {
  if (list === undefined) return;
  if (!Array.isArray(list) || list.length < 1 || list.length > 10)
    throw Error('Invalid scenario: allow 1–10 playbooks');
  const seen = new Set();
  for (const w of list) {
    if (
      !validId(w.id) ||
      w.id.length > 38 ||
      seen.has(w.id) ||
      typeof w.title !== 'string' ||
      !w.title.length ||
      w.title.length > 130
    )
      throw Error('Invalid scenario: playbook identity');
    seen.add(w.id);
    if (!Object.hasOwn(profiles, w.profile) || !Object.hasOwn(raw.conditions, w.condition))
      throw Error('Invalid scenario: playbook condition/profile');
    if (
      !Array.isArray(w.controls) ||
      w.controls.length < 2 ||
      w.controls.length > 12 ||
      !w.controls.every(validId) ||
      new Set(w.controls).size !== w.controls.length
    )
      throw Error('Invalid scenario: playbooks need 2–12 distinct control IDs');
    if (
      !Array.isArray(w.turns) ||
      w.turns.length !== 2 ||
      !w.turns.every(Number.isInteger) ||
      w.turns[0] < 1 ||
      w.turns[1] > 14 ||
      w.turns[0] > w.turns[1]
    )
      throw Error('Invalid scenario: playbook turn bounds');
    if (!Array.isArray(w.finish) || w.finish.length > 5)
      throw Error('Invalid scenario: playbook finish sequence');
    w.finish.forEach(checkStep);
    checkRule(w.check);
  }
}
export function makeWalk(w, seed, profileOverride, matrixTag, profiles = {}) {
  const profile = profileOverride ?? w.profile,
    rng = randomStream((seed ^ hashWord(w.id)) >>> 0);
  const n = w.turns[0] + Math.floor(rng() * (w.turns[1] - w.turns[0] + 1)),
    steps = [];
  let last = -1;
  for (let i = 0; i < n; i++) {
    let pick;
    if (last < 0) pick = Math.floor(rng() * w.controls.length);
    else if (rng() < (profiles[profile]?.repeatChance ?? repeatBias[profile] ?? 0.2)) pick = last;
    else {
      const offset = 1 + Math.floor(rng() * (w.controls.length - 1));
      pick = (last + offset) % w.controls.length;
    }
    steps.push({ op: 'click', id: w.controls[pick] });
    last = pick;
  }
  return {
    id: w.id + '-s' + seed + (matrixTag ? '-m' + matrixTag : ''),
    title: w.title + ' · seed ' + seed,
    profile,
    condition: w.condition,
    steps: [...steps, ...w.finish],
    check: w.check,
    generatedFrom: { walk: w.id, seed, profile, ...(matrixTag ? { matrixTag } : {}) },
  };
}
