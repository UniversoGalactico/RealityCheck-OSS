/** Watch one opted-in DOM sprite using public layout, not the application's data model.
 * This is animation-frame geometry, not physical GPU presentation or canvas pixels. */
export async function startGeometry(page, id, controls = {}) {
  const desc = Object.hasOwn(controls, id) ? controls[id] : { testId: id };
  if (!desc.testId && !desc.domId)
    throw Error(
      'For frame-by-frame geometry bind a stable public DOM ID or test ID, not a changing accessible name.',
    );
  const handle = await page.evaluateHandle((desc) => {
    const samples = [];
    let frame = 0,
      t0 = performance.now(),
      capHit = false;
    function read(t) {
      const e = desc.domId
          ? document.getElementById(desc.domId)
          : document.querySelector('[data-testid="' + CSS.escape(desc.testId) + '"]'),
        r = e?.getBoundingClientRect(),
        style = e && getComputedStyle(e);
      const visible = Boolean(
        r &&
          r.width > 0 &&
          r.height > 0 &&
          e.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false &&
          style.opacity !== '0' &&
          style.visibility !== 'hidden',
      );
      if (samples.length < 260)
        samples.push({
          at: Math.round(t - t0),
          visible,
          width: r ? +r.width.toFixed(2) : 0,
          height: r ? +r.height.toFixed(2) : 0,
          x: r ? +r.x.toFixed(2) : null,
          y: r ? +r.y.toFixed(2) : null,
        });
      else capHit = true;
      frame = requestAnimationFrame(read);
    }
    read(t0);
    return {
      stop: () => {
        cancelAnimationFrame(frame);
        return { samples, capHit };
      },
    };
  }, desc);
  await page.waitForTimeout(65);
  return async () => {
    try {
      return await handle.evaluate((h) => h.stop());
    } finally {
      await handle.dispose();
    }
  };
}
export function analyzeGeometry(frames, r) {
  if (frames.length < 5)
    return {
      status: 'inconclusive',
      description: 'Not enough layout frames to establish baseline',
    };
  const area = (f) => f.width * f.height,
    aspect = (f) => (f.height > 0 ? f.width / f.height : 0);
  // Compare to an immediately preceding stable baseline; ignore permanent transitions.
  for (let i = 2; i < frames.length - 1; i++) {
    const a = frames[i - 2],
      b = frames[i - 1];
    if (
      !a.visible ||
      !b.visible ||
      area(b) < 1 ||
      Math.abs(area(a) / area(b) - 1) > 0.15 ||
      (r.maxAspectRatio && Math.abs(aspect(a) / aspect(b) - 1) > 0.15)
    )
      continue;
    const first = frames[i],
      base = area(b),
      ratio = area(first) / base;
    const shape = aspect(first) / aspect(b),
      shapePulse = Boolean(
        r.maxAspectRatio && (shape >= r.maxAspectRatio || shape <= 1 / r.maxAspectRatio),
      );
    if (first.visible && ratio < r.maxAreaRatio && ratio > 1 / r.maxAreaRatio && !shapePulse)
      continue;
    const kind = first.visible ? (shapePulse ? 'shape pulse' : 'size pulse') : 'visibility pulse';
    for (let k = i + 1; k < frames.length; k++) {
      const recover = frames[k],
        duration = recover.at - first.at;
      if (duration > r.maxDurationMs) break;
      if (
        recover.visible &&
        Math.abs(area(recover) / base - 1) <= 0.15 &&
        (!r.maxAspectRatio || Math.abs(aspect(recover) / aspect(b) - 1) <= 0.15)
      )
        return {
          status: 'fail',
          description: 'Observed temporary ' + kind + ' with a return to previous size',
          first: i,
          recovery: k,
          ...(r.maxAspectRatio
            ? { baseAspect: +aspect(b).toFixed(3), pulseAspect: +aspect(first).toFixed(3) }
            : {}),
          baseArea: +base.toFixed(2),
          pulseArea: +area(first).toFixed(2),
          msToRecovery: duration,
          context: [i - 1, i, k],
        };
    }
  }
  if (frames.filter((f) => f.visible).length < 3)
    return { status: 'inconclusive', description: 'Sprite did not establish a visible reference' };
  return {
    status: 'pass',
    description:
      'No temporary loss or out-of-range area excursion returning to baseline in sampled geometry',
  };
}
export function geometrySvg(samples, indices = [], includeAspect = false) {
  const W = 510,
    H = 126,
    x = (i) => 12 + (i * (W - 24)) / Math.max(1, samples.length - 1),
    areas = samples.map((f) => (f.visible ? Math.log2(1 + f.width * f.height) : 0)),
    max = Math.max(1, ...areas);
  const y = (a) => H - 18 - (a / max) * (H - 40),
    pts = areas.map((a, i) => x(i).toFixed(1) + ',' + y(a).toFixed(1)).join(' ');
  const dots = indices
    .map(
      (i, n) =>
        '<circle cx="' +
        x(i) +
        '" cy="' +
        y(areas[i]) +
        '" r="4" fill="' +
        (n === 1 ? '#ff9a7d' : '#e6f5ea') +
        '"/>',
    )
    .join('');
  const base = samples.find((f) => f.visible && f.width && f.height),
    baseAspect = base ? base.width / base.height : 1;
  const aspectLine = includeAspect
    ? '<polyline fill="none" stroke="#ffb466" stroke-dasharray="4 3" stroke-width="2" points="' +
      samples
        .map(
          (f, i) =>
            x(i).toFixed(1) +
            ',' +
            (f.visible && f.height
              ? Math.max(
                  25,
                  Math.min(
                    105,
                    67 - 17 * Math.log2(Math.max(0.01, f.width / f.height / baseAspect)),
                  ),
                )
              : 106
            ).toFixed(1),
        )
        .join(' ') +
      '"/><text x="320" y="16" fill="#ffb466" font-family="monospace" font-size="9">DASHED: RELATIVE ASPECT</text>'
    : '';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Observed sprite area over animation samples; log scale" viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '"><rect width="100%" height="100%" rx="8" fill="#102322"/><path d="M12 108 H498" stroke="#395146"/><polyline fill="none" stroke="#a5e9be" stroke-width="2" points="' +
    pts +
    '"/>' +
    dots +
    aspectLine +
    '<text x="12" y="16" font-family="monospace" font-size="10" fill="#bbcfc3">LOG AREA / ORDERED ANIMATION SAMPLES</text></svg>'
  );
}
