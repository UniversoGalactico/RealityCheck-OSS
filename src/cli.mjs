import { diff } from './differential.mjs';
import { approve } from './approve.mjs';
import { firstReview } from './first-review.mjs';
import { scout } from './scout.mjs';
import { applyRecipe } from './recipes.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { inspectBuild } from './inspect-build.mjs';
import { writeStarter } from './init.mjs';
import { writeShareable } from './share.mjs';
import { schedulePairs, pairCoverage, coverageHtml } from './pairs.mjs';
import { makeWalk } from './walks.mjs';
import { matrixSummary } from './cli-meta.mjs';
import { loadProject } from './manifest.mjs';
import { PROFILES } from './profiles.mjs';
import { createLab } from './runner.mjs';
import { analyzeJourney, summary } from './analysis.mjs';
import { exportRegression, writePlaywrightConfig } from './exporter.mjs';
import { writeReport } from './report.mjs';
import { replay } from './replay.mjs';
const pkg = fileURLToPath(new URL('../', import.meta.url));
const { version: toolVersion } = JSON.parse(
  await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'),
);
const logo = 'RealityCheck ' + toolVersion;
const allHelp =
  logo +
  ' — reproducible QA for local web experiences\n\n' +
  '  realitycheck review BUILT_APP --out FOLDER             opening checks plus an optional guided editor\n' +
  '  realitycheck add PROJECT RECIPE --run                   save and execute a single check\n' +
  '  realitycheck demo [--seed N] [--out FOLDER]          compare the bundled before/after app\n' +
  '  realitycheck diff --project PROJECT --walk ID --watch text:OUTPUT --before KNOWN --after CANDIDATE\n' +
  '  realitycheck quick    one real red/green case plus an offline shareable report\n' +
  '  realitycheck approve PROJECT OBSERVATION --variant GOOD --out NEW_DIR    only propose stable observed expectations\n' +
  '  realitycheck scout BUILD --out NEW_QA_DIR [--candidate OTHER_BUILD]  zero-instrumentation onboarding\n' +
  '  realitycheck add PROJECT RECIPE    import a new journey from your offline workbench\n' +
  '  realitycheck compare --project MANIFEST --before A --after B\n' +
  '  realitycheck cover --walk ID [--budget 12]  measure allowed ordered pairs, not whole-app coverage\n' +
  '  realitycheck explore --walk ID [--samples 4] [--seed 2027]  try seeded normal user sequences\n' +
  '  explore matrix: --profiles relaxed,competitive --conditions steady,asymmetric\n' +
  '  realitycheck run --project MANIFEST --variant EDITION\n' +
  '  realitycheck replay RECORDING [--variant EDITION] [--project MANIFEST] [--strict-build]\n' +
  '  realitycheck init NEW_DIRECTORY                        scaffold a local two-build project\n' +
  '  realitycheck preview --project MANIFEST --variant VERSION [--seconds 300]\n' +
  '  realitycheck doctor  |  profiles\n\n' +
  'Optional: --confirm 1..5 (fresh repeats; disagreeing observations are not certified), --case ID --profile ID --condition ID --share --trace --no-shrink --max-tries 0..60.\n' +
  'Run exit: 0 pass, 1 finding, 2 invalid/blocked/inconclusive. Compare exit: regressions or persistent failures yield 1; fixes and unchanged passes yield 0.\n' +
  'Demo uses trusted local fixtures only. No API keys, remote targets or paid services.\n';
const help =
  logo +
  ' — check a local web app\n\n  realitycheck quick                         See one reproducible fix.\n  realitycheck review ./dist --out ./qa       Check your app in Chromium; open qa/index.html.\n  realitycheck help all                      All commands, profiles and options.\n\nOffline after setup. No accounts, keys or remote test targets.';
export function parseArgs(args) {
  const cmd = args[0] ?? 'help',
    vals = {},
    positionals = [];
  const valueKeys = [
    'seed',
    'out',
    'project',
    'variant',
    'before',
    'after',
    'case',
    'profile',
    'condition',
    'max-tries',
    'walk',
    'samples',
    'profiles',
    'conditions',
    'seconds',
    'candidate',
    'entry',
    'repeats',
    'budget',
    'confirm',
    'watch',
  ];
  for (let i = 1; i < args.length; i++) {
    const s = args[i];
    if (s === '--run') {
      vals.run = true;
      continue;
    }
    if (s === '--strict-build') {
      vals['strict-build'] = true;
      continue;
    }
    if (s === '--share') {
      vals.share = true;
      continue;
    }
    if (s === '--trace') {
      vals.trace = true;
      continue;
    }
    if (s === '--no-shrink') {
      vals.reduce = false;
      continue;
    }
    if (s === '--help' || s === '-h') return { cmd: 'help', vals, positionals };
    if (s.startsWith('--')) {
      const key = s.slice(2);
      if (!valueKeys.includes(key) || !args[i + 1] || args[i + 1].startsWith('--'))
        throw Error('Unknown or incomplete option ' + s);
      if (Object.hasOwn(vals, key)) throw Error('Duplicate option ' + s);
      vals[key] = args[++i];
    } else positionals.push(s);
  }
  return { cmd: cmd === '--help' || cmd === '-h' ? 'help' : cmd, vals, positionals };
}
const bounded = (s, min, max, label) => {
  const n = Number(s);
  if (!/^\d+$/.test(String(s)) || !Number.isInteger(n) || n < min || n > max)
    throw Error(label + ' must be ' + min + '–' + max);
  return n;
};
async function prepareOutput(requested) {
  if (!requested) {
    const root = path.resolve('.realitycheck');
    await fs.mkdir(root, { recursive: true });
    return fs.mkdtemp(path.join(root, 'run-'));
  }
  const out = path.resolve(requested);
  await fs.mkdir(out, { recursive: true });
  if ((await fs.readdir(out)).length)
    throw Error('Output folder is not empty; choose a new directory: ' + out);
  return out;
}
export function exitStatus(cases) {
  if (cases.some((c) => ['blocked', 'inconclusive', 'unconfirmed'].includes(c.classification)))
    return 2;
  return cases.some((c) => ['finding', 'regression', 'still failing'].includes(c.classification))
    ? 1
    : 0;
}
export async function main(argv, { log = console.log } = {}) {
  const { cmd, vals: v, positionals } = parseArgs(argv);
  if (cmd === 'help') {
    log(positionals[0] === 'all' ? allHelp : help);
    return 0;
  }
  const byCommand = {
    demo: [
      'project',
      'before',
      'after',
      'case',
      'profile',
      'condition',
      'seed',
      'max-tries',
      'reduce',
      'trace',
      'share',
      'out',
    ],
    compare: [
      'project',
      'before',
      'after',
      'case',
      'profile',
      'condition',
      'seed',
      'max-tries',
      'reduce',
      'trace',
      'share',
      'out',
    ],
    run: [
      'project',
      'variant',
      'case',
      'profile',
      'condition',
      'seed',
      'trace',
      'share',
      'out',
      'reduce',
    ],
    explore: [
      'project',
      'before',
      'after',
      'walk',
      'samples',
      'profile',
      'condition',
      'profiles',
      'conditions',
      'seed',
      'max-tries',
      'reduce',
      'trace',
      'share',
      'out',
    ],
    replay: ['variant', 'project', 'strict-build'],
    preview: ['project', 'variant', 'seconds'],
    cover: [
      'project',
      'before',
      'after',
      'walk',
      'budget',
      'profile',
      'condition',
      'seed',
      'max-tries',
      'reduce',
      'trace',
      'share',
      'out',
    ],
    diff: [
      'before',
      'after',
      'project',
      'walk',
      'case',
      'watch',
      'profile',
      'condition',
      'repeats',
      'budget',
      'seed',
      'out',
    ],
    scout: ['candidate', 'entry', 'out'],
    review: ['candidate', 'entry', 'out'],
    add: ['run', 'out'],
    approve: ['variant', 'repeats', 'seed', 'out'],
    quick: ['out', 'seed', 'share'],
    doctor: ['project'],
    init: [],
    profiles: ['project'],
  };
  for (const name of ['explore', 'cover']) byCommand[name].push('variant');
  for (const name of ['demo', 'run', 'compare', 'explore', 'cover', 'quick'])
    byCommand[name].push('confirm');
  if (Object.hasOwn(byCommand, cmd)) {
    for (const key of Object.keys(v))
      if (!byCommand[cmd].includes(key)) throw Error('Option ' + key + ' is not used by ' + cmd);
    if (
      !['init', 'replay', 'scout', 'review', 'add', 'approve'].includes(cmd) &&
      positionals.length
    )
      throw Error('Unexpected positional argument for ' + cmd);
  }
  if (cmd === 'diff') {
    if (!v.project) throw Error('Supply a local --project manifest');
    return diff(v.project, v, await prepareOutput(v.out), log);
  }
  if (cmd === 'approve') {
    if (positionals.length !== 2) throw Error('Supply the project manifest and observation recipe');
    return approve(positionals[0], positionals[1], v, log);
  }
  if (cmd === 'quick') {
    return main(
      [
        'demo',
        '--case',
        'stale-briefing',
        '--share',
        ...(v.out ? ['--out', v.out] : []),
        ...(v.seed ? ['--seed', v.seed] : []),
        ...(v.confirm ? ['--confirm', v.confirm] : []),
      ],
      { log },
    );
  }
  if (cmd === 'review') {
    if (positionals.length !== 1 || !v.out)
      throw Error('Usage: realitycheck review ./dist --out NEW_QA_DIR');
    return firstReview(positionals[0], v, log);
  }
  if (cmd === 'scout') {
    if (positionals.length !== 1) throw Error('Supply one local static build directory');
    await scout(positionals[0], v, log);
    return 0;
  }
  if (cmd === 'add') {
    if (v.out && !v.run) throw Error('--out requires --run');
    if (positionals.length !== 2) throw Error('Supply the project manifest and downloaded recipe');
    let reused = false;
    const j = await applyRecipe(...positionals, {
      allowIdentical: v.run === true,
      onIdentical: () => {
        reused = true;
      },
    });
    log(
      reused
        ? 'Running identical saved check; project unchanged.'
        : 'Added ' + j.id + '; existing tests preserved.',
    );
    if (v.run) {
      const p = await loadProject(positionals[0]),
        vs = Object.keys(p.variants);
      if (j.controls) {
        if (vs.length > 2)
          throw Error('Playbook saved. Choose the editions explicitly with cover.');
        return main(
          [
            'cover',
            '--project',
            positionals[0],
            '--walk',
            j.id,
            ...(vs.length === 1 ? ['--variant', vs[0]] : ['--before', vs[0], '--after', vs[1]]),
            ...(v.out ? ['--out', v.out] : []),
          ],
          { log },
        );
      }
      const runArgs =
        vs.length === 1
          ? ['run', '--variant', vs[0]]
          : vs.length === 2
            ? ['compare', '--before', vs[0], '--after', vs[1]]
            : null;
      if (!runArgs)
        throw Error(
          'Check saved. More than two editions: choose the pair explicitly with compare --before NAME --after NAME.',
        );
      return main(
        [
          ...runArgs,
          '--project',
          positionals[0],
          '--case',
          j.id,
          ...(v.out ? ['--out', v.out] : []),
        ],
        { log },
      );
    }
    return 0;
  }
  if (cmd === 'init') {
    if (positionals.length !== 1) throw Error('Supply one NEW directory');
    const dest = await writeStarter(positionals[0]);
    log('Starter project: ' + path.join(dest, 'project.json'));
    return 0;
  }
  if (cmd === 'profiles') {
    for (const [id, p] of Object.entries(
      v.project ? (await loadProject(v.project)).profiles : PROFILES,
    ))
      log(id.padEnd(14) + p.pace.join('–') + ' ms  ' + p.description);
    return 0;
  }
  if (cmd === 'replay') {
    if (positionals.length !== 1) throw Error('Supply one replay JSON file');
    const r = await replay(positionals[0], v.variant, v.project, v['strict-build'] === true);
    log(JSON.stringify(r, null, 2));
    return r.status === 'pass' ? 0 : r.status === 'fail' ? 1 : 2;
  }
  if (
    !['demo', 'run', 'compare', 'doctor', 'explore', 'cover', 'preview'].includes(cmd) ||
    positionals.length
  )
    throw Error('Unknown command or unexpected argument. Use --help.');
  const project = await loadProject(v.project ?? path.join(pkg, 'examples', 'skyline.json'));
  if (cmd === 'preview') {
    await inspectBuild(
      project,
      v.variant ?? Object.keys(project.variants).at(-1),
      bounded(v.seconds ?? 300, 1, 1800, 'seconds'),
      log,
    );
    return 0;
  }
  if (cmd === 'doctor') {
    const lab = await createLab(project);
    try {
      log(
        logo +
          ' · Node ' +
          process.versions.node +
          ' · Chromium ' +
          lab.version +
          ' ready (local loopback).',
      );
      return 0;
    } finally {
      await lab.close();
    }
  }
  const seed = bounded(v.seed ?? 2027, 0, 4294967295, 'seed'),
    maxTries = bounded(v['max-tries'] ?? 18, 0, 60, 'max-tries');
  if (v.variant && (v.before || v.after))
    throw Error('Use a single --variant or a --before/--after pair, not both.');
  const oneWalk =
    ['cover', 'explore'].includes(cmd) &&
    (v.variant || (!v.before && !v.after && Object.keys(project.variants).length === 1));
  const variants =
    cmd === 'run' || oneWalk
      ? [v.variant ?? Object.keys(project.variants).at(-1)]
      : [v.before ?? 'before', v.after ?? 'after'];
  if (
    variants.some((k) => !Object.hasOwn(project.variants, k)) ||
    new Set(variants).size !== variants.length
  )
    throw Error(
      'Choose distinct editions in the manifest: ' + Object.keys(project.variants).join(', '),
    );
  if (v.profile && !Object.hasOwn(project.profiles, v.profile))
    throw Error('Unknown profile: ' + v.profile);
  if (v.condition && !Object.hasOwn(project.conditions, v.condition))
    throw Error('Unknown condition: ' + v.condition);
  const samples = bounded(v.samples ?? 4, 1, 15, 'samples');
  const walk = ['explore', 'cover'].includes(cmd)
    ? (project.walks ?? []).find((w) => w.id === (v.walk ?? project.walks?.[0]?.id))
    : null;
  if (['explore', 'cover'].includes(cmd) && !walk)
    throw Error('Select a playbook declared in this local manifest');
  if ((v.profiles || v.conditions) && cmd !== 'explore')
    throw Error('Plural profiles/conditions are for explore only');
  if ((v.profile && v.profiles) || (v.condition && v.conditions))
    throw Error('Use singular or plural profile/condition, not both');
  const list = (s, allowed, fallback) => {
    const a = s ? s.split(',') : [fallback];
    if (new Set(a).size !== a.length || a.some((x) => !Object.hasOwn(allowed, x)))
      throw Error('Invalid or duplicate matrix item: ' + a.join(','));
    return a;
  };
  let journeys;
  if (cmd === 'cover') {
    journeys = schedulePairs(
      walk,
      seed,
      v.profile ?? walk.profile,
      bounded(v.budget ?? Math.min(36, walk.controls.length ** 2), 1, 36, 'budget'),
    );
    for (const j of journeys) j.condition = v.condition ?? walk.condition;
  } else if (cmd === 'explore') {
    const actors = list(v.profiles, project.profiles, v.profile ?? walk.profile),
      envs = list(v.conditions, project.conditions, v.condition ?? walk.condition);
    if (actors.length * envs.length * samples > 36)
      throw Error(
        'Explore is bounded to 36 generated cases per run; use fewer samples/profiles/conditions',
      );
    journeys = [];
    const matrix = actors.length * envs.length > 1;
    let tag = 0;
    for (const actor of actors)
      for (const env of envs) {
        tag++;
        for (let i = 0; i < samples; i++) {
          const j = makeWalk(
            walk,
            (seed + i) >>> 0,
            actor,
            matrix ? tag : undefined,
            project.profiles,
          );
          j.condition = env;
          journeys.push(j);
        }
      }
  } else journeys = project.journeys.filter((j) => !v.case || v.case === j.id);
  if (!journeys.length) throw Error('Unknown case: ' + v.case);
  const out = await prepareOutput(v.out),
    lab = await createLab(project),
    t0 = performance.now(),
    cases = [],
    created = new Date().toISOString();
  try {
    log(logo + ' / ' + project.name + ' / ' + variants.join(' → ') + ' / seed ' + seed);
    for (const j of journeys) {
      const c = await analyzeJourney(lab, j, {
        variants,
        confirm: bounded(v.confirm ?? 1, 1, 5, 'confirm'),
        out,
        seed,
        profile: v.profile,
        condition: v.condition,
        reduce: v.reduce !== false && maxTries > 0,
        maxTries,
        trace: v.trace === true,
      });
      c.exports = await exportRegression(out, project, c);
      cases.push(c);
      log(
        '  ' +
          c.classification.padEnd(16) +
          c.id +
          '  ' +
          c.results.map((x) => x.variant + ':' + x.status).join(' / ') +
          (c.reduction?.verified
            ? '  [' + c.reduction.original + '→' + c.reduction.retained + ' steps]'
            : ''),
      );
    }
    await writePlaywrightConfig(out);
    const report = {
      schema: 1,
      toolVersion,
      created,
      browserVersion: lab.version,
      nodeVersion: process.versions.node,
      mode:
        cmd === 'cover'
          ? 'ordered-pair coverage'
          : cmd === 'run'
            ? 'single edition'
            : cmd === 'explore'
              ? 'seeded play exploration'
              : 'compare',
      projectName: project.name,
      manifestRelative: path.relative(out, project.manifestPath).split(path.sep).join('/'),
      variants,
      seed,
      durationMs: Math.round(performance.now() - t0),
      summary: summary(cases),
      failureGroups: matrixSummary(cases),
      cases,
    };
    if (cmd === 'cover') {
      report.coverage = pairCoverage(cases, walk);
      await fs.writeFile(path.join(out, 'coverage.html'), coverageHtml(report.coverage));
      log(
        'Pair coverage: ' +
          report.coverage.evaluated +
          '/' +
          report.coverage.possible +
          ' evaluated. ' +
          path.join(out, 'coverage.html'),
      );
    }
    await writeReport(out, report);
    if (v.share) {
      await writeShareable(out, report);
      log('Offline share: ' + path.join(out, 'share.html'));
    }
    log('HTML: ' + path.join(out, 'index.html'));
    log('JSON: ' + path.join(out, 'run.json'));
    return exitStatus(cases);
  } finally {
    await lab.close();
  }
}
