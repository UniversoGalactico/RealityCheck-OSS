import fs from 'node:fs/promises';
import path from 'node:path';
import { loadProject, validId, checkStep } from './manifest.mjs';
import { selectedBindings } from './locators.mjs';
import { PROFILES, sampleSteps } from './profiles.mjs';
import { createLab, exercise } from './runner.mjs';
import { canonical } from './canonical.mjs';
export function validateObservation(o, p) {
  if (
    !o ||
    o.type !== 'realitycheck-observation' ||
    o.schema !== 1 ||
    Object.keys(o).some(
      (k) =>
        ![
          'schema',
          'type',
          'id',
          'title',
          'profile',
          'condition',
          'steps',
          'observe',
          'bindings',
        ].includes(k),
    )
  )
    throw Error('Use a known-good observation recipe from the workbench.');
  if (
    !validId(o.id) ||
    typeof o.title !== 'string' ||
    !o.title.trim() ||
    o.title.length > 150 ||
    !Object.hasOwn(p.profiles ?? PROFILES, o.profile) ||
    !Object.hasOwn(p.conditions, o.condition) ||
    !Array.isArray(o.steps) ||
    o.steps.length > 40
  )
    throw Error('Invalid observation identity, profile, condition or actions');
  o.steps.forEach(checkStep);
  if (
    !o.observe ||
    !['text', 'value', 'checked', 'count'].includes(o.observe.kind) ||
    !validId(o.observe.id) ||
    Object.keys(o.observe).sort().join(',') !== 'id,kind'
  )
    throw Error(
      'Only public text, editable value, element count, and checked state can be approved',
    );
  const bindings = selectedBindings(p.controls, o.steps, o.observe);
  if (o.bindings !== undefined && canonical(o.bindings) !== canonical(bindings))
    throw Error('Project bindings changed; inspect your current controls again');
  return bindings;
}
export async function approve(
  manifestFile,
  observationFile,
  { variant, repeats = 3, seed = 2027, out },
  log = console.log,
) {
  const p = await loadProject(manifestFile);
  if (!variant || !Object.hasOwn(p.variants, variant))
    throw Error('Name an explicitly trusted known-good edition with --variant');
  if (!out) throw Error('Supply --out NEW_DIRECTORY for the evidence and proposed recipe.');
  const n = Number(repeats),
    s0 = Number(seed);
  if (!Number.isInteger(n) || n < 2 || n > 7 || !Number.isInteger(s0) || s0 < 0 || s0 > 4294967295)
    throw Error('Use 2–7 repeats and an unsigned 32-bit seed.');
  if ((await fs.stat(observationFile)).size > 32000)
    throw Error('Observation recipe exceeds 32 KB');
  const o = JSON.parse(await fs.readFile(observationFile, 'utf8')),
    bindings = validateObservation(o, p);
  const dest = path.resolve(out);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.mkdir(dest).catch((e) => {
    if (e.code === 'EEXIST')
      throw Error('Choose a new baseline directory; no old sign-off is overwritten');
    throw e;
  });
  const check = {
      ...o.observe,
      value:
        o.observe.kind === 'checked' ? true : o.observe.kind === 'count' ? 0 : 'RealityCheck probe',
    },
    rows = [],
    lab = await createLab(p);
  try {
    for (let i = 0; i < n; i++) {
      const seed = (s0 + i) >>> 0,
        steps = sampleSteps(o.steps, o.profile, seed, p.profiles);
      const r = await exercise(lab, { journey: { check }, variant, condition: o.condition, steps });
      const value = r.observation?.actual;
      const ok =
        ['pass', 'fail'].includes(r.status) &&
        (o.observe.kind === 'checked'
          ? typeof value === 'boolean'
          : o.observe.kind === 'count'
            ? Number.isInteger(value) && value >= 0 && value <= 10000
            : typeof value === 'string' &&
              value.length <= 180 &&
              (o.observe.kind !== 'text' || value.trim().length > 0));
      rows.push({
        seed,
        status: ok ? 'observed' : 'unusable',
        ...(ok
          ? { value }
          : {
              reason:
                r.observation?.reason ?? 'Cannot make a bounded literal assertion from this state',
            }),
        durationMs: r.durationMs,
      });
    }
  } finally {
    await lab.close();
  }
  const stable = rows.every((v) => v.status === 'observed' && v.value === rows[0].value);
  const proof = {
    schema: 1,
    mode: 'known-good observation',
    website: p.name,
    edition: variant,
    browser: lab.version,
    condition: o.condition,
    profile: o.profile,
    observed: rows,
    decision: stable ? 'candidate assertion' : 'abstained',
    reason: stable
      ? 'All sampled fresh contexts agreed. This is observed behavior, not proof it is correct.'
      : 'Missing or variable observation; no assertion was created.',
  };
  await fs.writeFile(path.join(dest, 'observations.json'), JSON.stringify(proof, null, 2) + '\n');
  if (!stable) {
    log(
      'ABSTAINED: readings differed or were unavailable. No recipe was created. Evidence: ' +
        path.join(dest, 'observations.json'),
    );
    return 2;
  }
  const recipe = {
    schema: 1,
    type: 'realitycheck-journey',
    id: o.id,
    title: o.title,
    profile: o.profile,
    condition: o.condition,
    steps: o.steps,
    check: { ...o.observe, value: rows[0].value },
    bindings,
  };
  const proposed = path.join(dest, o.id + '.recipe.json');
  await fs.writeFile(proposed, JSON.stringify(recipe, null, 2) + '\n');
  log(
    n +
      '/' +
      n +
      ' fresh contexts agreed in ' +
      variant +
      '. Review the expected value; the tested product was not modified.',
  );
  log('Proposed recipe: ' + proposed);
  return 0;
}
