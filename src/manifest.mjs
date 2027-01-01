import fs from 'node:fs/promises';
import path from 'node:path';
import { validateWalks } from './walks.mjs';
import { validateDelivery } from './delivery.mjs';
import { validateControls } from './locators.mjs';
import { compileProfiles } from './profiles.mjs';
const keyRE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const assert = (test, msg) => {
  if (!test) throw Error('Invalid scenario: ' + msg);
};
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fields = (x, allowed, label) => {
  assert(object(x), label + ' must be an object');
  for (const k of Object.keys(x))
    assert(allowed.includes(k), 'unknown ' + label + ' property: ' + k);
};
const stepKeys = {
  click: ['id'],
  focus: ['id'],
  navigate: ['id'],
  fill: ['id', 'value'],
  select: ['id', 'value'],
  key: ['key'],
  wait: ['ms'],
  offline: ['value'],
  viewport: ['width', 'height'],
  settle: [],
};
const ruleKeys = {
  tabReachable: ['id', 'maxTabs'],
  receivesPointer: ['id', 'minHits'],
  textFits: ['id', 'axes', 'tolerancePx'],
  count: ['id', 'value'],
  visible: ['id'],
  value: ['id', 'value'],
  checked: ['id', 'value'],
  pageFits: [],
  noPageErrors: [],
  sameText: ['left', 'right'],
  focused: ['id'],
  insideViewportX: ['id'],
  text: ['id', 'value'],
  attribute: ['id', 'name', 'value'],
  stableSprite: ['id', 'maxAreaRatio', 'maxAspectRatio', 'maxDurationMs'],
  noBlankPulse: ['minBrightFraction', 'maxDurationMs', 'minContrastDelta', 'region'],
  stableColorSprite: [
    'region',
    'color',
    'tolerance',
    'minPixels',
    'maxAreaRatio',
    'maxAspectRatio',
    'maxDurationMs',
  ],
};
const string = (s, max = 180) => typeof s === 'string' && s.length > 0 && s.length <= max;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export function validId(s) {
  return typeof s === 'string' && keyRE.test(s);
}
export function checkStep(s) {
  assert(s && typeof s === 'object', 'step must be an object');
  if (Object.hasOwn(stepKeys, s.op)) fields(s, ['op', ...stepKeys[s.op]], 'action');
  switch (s.op) {
    case 'fill':
    case 'select':
      assert(
        validId(s.id) && typeof s.value === 'string' && s.value.length <= 180,
        'form action needs an ID and synthetic value up to 180 characters',
      );
      break;
    case 'navigate':
    case 'click':
    case 'focus':
      assert(validId(s.id), 'invalid control ID');
      break;
    case 'key':
      assert(
        [
          'Escape',
          'Tab',
          'Shift+Tab',
          'Enter',
          'ArrowRight',
          'ArrowLeft',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
          'Space',
        ].includes(s.key) ||
          (typeof s.key === 'string' && /^[A-Za-z0-9]$/.test(s.key)),
        'unsupported key',
      );
      break;
    case 'wait':
      assert(integer(s.ms, 0, 1200), 'wait must be 0–1200 ms');
      break;
    case 'offline':
      assert(typeof s.value === 'boolean', 'offline requires boolean');
      break;
    case 'viewport':
      assert(integer(s.width, 240, 1920) && integer(s.height, 240, 1200), 'viewport out of range');
      break;
    case 'settle':
      break;
    default:
      throw Error('Invalid scenario: unknown action ' + s.op);
  }
}
export function checkRule(r) {
  assert(r && typeof r === 'object', 'expected rule');
  if (Object.hasOwn(ruleKeys, r.kind)) fields(r, ['kind', ...ruleKeys[r.kind]], 'check');
  switch (r.kind) {
    case 'tabReachable':
      assert(
        validId(r.id) && integer(r.maxTabs ?? 48, 1, 96),
        'Tab route needs a control and a 1–96 key budget',
      );
      break;
    case 'receivesPointer':
      assert(
        validId(r.id) && integer(r.minHits ?? 3, 1, 5),
        'pointer target and minimum 1–5 points',
      );
      break;
    case 'textFits':
      assert(
        validId(r.id) &&
          ['x', 'y', 'both'].includes(r.axes ?? 'x') &&
          integer(r.tolerancePx ?? 1, 0, 16),
        'text fit axes and 0–16 CSS pixel tolerance',
      );
      break;
    case 'count':
      assert(
        validId(r.id) && integer(r.value, 0, 10000),
        'count rule requires a nonnegative bounded integer',
      );
      break;
    case 'visible':
      assert(validId(r.id), 'invalid visibility control');
      break;
    case 'value':
      assert(validId(r.id) && typeof r.value === 'string' && r.value.length <= 180, 'value rule');
      break;
    case 'checked':
      assert(validId(r.id) && typeof r.value === 'boolean', 'checked rule');
      break;
    case 'pageFits':
    case 'noPageErrors':
      break;
    case 'sameText':
      assert(validId(r.left) && validId(r.right), 'invalid text controls');
      break;
    case 'focused':
    case 'insideViewportX':
      assert(validId(r.id), 'invalid check control');
      break;
    case 'text':
      assert(validId(r.id) && string(r.value, 240), 'text rule needs ID and value');
      break;
    case 'attribute':
      assert(
        validId(r.id) &&
          /^(aria-[a-z-]+|disabled|checked|value)$/.test(r.name) &&
          typeof r.value === 'string' &&
          r.value.length < 100,
        'attribute rule',
      );
      break;
    case 'stableSprite':
      assert(
        r.maxAspectRatio === undefined ||
          (Number.isFinite(r.maxAspectRatio) && r.maxAspectRatio >= 1.4 && r.maxAspectRatio <= 50),
        'aspect excursion must be 1.4–50',
      );
      assert(
        validId(r.id) &&
          typeof r.maxAreaRatio === 'number' &&
          r.maxAreaRatio >= 1.4 &&
          r.maxAreaRatio <= 50 &&
          integer(r.maxDurationMs, 30, 1200),
        'sprite observation bounds',
      );
      break;
    case 'stableColorSprite': {
      assert(
        typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color),
        'color must be a six-digit RGB hex value',
      );
      assert(
        integer(r.tolerance ?? 16, 0, 60) && integer(r.minPixels ?? 6, 3, 200),
        'invalid color tolerance or minimum grid pixels',
      );
      assert(
        Number.isFinite(r.maxAreaRatio) &&
          r.maxAreaRatio >= 1.4 &&
          r.maxAreaRatio <= 50 &&
          (r.maxAspectRatio === undefined ||
            (Number.isFinite(r.maxAspectRatio) &&
              r.maxAspectRatio >= 1.4 &&
              r.maxAspectRatio <= 50)) &&
          integer(r.maxDurationMs, 30, 1200),
        'invalid color-sprite bounds',
      );
      fields(r.region, ['x', 'y', 'width', 'height'], 'color observation region');
      const { x, y, width, height } = r.region;
      assert(
        [x, y, width, height].every(Number.isFinite) &&
          x >= 0 &&
          y >= 0 &&
          width >= 0.03 &&
          height >= 0.03 &&
          x + width <= 1.000000001 &&
          y + height <= 1.000000001,
        'color region must fit the normalized viewport',
      );
      break;
    }
    case 'noBlankPulse':
      if (r.region !== undefined) {
        fields(r.region, ['x', 'y', 'width', 'height'], 'normalized region');
        const { x, y, width, height } = r.region;
        assert(
          [x, y, width, height].every(Number.isFinite) &&
            x >= 0 &&
            y >= 0 &&
            width >= 0.03 &&
            height >= 0.03 &&
            x + width <= 1.000000001 &&
            y + height <= 1.000000001,
          'region must be inside [0..1] and cover at least 3% per axis',
        );
      }
      assert(
        r.minContrastDelta === undefined ||
          (Number.isFinite(r.minContrastDelta) &&
            r.minContrastDelta >= 0 &&
            r.minContrastDelta <= 1),
        'contrast delta must be 0–1',
      );
      assert(
        typeof r.minBrightFraction === 'number' &&
          r.minBrightFraction >= 0.7 &&
          r.minBrightFraction <= 1 &&
          integer(r.maxDurationMs, 30, 1200),
        'blank pulse bounds',
      );
      break;
    default:
      throw Error('Invalid scenario: unknown rule ' + r.kind);
  }
}
function validateCondition(c) {
  assert(c && typeof c === 'object' && c.viewport, 'condition needs viewport');
  fields(
    c,
    [
      'viewport',
      'touch',
      'latencyMs',
      'delays',
      'inputDelivery',
      'cpuSlowdown',
      'deviceScaleFactor',
      'reducedMotion',
    ],
    'condition',
  );
  fields(c.viewport, ['width', 'height'], 'viewport');
  if (c.delays !== undefined) assert(object(c.delays), 'delays must be a map');
  validateDelivery(c.inputDelivery);
  assert([1, 2, 4, 6].includes(c.cpuSlowdown ?? 1), 'CPU slowdown must be 1, 2, 4 or 6');
  assert([1, 1.5, 2].includes(c.deviceScaleFactor ?? 1), 'deviceScaleFactor must be 1, 1.5 or 2');
  assert(
    ['reduce', 'no-preference'].includes(c.reducedMotion ?? 'no-preference'),
    'unknown motion preference',
  );
  assert(
    c.viewport.width * c.viewport.height * (c.deviceScaleFactor ?? 1) ** 2 <= 4000000,
    'physical viewport exceeds four million pixels',
  );
  checkStep({ op: 'viewport', width: c.viewport.width, height: c.viewport.height });
  assert(integer(c.latencyMs ?? 0, 0, 2000), 'condition latency out of range');
  if (c.touch !== undefined) assert(typeof c.touch === 'boolean', 'touch must be boolean');
  for (const [name, ms] of Object.entries(c.delays ?? {})) {
    assert(
      /^\/[\w./-]+$/.test(name) && !name.includes('..') && integer(ms, 0, 2000),
      'asset latency out of range',
    );
  }
}
export async function loadProject(file) {
  const manifestPath = path.resolve(file),
    info = await fs.stat(manifestPath);
  assert(info.size < 240000, 'manifest too big');
  const raw = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  fields(
    raw,
    [
      '$schema',
      'schema',
      'name',
      'root',
      'entry',
      'variants',
      'conditions',
      'journeys',
      'walks',
      'controls',
      'personas',
    ],
    'manifest',
  );
  validateControls(raw.controls);
  const profiles = compileProfiles(raw.personas);
  assert(object(raw.variants) && object(raw.conditions), 'variants and conditions must be maps');
  assert(raw.schema === 1, 'requires schema 1');
  assert(string(raw.name, 120), 'project name required');
  assert(string(raw.root, 240) && string(raw.entry, 140), 'local root and entry required');
  assert(
    !path.isAbsolute(raw.root) && !raw.root.includes('://'),
    'root must be a local relative folder',
  );
  assert(
    /^[\w/-]+\.html$/.test(raw.entry) && !raw.entry.includes('..'),
    'entry must be a local HTML filename',
  );
  const root = await fs.realpath(path.resolve(path.dirname(manifestPath), raw.root));
  assert((await fs.stat(root)).isDirectory(), 'root is not a directory');
  const entry = await fs.realpath(path.join(root, raw.entry));
  assert(
    entry.startsWith(root + path.sep) && (await fs.stat(entry)).isFile(),
    'entry must be a file in root',
  );
  assert(
    raw.variants && Object.keys(raw.variants).length >= 1 && Object.keys(raw.variants).length <= 8,
    '1–8 editions required',
  );
  const variantConfigs = {};
  const queryOK = (q) => typeof q === 'string' && /^([?][^#\s]{0,175})?$/.test(q);
  for (const [k, v] of Object.entries(raw.variants)) {
    assert(validId(k), 'invalid edition ID');
    if (typeof v === 'string') {
      assert(queryOK(v), 'invalid edition query');
      variantConfigs[k] = { root, entry: raw.entry, query: v };
      continue;
    }
    assert(
      v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        Object.keys(v).every((key) => ['root', 'entry', 'query'].includes(key)),
      'invalid edition configuration',
    );
    const rootName = v.root ?? raw.root,
      entryName = v.entry ?? raw.entry,
      query = v.query ?? '';
    assert(
      string(rootName, 240) && !path.isAbsolute(rootName) && !rootName.includes('://'),
      'edition root must be local/relative',
    );
    assert(
      typeof entryName === 'string' &&
        /^[\w/-]+\.html$/.test(entryName) &&
        !entryName.includes('..') &&
        queryOK(query),
      'invalid edition entry/query',
    );
    const variantRoot = await fs.realpath(path.resolve(path.dirname(manifestPath), rootName)),
      variantEntry = await fs.realpath(path.join(variantRoot, entryName));
    assert(
      (await fs.stat(variantRoot)).isDirectory() &&
        variantEntry.startsWith(variantRoot + path.sep) &&
        (await fs.stat(variantEntry)).isFile(),
      'edition entry outside build',
    );
    variantConfigs[k] = { root: variantRoot, entry: entryName, query };
  }
  assert(
    raw.conditions &&
      Object.keys(raw.conditions).length >= 1 &&
      Object.keys(raw.conditions).length <= 16,
    '1–16 conditions required',
  );
  for (const [k, c] of Object.entries(raw.conditions)) {
    assert(validId(k), 'condition ID');
    validateCondition(c);
  }
  assert(
    Array.isArray(raw.journeys) && raw.journeys.length >= 1 && raw.journeys.length <= 50,
    '1–50 journeys required',
  );
  const used = new Set();
  for (const j of raw.journeys) {
    fields(j, ['id', 'title', 'profile', 'condition', 'steps', 'check'], 'journey');
    assert(validId(j.id) && !used.has(j.id), 'duplicate or invalid journey ID');
    used.add(j.id);
    assert(
      string(j.title, 150) &&
        Object.hasOwn(profiles, j.profile) &&
        Object.hasOwn(raw.conditions, j.condition),
      'invalid journey title/profile/condition',
    );
    assert(Array.isArray(j.steps) && j.steps.length <= 40, 'maximum 40 steps');
    j.steps.forEach(checkStep);
    checkRule(j.check);
  }
  validateWalks(raw.walks, raw, { validId, checkStep, checkRule, profiles });
  for (const w of raw.walks ?? [])
    if (used.has(w.id)) throw Error('Invalid scenario: a playbook and journey cannot share an ID');
  return { ...raw, profiles, manifestPath, root, entry: raw.entry, variantConfigs };
}
