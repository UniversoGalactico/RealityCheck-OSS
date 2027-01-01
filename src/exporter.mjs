import { selectedBindings } from './locators.mjs';
import { testLoader, exportPortable } from './portable.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const runner = fileURLToPath(new URL('./replay.mjs', import.meta.url));
const slash = (p) => p.split(path.sep).join('/');
const relative = (dir, file) => {
  const s = slash(path.relative(dir, file));
  return s.startsWith('.') ? s : './' + s;
};
export async function exportRegression(dir, project, c) {
  const dest = path.join(dir, 'regressions');
  await fs.mkdir(dest, { recursive: true });
  const chosen = c.reduction?.verified ? c.reduction.steps : c.steps;
  const bad =
    c.reduction?.badVariant ?? c.results.find((v) => v.status === 'fail')?.variant ?? null;
  const good =
    c.reduction?.goodVariant ??
    c.results.find((v) => v.status === 'pass')?.variant ??
    c.results[0].variant;
  const file = c.id + '.replay.json',
    spec = c.id + '.spec.mjs';
  const rec = {
    schema: 1,
    type: 'realitycheck-replay',
    project: relative(dest, project.manifestPath),
    journey: c.id,
    generatedFrom: c.generatedFrom ?? null,
    condition: c.condition,
    environment: project.conditions[c.condition],
    profile: c.profile,
    ...(project.personas?.[c.profile] ? { persona: project.personas[c.profile] } : {}),
    seed: c.seed,
    variant: good,
    knownFailingVariant: bad,
    check: c.check,
    controls: selectedBindings(project.controls, chosen, c.check),
    assets: Object.fromEntries(c.results.filter((x) => x.assets).map((x) => [x.variant, x.assets])),
    steps: chosen,
  };
  await fs.writeFile(path.join(dest, file), JSON.stringify(rec, null, 2) + '\n');
  const generated = [
    '// Generated from observed browser actions, not an assertion about mocked state.',
    testLoader(dest),
    'const {test,expect}=pw;',
    "import { fileURLToPath } from 'node:url';",
    'import { replay } from ' +
      JSON.stringify(relative(dest, runner).split('/').map(encodeURIComponent).join('/')) +
      ';',
    'test(' + JSON.stringify(c.title) + ', async () => {',
    '  const recording = fileURLToPath(new URL(' +
      JSON.stringify('./' + file) +
      ', import.meta.url));',
    '  const actual = await replay(recording, process.env.RC_EDITION || ' +
      JSON.stringify(good) +
      ');',
    "  expect(actual.status, JSON.stringify(actual.observation)).toBe('pass');",
    '});',
    '',
  ].join('\n');
  await fs.writeFile(path.join(dest, spec), generated);
  const portable = await exportPortable(dir, project, c, rec);
  return { replay: 'regressions/' + file, spec: 'regressions/' + spec, portable };
}
export async function writePlaywrightConfig(out) {
  await fs.writeFile(
    path.join(out, 'regressions', 'playwright.config.mjs'),
    testLoader(path.join(out, 'regressions')) +
      "\nexport default pw.defineConfig({testDir:'.',testMatch:'*.spec.mjs',fullyParallel:false,workers:1,timeout:30000,reporter:'list',outputDir:'../playwright-results'});\n",
  );
}
