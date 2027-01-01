import { chromium } from 'playwright';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { serveFixture } from './static.mjs';
import { withEnvironment } from './environment-observation.mjs';
import { createInputRuntime } from './inputs.mjs';
import { beginTrace } from './trace.mjs';
import { readOracle } from './oracles.mjs';
import { startGeometry, analyzeGeometry, geometrySvg } from './geometry.mjs';
import { analyzeColorSprite } from './color-sprite.mjs';
import { beginCapture, analyzePulse, contactSheet } from './visual.mjs';

export async function createLab(project) {
  let browser;
  const servers = new Map(),
    targets = {};
  try {
    for (const [edition, build] of Object.entries(project.variantConfigs)) {
      const key = build.root + '|' + build.entry;
      if (!servers.has(key)) servers.set(key, await serveFixture(build.root, build.entry));
      targets[edition] = {
        origin: servers.get(key).origin,
        entry: build.entry,
        query: build.query,
      };
    }
    browser = await chromium.launch({
      headless: true,
      ...(process.env.REALITYCHECK_CHROMIUM
        ? { executablePath: process.env.REALITYCHECK_CHROMIUM }
        : {}),
    });
  } catch (e) {
    await Promise.all([...servers.values()].map((s) => s.close()));
    throw Error(
      'Could not open fixture or start Chromium. Run: npx playwright install chromium --only-shell (or set REALITYCHECK_CHROMIUM to a compatible local executable). ' +
        String(e.message).split('\n')[0],
    );
  }
  return {
    browser,
    targets,
    project,
    version: browser.version(),
    close: async () => {
      try {
        await browser.close();
      } finally {
        await Promise.all([...servers.values()].map((s) => s.close()));
      }
    },
  };
}
export async function exercise(
  lab,
  { journey, variant, condition, steps, proof = false, trace = false },
) {
  const targetBuild = lab.targets[variant],
    cfg = lab.project.conditions[condition],
    start = performance.now();
  let io = null,
    stopTrace = null,
    traceNote = null;
  const artifacts = {};
  let context,
    stopCapture = null,
    stopGeometry = null,
    result,
    phase = 'setup',
    covered = false;

  try {
    context = await lab.browser.newContext({
      viewport: cfg.viewport,
      hasTouch: cfg.touch === true,
      deviceScaleFactor: cfg.deviceScaleFactor ?? 1,
      serviceWorkers: 'block',
      locale: 'en-US',
      timezoneId: 'UTC',
      reducedMotion: cfg.reducedMotion ?? 'no-preference',
      acceptDownloads: false,
    });
    context.setDefaultTimeout(900);
    context.setDefaultNavigationTimeout(4000);
    if (trace) stopTrace = await beginTrace(context);
    const page = await context.newPage();
    io = await createInputRuntime(context, page, cfg, targetBuild.origin, lab.project.controls);
    await page.goto(targetBuild.origin + '/' + targetBuild.entry + targetBuild.query, {
      waitUntil: 'load',
    });
    await io.settle();
    const color = journey.check.kind === 'stableColorSprite';
    const visual = color || journey.check.kind === 'noBlankPulse';
    if (journey.check.kind === 'stableSprite')
      stopGeometry = await startGeometry(page, journey.check.id, lab.project.controls);
    if (visual)
      stopCapture = await beginCapture(page, journey.check.region, color ? journey.check : null);
    phase = 'input';
    await io.play(steps, start);
    phase = 'check';
    if (visual) {
      // Leave a recovery window even when the minimized journey has no explicit sleep.
      await pause(journey.check.maxDurationMs + 32);
      const capt = await stopCapture();
      stopCapture = null;
      const verdict = color
        ? analyzeColorSprite(capt.frames, journey.check)
        : analyzePulse(capt.frames, journey.check);
      const frames = capt.frames.map(({ buf, ...f }) => ({
        ...f,
        at: Math.round(f.at),
        bright: +f.bright.toFixed(4),
      }));
      const indices =
        verdict.context ??
        Array.from(new Set([0, Math.floor((frames.length - 1) / 2), frames.length - 1])).filter(
          (i) => i >= 0,
        );
      if (proof && indices.length) {
        artifacts['frames.png'] = contactSheet(
          indices.map((i) => capt.frames[i].buf),
          journey.check.region,
          indices.map((i) => capt.frames[i].sprite?.box),
        );
        for (let j = 0; j < indices.length; j++)
          artifacts['sample-' + j + '.png'] = capt.frames[indices[j]].buf;
      }
      const overflow = capt.dropped > 0 || capt.decodeErrors > 0;
      result = {
        ...verdict,
        ...(overflow && verdict.status === 'pass'
          ? { status: 'inconclusive', description: 'Incomplete or undecodable sample window' }
          : {}),
        coverage: {
          ...(color
            ? { colorAnchor: journey.check.color, normalization: '240 unit grid by longest side' }
            : {}),
          region: journey.check.region ?? null,
          minContrastDelta: journey.check.minContrastDelta ?? 0,
          captured: frames.length,
          discardedAtCap: capt.dropped,
          decodeErrors: capt.decodeErrors,
          clock: capt.clock,
          frames,
          contactSheetIndices: indices,
        },
      };
      covered = true;
    } else if (stopGeometry) {
      await pause(journey.check.maxDurationMs + 32);
      const g = await stopGeometry();
      stopGeometry = null;
      const verdict = analyzeGeometry(g.samples, journey.check);
      result = {
        ...verdict,
        ...(g.capHit && verdict.status === 'pass'
          ? { status: 'inconclusive', description: 'Layout sample cap reached' }
          : {}),
        geometry: {
          sampleCount: g.samples.length,
          capHit: g.capHit,
          clock: 'page animation-frame timestamps in milliseconds',
          samples: g.samples,
        },
      };
      if (proof)
        artifacts['geometry.svg'] = Buffer.from(
          geometrySvg(g.samples, verdict.context, Boolean(journey.check.maxAspectRatio)),
        );
    } else result = await readOracle(page, journey.check, lab.project.controls, io);
    if (proof) artifacts['final.png'] = await page.screenshot({ timeout: 2500 });
  } catch (e) {
    result = { status: 'blocked', reason: String(e.message).split('\n')[0].slice(0, 460), phase };
  } finally {
    if (stopGeometry) await stopGeometry().catch(() => {});
    if (stopCapture && !covered) await stopCapture().catch(() => {});
    if (stopTrace) {
      try {
        const buf = await stopTrace();
        if (buf) artifacts['trace.zip'] = buf;
        else traceNote = 'Trace exceeded 12 MiB cap';
      } catch (e) {
        traceNote = 'Trace unavailable: ' + e.message;
      }
    }
    if (context) await context.close().catch(() => {});
  }
  result = withEnvironment(result, io?.policyObservations() ?? []);
  return {
    variant,
    condition,
    environment: io?.policyObservations() ?? [],
    status: result.status,
    observation: result,
    durationMs: Math.round(performance.now() - start),
    steps,
    log: io?.log ?? [],
    network: io?.network ?? [],
    assets: io?.provenance() ?? null,
    pageErrors: io?.pageErrors ?? [],
    traceNote,
    artifacts,
  };
}
