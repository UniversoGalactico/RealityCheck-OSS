import fs from 'node:fs/promises';
import path from 'node:path';
import { scout } from './scout.mjs';
import { createInputRuntime } from './inputs.mjs';
import { openingLayout } from './opening-layout.mjs';
import { openingReport } from './opening-report.mjs';

export const reviewSizes = [
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'square', width: 900, height: 900, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'compact', width: 320, height: 568, touch: true },
];
export function assess(a, b, issues, blocked, loaded, local = {}, policy = []) {
  const reasons = [],
    notes = [];
  if (!loaded) reasons.push('The entry did not finish loading.');
  if (!a.measurable || !b.measurable)
    reasons.push(
      a.visualSurface || b.visualSurface
        ? 'A graphical surface was present, but its content could not be verified by opening layout checks. Inspect the screenshot or author a visual rule.'
        : 'No visible text, image or standard control could be established. An empty mount or a CSS-only drawing needs manual review.',
    );
  if (a.bounded || b.bounded)
    notes.push('The bounded DOM inspection reached its limit. Not every element was sampled.');
  const external = Object.values(blocked).reduce((n, x) => n + x, 0);
  const declared = {};
  for (const sample of [a, b])
    for (const [k, x] of Object.entries(sample.externalDeclarations ?? {}))
      declared[k] = Math.max(declared[k] ?? 0, x);
  const broken = (b.brokenImages ?? []).some((i) =>
    (a.brokenImages ?? []).some(
      (j) => i.element === j.element && i.width === j.width && i.height === j.height,
    ),
  );
  const essential =
    ['script', 'document', 'stylesheet'].some((t) => blocked[t] || declared[t]) ||
    Boolean(broken && blocked.image);
  const missingCore = ['script', 'document', 'stylesheet'].some((t) => local[t]);
  const constrained = policy.includes('script-evaluation');
  if (constrained)
    reasons.push(
      'Script evaluation was blocked by Content Security Policy. This may be an environment limitation.',
    );
  if (['xhr', 'fetch'].some((t) => local[t] || blocked[t]))
    notes.push(
      'A data request failed or was blocked. Its importance to the app was not established; this review only checks the sampled opening screen.',
    );
  if (missingCore)
    reasons.push(
      'A same-origin app resource failed to load. Check that this is the complete static build.',
    );
  if (broken)
    reasons.push(
      'A visible image did not decode in either sample. Check its screenshot and source build.',
    );
  if (essential)
    reasons.push(
      'The page declares or requested external resources that this offline run cannot execute. Their importance to the app is unverified.',
    );
  if (issues > 0)
    reasons.push(issues + ' uncaught page exception' + (issues === 1 ? '' : 's') + ' observed.');
  const repeated = a.overflow > 1 && b.overflow > 1;
  if (repeated)
    reasons.push('Document extends ' + b.overflow + ' CSS px past the viewport in both samples.');
  else if (a.overflow > 1 || b.overflow > 1)
    reasons.push('Width changed between observations; overflow was not stable.');
  const status =
    !loaded || !a.measurable || !b.measurable || essential || missingCore || constrained
      ? 'incomplete'
      : issues || repeated || broken
        ? 'inspect'
        : a.overflow > 1 || b.overflow > 1
          ? 'incomplete'
          : 'clear';
  return { status, reasons, notes, external, declaredResources: declared };
}
async function observe(lab, edition, size, dest) {
  const cfg = {
    viewport: { width: size.width, height: size.height },
    hasTouch: size.touch,
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
    acceptDownloads: false,
    locale: 'en-US',
    timezoneId: 'UTC',
  };
  const context = await lab.browser.newContext(cfg);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(2500);
    const target = lab.targets[edition],
      io = await createInputRuntime(context, page, {}, target.origin);
    let loaded = true;
    try {
      const res = await page.goto(target.origin + '/' + target.entry + target.query, {
        waitUntil: 'load',
        timeout: 5000,
      });
      if (!res?.ok()) loaded = false;
      await io.settle();
    } catch {
      loaded = false;
    }
    const first = await openingLayout(page);
    // Not a continuous recording or promise to catch animation frames.
    await page.waitForTimeout(120);
    const second = await openingLayout(page);
    const screenshot = edition + '-' + size.name + '.png';
    await page.screenshot({ path: path.join(dest, screenshot), timeout: 3000 });
    return {
      edition,
      device: size.name,
      width: size.width,
      height: size.height,
      touch: size.touch,
      ...assess(
        first,
        second,
        io.pageErrors.length,
        io.blockedTypes,
        loaded,
        io.failedLocalTypes,
        io.policyObservations(),
      ),
      samples: [first, second],
      exceptions: io.pageErrors.length,
      environment: io.policyObservations(),
      blockedResources: { ...io.blockedTypes },
      failedLocalResources: { ...io.failedLocalTypes },
      screenshot,
    };
  } finally {
    await context.close();
  }
}
export async function firstReview(build, options, log = console.log) {
  const dest = path.resolve(options.out);
  const results = [];
  let version;
  const { manifest } = await scout(
    build,
    options,
    () => {},
    async (lab) => {
      version = lab.version;
      for (const edition of Object.keys(lab.targets))
        for (const size of reviewSizes) {
          try {
            results.push(await observe(lab, edition, size, dest));
          } catch {
            results.push({
              edition,
              device: size.name,
              width: size.width,
              height: size.height,
              touch: size.touch,
              status: 'incomplete',
              reasons: ['Observation could not be completed; no passing verdict was inferred.'],
              samples: [],
              blockedResources: {},
              exceptions: null,
            });
          }
        }
    },
  );
  const data = {
    schema: 1,
    project: manifest.name,
    browser: version,
    scope:
      'Opening screen only; two layout samples per viewport, no buttons pressed, no business-logic or full accessibility verdict.',
    results,
  };
  await fs.writeFile(path.join(dest, 'review.json'), JSON.stringify(data, null, 2) + '\n');
  await fs.writeFile(path.join(dest, 'index.html'), openingReport(data));
  const count = (s) => results.filter((v) => v.status === s).length;
  log(
    'Opening review · ' +
      count('clear') +
      ' clear · ' +
      count('inspect') +
      ' to inspect · ' +
      count('incomplete') +
      ' incomplete',
  );
  log('Open ' + path.join(dest, 'index.html'));
  log('No controls were activated. Findings are observations to inspect, not a whole-app verdict.');
  return count('incomplete') ? 2 : 0;
}
