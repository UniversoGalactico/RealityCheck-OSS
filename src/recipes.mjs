import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadProject, validId, checkStep, checkRule } from './manifest.mjs';
import { compileProfiles } from './profiles.mjs';
import { canonical } from './canonical.mjs';
export function makeJourney(recipe, manifest) {
  if (
    !recipe ||
    recipe.schema !== 1 ||
    recipe.type !== 'realitycheck-journey' ||
    Object.keys(recipe).some(
      (k) =>
        ![
          'schema',
          'type',
          'id',
          'title',
          'profile',
          'condition',
          'steps',
          'check',
          'bindings',
        ].includes(k),
    )
  )
    throw Error('Provide a RealityCheck journey recipe from the workbench');
  if (
    !validId(recipe.id) ||
    typeof recipe.title !== 'string' ||
    !recipe.title.trim() ||
    recipe.title.length > 150
  )
    throw Error('Choose a short ID and a title');
  if (
    !Object.hasOwn(compileProfiles(manifest.personas), recipe.profile) ||
    !Object.hasOwn(manifest.conditions, recipe.condition)
  )
    throw Error('Unknown profile or condition');
  if (!Array.isArray(recipe.steps) || recipe.steps.length > 40) throw Error('Use at most 40 steps');
  recipe.steps.forEach(checkStep);
  checkRule(recipe.check);
  const ids = [
    ...recipe.steps.map((s) => s.id),
    recipe.check.id,
    recipe.check.left,
    recipe.check.right,
  ].filter(Boolean);
  if (recipe.bindings !== undefined) {
    const expected = Object.fromEntries(
      [...new Set(ids)]
        .filter((k) => Object.hasOwn(manifest.controls ?? {}, k))
        .map((k) => [k, manifest.controls[k]]),
    );
    if (canonical(expected) !== canonical(recipe.bindings))
      throw Error('The recipe targets changed; reselect the controls in the current workbench');
  }
  return Object.fromEntries(
    ['id', 'title', 'profile', 'condition', 'steps', 'check'].map((k) => [k, recipe[k]]),
  );
}
export async function applyRecipe(
  manifestFile,
  recipeFile,
  { allowIdentical = false, onIdentical = () => {} } = {},
) {
  const file = path.resolve(manifestFile),
    rfile = path.resolve(recipeFile);
  if ((await fs.stat(rfile)).size > 32000) throw Error('Recipe exceeds 32 KB');
  const recipe = JSON.parse(await fs.readFile(rfile, 'utf8'));
  const lock = file + '.editing';
  let h;
  try {
    h = await fs.open(lock, 'wx');
  } catch (e) {
    if (e.code === 'EEXIST')
      throw Error('Another edit is in progress; original project was not changed.');
    throw e;
  }
  const tmp = file + '.' + randomUUID() + '.draft';
  try {
    const original = await fs.readFile(file, 'utf8'),
      m = JSON.parse(original);
    await loadProject(file);
    let j,
      group = 'journeys';
    if (recipe?.type === 'realitycheck-playbook') {
      if (
        Object.keys(recipe).some(
          (k) =>
            ![
              'schema',
              'type',
              'id',
              'title',
              'profile',
              'condition',
              'controls',
              'turns',
              'finish',
              'check',
              'bindings',
            ].includes(k),
        )
      )
        throw Error('Unknown playbook recipe property');
      if (
        !Array.isArray(recipe.controls) ||
        recipe.controls.length < 2 ||
        recipe.controls.length > 12 ||
        !Array.isArray(recipe.finish ?? [])
      )
        throw Error('Approve 2–12 distinct ordinary controls and a bounded finish');
      const actions = [
        ...recipe.controls.map((id) => ({ op: 'click', id })),
        ...(recipe.finish ?? []),
      ];
      makeJourney(
        {
          schema: recipe.schema,
          type: 'realitycheck-journey',
          id: recipe.id,
          title: recipe.title,
          profile: recipe.profile,
          condition: recipe.condition,
          steps: actions,
          check: recipe.check,
          bindings: recipe.bindings,
        },
        m,
      );
      j = Object.fromEntries(
        ['id', 'title', 'profile', 'condition', 'controls', 'turns', 'finish', 'check'].map((k) => [
          k,
          recipe[k],
        ]),
      );
      group = 'walks';
    } else j = makeJourney(recipe, m);
    const sameGroup = (m[group] ?? []).find((x) => x.id === j.id);
    if (allowIdentical && sameGroup && canonical(sameGroup) === canonical(j)) {
      onIdentical();
      return j;
    }
    if ([...(m.journeys ?? []), ...(m.walks ?? [])].some((x) => x.id === j.id))
      throw Error('Journey already exists: choose a new ID; nothing was overwritten');
    (m[group] ??= []).push(j);
    await fs.writeFile(tmp, JSON.stringify(m, null, 2) + '\n', { flag: 'wx' });
    await loadProject(tmp);
    if ((await fs.readFile(file, 'utf8')) !== original)
      throw Error('Project changed while authoring; no edits applied');
    await fs.rename(tmp, file);
    return j;
  } finally {
    await fs.unlink(tmp).catch(() => {});
    await h.close();
    await fs.unlink(lock).catch(() => {});
  }
}
