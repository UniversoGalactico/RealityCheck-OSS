import path from 'node:path';
import { compareAssets } from './provenance.mjs';
import fs from 'node:fs/promises';
import { selectedBindings } from './locators.mjs';
import { canonical } from './canonical.mjs';
import { makePair } from './pairs.mjs';
import { makeWalk } from './walks.mjs';
import { sampleSteps } from './profiles.mjs';
import { checkStep, checkRule, loadProject, validId } from './manifest.mjs';
import { createLab, exercise } from './runner.mjs';
export async function loadRecording(file, projectOverride) {
  const absolute = path.resolve(file),
    stat = await fs.stat(absolute);
  if (stat.size > 140000) throw Error('Recording too large');
  const r = JSON.parse(await fs.readFile(absolute, 'utf8'));
  if (
    r.schema !== 1 ||
    r.type !== 'realitycheck-replay' ||
    !validId(r.journey) ||
    !Array.isArray(r.steps) ||
    r.steps.length > 40
  )
    throw Error('Malformed replay');
  for (const s of r.steps) {
    const { stepId, paceMs, modality, ...input } = s;
    checkStep(input);
    if (
      !Number.isInteger(s.stepId) ||
      s.stepId < 1 ||
      s.stepId > 40 ||
      !Number.isInteger(s.paceMs) ||
      s.paceMs < 0 ||
      s.paceMs > 1000 ||
      (s.modality !== undefined && !['keyboard', 'pointer', 'inspect-pointer'].includes(s.modality))
    )
      throw Error('Invalid recorded input');
  }
  checkRule(r.check);
  if (
    typeof r.project !== 'string' ||
    r.project.length > 400 ||
    r.project.includes('://') ||
    path.isAbsolute(r.project)
  )
    throw Error('Invalid relative manifest path');
  if (r.assets !== undefined) {
    if (
      !r.assets ||
      typeof r.assets !== 'object' ||
      Array.isArray(r.assets) ||
      Object.keys(r.assets).length > 8
    )
      throw Error('Invalid build receipt map');
    for (const [edition, v] of Object.entries(r.assets)) {
      if (
        !validId(edition) ||
        !v ||
        typeof v.paths !== 'object' ||
        v.paths === null ||
        Array.isArray(v.paths) ||
        Object.keys(v.paths).length > 96 ||
        !Object.entries(v.paths).every(
          ([k, h]) => k.startsWith('/') && k.length <= 250 && /^[a-f0-9]{64}$/.test(h),
        ) ||
        !Array.isArray(v.mutated) ||
        v.mutated.length > 96 ||
        !v.mutated.every((k) => typeof k === 'string' && Object.hasOwn(v.paths, k)) ||
        typeof v.overflow !== 'boolean'
      )
        throw Error('Invalid bounded build receipt');
    }
  }
  const p = await loadProject(projectOverride ?? path.resolve(path.dirname(absolute), r.project));
  let j = p.journeys.find((x) => x.id === r.journey);
  if (r.generatedFrom) {
    const g = r.generatedFrom,
      w = p.walks?.find((x) => x.id === g.walk);
    if (
      !w ||
      !Number.isInteger(g.seed) ||
      g.seed < 0 ||
      g.seed > 4294967295 ||
      !Object.hasOwn(p.profiles, g.profile)
    )
      throw Error('Invalid recorded playbook');
    if (
      g.matrixTag !== undefined &&
      (!Number.isInteger(g.matrixTag) || g.matrixTag < 1 || g.matrixTag > 36)
    )
      throw Error('Invalid matrix tag');
    if (g.strategy !== undefined && g.strategy !== 'pairs')
      throw Error('Unsupported recorded planner');
    j =
      g.strategy === 'pairs'
        ? makePair(w, g.seed, g.profile, g.left, g.right)
        : makeWalk(w, g.seed, g.profile, g.matrixTag, p.profiles);
    if (j.id !== r.journey) throw Error('Playbook ID mismatch');
  }
  if (!j || canonical(j.check) !== canonical(r.check))
    throw Error('Recording oracle and current manifest differ: regenerate the recording');
  if (
    !Number.isInteger(r.seed) ||
    r.seed < 0 ||
    r.seed > 4294967295 ||
    !Object.hasOwn(p.profiles, r.profile)
  )
    throw Error('Invalid recorded seed or input profile');
  const authored = sampleSteps(j.steps, r.profile, r.seed, p.profiles);
  let previous = 0;
  for (const step of r.steps) {
    if (
      step.stepId <= previous ||
      step.stepId > authored.length ||
      canonical(JSON.parse(JSON.stringify(authored[step.stepId - 1]))) !== canonical(step)
    )
      throw Error(
        'Recorded inputs, pacing or ordering differ from the approved journey; regenerate this recording',
      );
    previous = step.stepId;
  }
  if (canonical(r.controls ?? {}) !== canonical(selectedBindings(p.controls, r.steps, r.check)))
    throw Error('Recording control bindings and manifest differ');
  if (canonical(r.persona ?? null) !== canonical(p.personas?.[r.profile] ?? null))
    throw Error('Recorded custom persona and manifest differ');
  if (!Object.hasOwn(p.conditions, r.condition))
    throw Error('Recorded environment no longer exists');
  if (r.environment && canonical(r.environment) !== canonical(p.conditions[r.condition]))
    throw Error('Recorded environment and manifest differ');
  return { r, p, j };
}
export async function replay(pathToRecording, variant, projectOverride, strictBuild = false) {
  const { r, p, j } = await loadRecording(pathToRecording, projectOverride);
  const choice = variant ?? r.variant;
  if (!Object.hasOwn(p.variants, choice)) throw Error('Unknown edition: ' + choice);
  const lab = await createLab(p);
  try {
    const outcome = await exercise(lab, {
      journey: j,
      variant: choice,
      condition: r.condition,
      steps: r.steps,
      proof: false,
    });
    const { artifacts, ...rest } = outcome;
    const build = compareAssets(r.assets?.[choice], rest.assets);
    if (strictBuild && build.status !== 'matching observed paths')
      return {
        id: j.id,
        browserVersion: lab.version,
        ...rest,
        observedStatus: rest.status,
        status: 'inconclusive',
        observation: {
          reason:
            'Strict reproduction cannot verify matching observed build bytes: ' + build.status,
        },
        build,
      };
    return { id: j.id, browserVersion: lab.version, ...rest, build };
  } finally {
    await lab.close();
  }
}
