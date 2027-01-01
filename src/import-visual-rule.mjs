/** Read the finite, versioned shapes exported by this visual lab. No selectors, code,
 * paths, bindings or actions can be imported through this path. The core manifest parser
 * then checks all imported journeys on add. Pure for use in the offline workbench. */
export function decodeVisualRule(raw) {
  const allowed = {
    stableColorSprite: [
      'kind',
      'region',
      'color',
      'tolerance',
      'minPixels',
      'maxAreaRatio',
      'maxAspectRatio',
      'maxDurationMs',
    ],
    noBlankPulse: ['kind', 'region', 'minBrightFraction', 'minContrastDelta', 'maxDurationMs'],
  };
  const fail = () => {
    throw Error(
      'Not a supported visual-lab rule. Export a valid check.json from the visual rule lab.',
    );
  };
  const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const finite = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
  const int = (n, lo, hi) => Number.isInteger(n) && finite(n, lo, hi);
  if (
    !plain(raw) ||
    !Object.hasOwn(allowed, raw.kind) ||
    Object.keys(raw).some((k) => !allowed[raw.kind].includes(k))
  )
    fail();
  const r = raw.region;
  if (
    !plain(r) ||
    Object.keys(r).some((k) => !['x', 'y', 'width', 'height'].includes(k)) ||
    !finite(r.x, 0, 1) ||
    !finite(r.y, 0, 1) ||
    !finite(r.width, 0.03, 1) ||
    !finite(r.height, 0.03, 1) ||
    r.x + r.width > 1.000000001 ||
    r.y + r.height > 1.000000001 ||
    !int(raw.maxDurationMs, 30, 1200)
  )
    fail();
  if (
    raw.kind === 'stableColorSprite' &&
    (typeof raw.color !== 'string' ||
      !/^#[\da-f]{6}$/i.test(raw.color) ||
      !int(raw.tolerance, 0, 60) ||
      !int(raw.minPixels, 3, 200) ||
      !finite(raw.maxAreaRatio, 1.4, 50) ||
      !finite(raw.maxAspectRatio, 1.4, 50))
  )
    fail();
  if (
    raw.kind === 'noBlankPulse' &&
    (!finite(raw.minBrightFraction, 0.7, 1) || !finite(raw.minContrastDelta, 0, 1))
  )
    fail();
  return raw;
}
