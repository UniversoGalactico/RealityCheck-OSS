/** These are repeatable input styles, not psychological models or predicted users. */
export const PROFILES = Object.freeze({
  relaxed: {
    label: 'Deliberate',
    pace: [95, 140],
    description: 'Reads a state before taking the next action.',
  },
  'first-timer': {
    label: 'First visit',
    pace: [90, 180],
    description: 'Pauses on controls to inspect labels before acting.',
    inspect: true,
  },
  competitive: {
    label: 'Fast switcher',
    pace: [1, 12],
    description: 'Moves quickly between valid choices.',
  },
  chaotic: {
    label: 'Unpredictable tempo',
    pace: [4, 210],
    description:
      'Bursts and pauses between normal controls; on a playbook it often revisits a previous choice.',
    irregular: true,
  },
  hurried: {
    label: 'Hurried',
    pace: [5, 32],
    description: 'Opens and dismisses normal screens in rapid succession.',
  },
  keyboard: {
    label: 'Keyboard navigator',
    pace: [50, 90],
    description: 'Activates focused buttons with Enter instead of a pointer.',
    keyboard: true,
  },
  interrupted: {
    label: 'Interrupted',
    pace: [45, 100],
    description:
      'Completes a flow around a connectivity or view change; interruptions are explicit steps.',
  },
});
export function randomStream(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function sampleSteps(steps, profile, seed, profiles = PROFILES) {
  const p = profiles[profile];
  if (!p) throw new Error('Unknown profile: ' + profile);
  const random = randomStream(seed);
  return steps.map((step, index) => {
    const [lo, hi] = p.pace;
    const tempo = random();
    const paceMs = Math.round(lo + (p.irregular ? tempo * tempo : tempo) * (hi - lo));
    return {
      ...step,
      stepId: index + 1,
      paceMs,
      modality:
        step.op === 'click' || step.op === 'navigate'
          ? p.keyboard
            ? 'keyboard'
            : p.inspect
              ? 'inspect-pointer'
              : 'pointer'
          : undefined,
    };
  });
}
export function hashWord(word) {
  let h = 2166136261;
  for (const ch of word) h = Math.imul((h ^ ch.charCodeAt(0)) >>> 0, 16777619) >>> 0;
  return h;
}

export const repeatBias = Object.freeze({
  relaxed: 0.34,
  'first-timer': 0.52,
  competitive: 0.03,
  chaotic: 0.42,
  hurried: 0.24,
  keyboard: 0.16,
  interrupted: 0.28,
});
/** Add local, bounded input styles. Never guess what a demographic would do. */
export function compileProfiles(definitions) {
  if (definitions === undefined) return PROFILES;
  if (
    !definitions ||
    typeof definitions !== 'object' ||
    Array.isArray(definitions) ||
    Object.keys(definitions).length > 8
  )
    throw Error('Use at most eight custom personas');
  const result = Object.assign(Object.create(null), PROFILES);
  for (const [id, v] of Object.entries(definitions)) {
    if (
      !/^[a-z][a-z0-9-]{0,37}$/.test(id) ||
      ['constructor', 'prototype'].includes(id) ||
      Object.hasOwn(PROFILES, id)
    )
      throw Error('Choose a new lowercase persona ID; built-ins cannot be replaced');
    if (
      !v ||
      typeof v !== 'object' ||
      Array.isArray(v) ||
      Object.keys(v).some(
        (k) => !['base', 'paceMs', 'repeatChance', 'activation', 'description'].includes(k),
      ) ||
      !Object.hasOwn(PROFILES, v.base)
    )
      throw Error('Custom persona needs a built-in base and known settings');
    const base = PROFILES[v.base],
      pace = v.paceMs ?? base.pace,
      activation =
        v.activation ?? (base.keyboard ? 'keyboard' : base.inspect ? 'inspect-pointer' : 'pointer'),
      repeatChance = v.repeatChance ?? repeatBias[v.base];
    if (
      !Array.isArray(pace) ||
      pace.length !== 2 ||
      !pace.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) ||
      pace[0] > pace[1] ||
      typeof repeatChance !== 'number' ||
      !Number.isFinite(repeatChance) ||
      repeatChance < 0 ||
      repeatChance > 1 ||
      !['keyboard', 'pointer', 'inspect-pointer'].includes(activation)
    )
      throw Error(
        'Persona requires a valid 0–1000 ms tempo, 0–1 repeat chance and supported activation',
      );
    if (
      v.description !== undefined &&
      (typeof v.description !== 'string' || !v.description.trim() || v.description.length > 160)
    )
      throw Error('Use a short persona description');
    result[id] = Object.freeze({
      ...base,
      label: id,
      description: v.description ?? 'Custom input style based on ' + v.base + '.',
      pace: Object.freeze([...pace]),
      inspect: activation === 'inspect-pointer',
      keyboard: activation === 'keyboard',
      repeatChance,
    });
  }
  return Object.freeze(result);
}
