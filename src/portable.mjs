import { inspectTabRoute } from './keyboard-route.mjs';
import { inspectLayout } from './layout.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGeometry, analyzeGeometry } from './geometry.mjs';
import { sampleColorSprite, analyzeColorSprite } from './color-sprite.mjs';
import { beginCapture, analyzePulse, brightFraction } from './visual.mjs';
import { withEnvironment } from './environment-observation.mjs';
import { createInputRuntime } from './inputs.mjs';
import { deliveryFor } from './delivery.mjs';
import { locate } from './locators.mjs';
import { readOracle } from './oracles.mjs';
import { serveFixture, STATIC_TYPES } from './static.mjs';
const pkg = fileURLToPath(new URL('../package.json', import.meta.url));
const rel = (dir, file) => {
  const native = path.relative(dir, file);
  if (path.isAbsolute(native))
    throw Error(
      'Keep the source, builds and export folder on the same drive for relocatable tests.',
    );
  const p = native.split(path.sep).map(encodeURIComponent).join('/');
  return p.startsWith('.') ? p : './' + p;
};
export function testLoader(dir) {
  return [
    "import { createRequire } from 'node:module'; import { existsSync } from 'node:fs';",
    'const requireHere = createRequire(import.meta.url);',
    'const sourcePackage=new URL(' + JSON.stringify(rel(dir, pkg)) + ',import.meta.url);',
    "const pw=(existsSync(sourcePackage)?createRequire(sourcePackage):requireHere)('playwright/test');",
  ].join('\n');
}
export async function exportPortable(root, project, c, record) {
  const sprite = c.check.kind === 'stableSprite',
    color = c.check.kind === 'stableColorSprite',
    flash = color || c.check.kind === 'noBlankPulse';
  const dir = path.join(root, 'portable');
  await fs.mkdir(dir, { recursive: true });
  const builds = Object.fromEntries(
    Object.entries(project.variantConfigs).map(([key, b]) => [
      key,
      { root: rel(dir, b.root), entry: b.entry, query: b.query },
    ]),
  );
  const lines = [
    '// Independent Playwright test. No RealityCheck runtime imports.',
    '// To move it into a different repo: npm install -D playwright' +
      (flash ? ' pngjs' : '') +
      ', then set RC_FIXTURE_ROOT to the chosen build directory.',
    "import http from 'node:http';import {createHash} from 'node:crypto';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';",
    "import {performance} from 'node:perf_hooks';import {setTimeout as pause} from 'node:timers/promises';",
    testLoader(dir),
    'const {test,expect}=pw;',
    ...(flash
      ? [
          "const {PNG}=(existsSync(sourcePackage)?createRequire(sourcePackage):requireHere)('pngjs');",
          sampleColorSprite.toString(),
          analyzeColorSprite.toString(),
          brightFraction.toString(),
          analyzePulse.toString(),
          beginCapture.toString(),
        ]
      : []),
    ...(sprite ? [startGeometry.toString(), analyzeGeometry.toString()] : []),
    'const types=' + JSON.stringify(STATIC_TYPES) + ';',
    serveFixture.toString(),
    locate.toString(),
    deliveryFor.toString(),
    createInputRuntime.toString(),
    withEnvironment.toString(),
    ...(c.check.kind === 'tabReachable' ? [inspectTabRoute.toString()] : []),
    inspectLayout.toString(),
    readOracle.toString(),
    'const builds=' + JSON.stringify(builds) + ';',
    'const controls=' + JSON.stringify(record.controls ?? {}) + ';',
    'const check=' + JSON.stringify(record.check) + ';',
    'const steps=' + JSON.stringify(record.steps) + ';',
    'const cfg=' + JSON.stringify(record.environment) + ';',
    "test.use({headless:true,viewport:cfg.viewport,hasTouch:!!cfg.touch,deviceScaleFactor:cfg.deviceScaleFactor??1,serviceWorkers:'block',locale:'en-US',timezoneId:'UTC',reducedMotion:cfg.reducedMotion??'no-preference',acceptDownloads:false,launchOptions:process.env.REALITYCHECK_CHROMIUM?{executablePath:process.env.REALITYCHECK_CHROMIUM}:{}});",
    'test(' + JSON.stringify(c.title) + ',async({context,page})=>{',
    '  const build=builds[process.env.RC_EDITION||' +
      JSON.stringify(record.variant) +
      "];if(!build)throw Error('Unknown fixture edition');",
    "  const root=process.env.RC_FIXTURE_ROOT||fileURLToPath(new URL(build.root+'/',import.meta.url));",
    '  const fixture=await serveFixture(root,build.entry);context.setDefaultTimeout(900);context.setDefaultNavigationTimeout(4000);',
    "  try{const io=await createInputRuntime(context,page,cfg,fixture.origin,controls);await page.goto(fixture.origin+'/'+build.entry+build.query,{waitUntil:'load'});await io.settle();",
    ...(flash
      ? [
          "    const stop=await beginCapture(page,check.region,check.kind==='stableColorSprite'?check:null);await io.play(steps,performance.now());await pause(check.maxDurationMs+32);const c=await stop();const r=check.kind==='stableColorSprite'?analyzeColorSprite(c.frames,check):analyzePulse(c.frames,check);if((c.dropped||c.decodeErrors)&&r.status==='pass')r.status='inconclusive';",
        ]
      : sprite
        ? [
            "    const stop=await startGeometry(page,check.id,controls);await io.play(steps,performance.now());await pause(check.maxDurationMs+32);const c=await stop();const r=analyzeGeometry(c.samples,check);if(c.capHit&&r.status==='pass')r.status='inconclusive';",
          ]
        : [
            '    await io.play(steps,performance.now());const r=await readOracle(page,check,controls,io);',
          ]),
    "    const observed=withEnvironment(r,io.policyObservations());expect(observed.status,JSON.stringify(observed)).toBe('pass');}finally{await fixture.close();}",
    '});',
    '',
  ];
  const name = c.id + '.spec.mjs';
  await fs.writeFile(path.join(dir, name), lines.join('\n'));
  await fs.writeFile(
    path.join(dir, 'playwright.config.mjs'),
    testLoader(dir) +
      "\nexport default pw.defineConfig({testDir:'.',testMatch:'*.spec.mjs',workers:1,timeout:30000,reporter:'list',outputDir:'../portable-results'});\n",
  );
  return 'portable/' + name;
}
