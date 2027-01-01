/** Observe a single, deliberately distinctive in-game color using captured pixels (including Canvas).
 * Public evidence only: no read of canvas/game objects. The view is normalized to a common grid so
 * that endpoint PNGs (often full size) and downscaled compositor PNGs use comparable units. */
export function sampleColorSprite(image, rule) {
  const { width: iw, height: ih, data } = image,
    max = 240,
    scale = max / Math.max(iw, ih),
    W = Math.max(1, Math.round(iw * scale)),
    H = Math.max(1, Math.round(ih * scale));
  const r = rule.region,
    left = Math.max(0, Math.floor(r.x * W)),
    top = Math.max(0, Math.floor(r.y * H)),
    right = Math.min(W, Math.ceil((r.x + r.width) * W)),
    bottom = Math.min(H, Math.ceil((r.y + r.height) * H));
  const w = right - left,
    h = bottom - top;
  const rgb = [1, 3, 5].map((i) => parseInt(rule.color.slice(i, i + 2), 16)),
    tol = rule.tolerance ?? 16,
    min = rule.minPixels ?? 6;
  if (w < 2 || h < 2) return { state: 'insufficient', visible: false, components: 0, grid: [W, H] };
  const mask = new Uint8Array(w * h),
    stack = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    const iy = Math.min(ih - 1, Math.floor(((top + y + 0.5) * ih) / H));
    for (let x = 0; x < w; x++) {
      const ix = Math.min(iw - 1, Math.floor(((left + x + 0.5) * iw) / W)),
        i = (iy * iw + ix) * 4;
      mask[y * w + x] =
        data[i + 3] >= 200 &&
        Math.abs(data[i] - rgb[0]) <= tol &&
        Math.abs(data[i + 1] - rgb[1]) <= tol &&
        Math.abs(data[i + 2] - rgb[2]) <= tol
          ? 1
          : 0;
    }
  }
  let count = 0,
    first = null,
    second = 0;
  for (let at = 0; at < mask.length; at++) {
    if (!mask[at]) continue;
    let n = 0,
      sp = 0,
      x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1;
    mask[at] = 0;
    stack[sp++] = at;
    while (sp) {
      const i = stack[--sp],
        x = i % w,
        y = (i / w) | 0;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[i - 1]) {
        mask[i - 1] = 0;
        stack[sp++] = i - 1;
      }
      if (x + 1 < w && mask[i + 1]) {
        mask[i + 1] = 0;
        stack[sp++] = i + 1;
      }
      if (y > 0 && mask[i - w]) {
        mask[i - w] = 0;
        stack[sp++] = i - w;
      }
      if (y + 1 < h && mask[i + w]) {
        mask[i + w] = 0;
        stack[sp++] = i + w;
      }
    }
    if (n < min) continue;
    count++;
    if (!first || n > first.n) {
      if (first) second = first.n;
      first = { n, x0, y0, x1, y1 };
    } else if (n > second) second = n;
  }
  if (!first) return { state: 'missing', visible: false, components: 0, grid: [W, H] };
  if (second >= first.n * 0.3)
    return { state: 'ambiguous', visible: false, components: count, grid: [W, H] };
  const round = (n) => +n.toFixed(5),
    box = {
      x: round((left + first.x0) / W),
      y: round((top + first.y0) / H),
      width: round((first.x1 - first.x0 + 1) / W),
      height: round((first.y1 - first.y0 + 1) / H),
    };
  return { state: 'seen', visible: true, components: count, grid: [W, H], pixels: first.n, box };
}
export function analyzeColorSprite(frames, rule) {
  // Chromium downscales the compositor stream; PNG endpoint screenshots may use another rasterization grid.
  // Never mistake that switch for a changed component, or let it hide the real recovery.
  if (
    frames.some((f) => f.source === 'compositor') &&
    frames.some((f) => ['baseline', 'ending'].includes(f.source))
  ) {
    const indices = [];
    for (let i = 0; i < frames.length; i++) if (frames[i].source === 'compositor') indices.push(i);
    if (indices.length < 3)
      return {
        status: 'inconclusive',
        description: 'Not enough like-for-like compositor frames for a color-sprite trajectory',
      };
    const result = analyzeColorSprite(
      indices.map((i) => ({ ...frames[i], source: undefined })),
      rule,
    );
    if (
      result.status === 'pass' &&
      frames.some((f) => ['baseline', 'ending'].includes(f.source) && f.sprite?.state !== 'seen')
    )
      return {
        status: 'inconclusive',
        description: 'Endpoint has no unambiguous color anchor; cannot certify a clean run',
      };
    if (result.status === 'fail')
      return {
        ...result,
        first: indices[result.first],
        recovery: indices[result.recovery],
        context: result.context.map((i) => indices[i]),
        captureSeries: 'consistent compositor samples',
      };
    return result;
  }
  const valid = (f) => f?.sprite?.state === 'seen',
    area = (f) => f.sprite.box.width * f.sprite.box.height,
    aspect = (f) => f.sprite.box.width / f.sprite.box.height;
  const unknown = (f) => !f.sprite || ['ambiguous', 'insufficient'].includes(f.sprite.state);
  const seen = frames.filter(valid).length;
  if (frames.length < 3 || seen < 2)
    return {
      status: 'inconclusive',
      description: 'Not enough clear reference/recovery samples for the selected color',
    };
  let open = false;
  for (let i = 1; i < frames.length - 1; i++) {
    const b = frames[i - 1],
      p = frames[i];
    if (!valid(b) || unknown(p)) continue;
    if (i > 1 && valid(frames[i - 2]) && Math.abs(area(frames[i - 2]) / area(b) - 1) > 0.26)
      continue;
    const a = valid(p) ? area(p) / area(b) : 0,
      s = valid(p) ? aspect(p) / aspect(b) : 0;
    const shape =
      valid(p) && rule.maxAspectRatio && (s >= rule.maxAspectRatio || s <= 1 / rule.maxAspectRatio);
    if (valid(p) && !shape && a < rule.maxAreaRatio && a > 1 / rule.maxAreaRatio) continue;
    const type = !valid(p) ? 'visibility' : shape ? 'shape' : 'size';
    for (let j = i + 1; j < frames.length; j++) {
      const end = frames[j],
        dt = end.at - p.at;
      if (dt > rule.maxDurationMs || unknown(end)) break;
      if (
        valid(end) &&
        Math.abs(area(end) / area(b) - 1) <= 0.23 &&
        (!rule.maxAspectRatio || Math.abs(aspect(end) / aspect(b) - 1) <= 0.23)
      ) {
        return {
          status: 'fail',
          description: 'Captured temporary color-sprite ' + type + ' excursion and recovery',
          first: i,
          recovery: j,
          context: [i - 1, i, j],
          msToNextDarkerFrame: undefined,
          msToRecovery: Math.round(dt),
          baseBox: b.sprite.box,
          pulseBox: p.sprite.box ?? null,
          referencePixels: b.sprite.pixels,
          pulsePixels: p.sprite.pixels ?? 0,
        };
      }
      if (j === frames.length - 1) open = true;
    }
  }
  if (frames.some(unknown))
    return {
      status: 'inconclusive',
      description:
        'Color anchor is ambiguous or the observation region is too small; cannot certify a clean run',
    };
  if (open || !valid(frames.at(-1)))
    return {
      status: 'inconclusive',
      description: 'Color-sprite excursion did not establish a recovered endpoint',
    };
  return {
    status: 'pass',
    description: 'No matching bounded excursion of the selected color blob in captured frames',
  };
}
