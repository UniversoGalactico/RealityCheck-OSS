import { sampleColorSprite } from './color-sprite.mjs';
import { PNG } from 'pngjs';
import { performance } from 'node:perf_hooks';

export function brightFraction(image, region) {
  const { data, width, height } = image;
  let white = 0,
    total = 0;
  const left = region ? Math.max(0, Math.floor(width * region.x)) : 0,
    top = region ? Math.max(0, Math.floor(height * region.y)) : 0;
  const right = region ? Math.min(width, Math.ceil(width * (region.x + region.width))) : width,
    bottom = region ? Math.min(height, Math.ceil(height * (region.y + region.height))) : height;
  if (right - left < 2 || bottom - top < 2)
    throw Error('The selected region has too few pixels in this capture.');
  const stride = Math.max(1, Math.floor(Math.max(right - left, bottom - top) / 96));
  for (let y = top; y < bottom; y += stride)
    for (let x = left; x < right; x += stride) {
      const i = (y * width + x) * 4;
      total++;
      if (data[i] >= 235 && data[i + 1] >= 235 && data[i + 2] >= 235 && data[i + 3] >= 230) white++;
    }
  return white / total;
}
// A bright frame is not sufficient: it must be followed by recovery within the window.
// Report observation, not intent: deliberate flashes can also match.
export function analyzePulse(frames, rule) {
  let start = -1;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.bright >= rule.minBrightFraction) {
      if (start < 0) start = i;
      continue;
    }
    if (start > 0 && frames[start - 1].bright < rule.minBrightFraction) {
      const duration = frames[i].at - frames[start].at;
      const peak = Math.max(...frames.slice(start, i).map((x) => x.bright)),
        contrast = peak - Math.max(frames[start - 1].bright, frames[i].bright);
      if (
        duration >= 0 &&
        duration <= rule.maxDurationMs &&
        contrast >= (rule.minContrastDelta ?? 0)
      )
        return {
          status: 'fail',
          description: 'Brief near-white frame(s) observed between darker frames',
          first: start,
          peakBrightFraction: +peak.toFixed(4),
          contrastDelta: +contrast.toFixed(4),
          last: i - 1,
          context: [start - 1, start, i],
          msToNextDarkerFrame: Math.round(duration),
        };
    }
    start = -1;
  }
  if (start >= 0 && start > 0 && frames.at(-1).at - frames[start].at <= rule.maxDurationMs)
    return {
      status: 'inconclusive',
      description: 'Bright excursion still open at the capture boundary',
    };
  if (frames.length < 3 || frames.every((f) => f.bright >= rule.minBrightFraction))
    return {
      status: 'inconclusive',
      description: 'Insufficient baseline/recovery samples to evaluate a transient',
    };
  return {
    status: 'pass',
    description: 'No matching bright-to-dark transition in captured frames',
  };
}
export function contactSheet(buffers, region, boxes = []) {
  const cells = buffers.map((b) => PNG.sync.read(b)),
    w = 310,
    h = Math.ceil((w * cells[0].height) / cells[0].width);
  const out = new PNG({ width: w * cells.length + 4 * (cells.length - 1), height: h });
  out.data.fill(48);
  for (let j = 0; j < cells.length; j++) {
    const im = cells[j];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a =
            4 *
            (Math.min(im.height - 1, Math.floor((y * im.height) / h)) * im.width +
              Math.min(im.width - 1, Math.floor((x * im.width) / w))),
          b = 4 * (y * out.width + j * (w + 4) + x);
        im.data.copy(out.data, b, a, a + 4);
      }
  }
  if (region)
    for (let k = 0; k < cells.length; k++) {
      const x1 = Math.min(w - 1, Math.floor(w * region.x)),
        x2 = Math.min(w - 1, Math.ceil(w * (region.x + region.width)) - 1),
        y1 = Math.min(h - 1, Math.floor(h * region.y)),
        y2 = Math.min(h - 1, Math.ceil(h * (region.y + region.height)) - 1);
      const dot = (x, y) => {
        const i = 4 * (y * out.width + k * (w + 4) + x);
        out.data[i] = 255;
        out.data[i + 1] = 175;
        out.data[i + 2] = 48;
        out.data[i + 3] = 255;
      };
      for (let x = x1; x <= x2; x++)
        if (x % 8 < 5) {
          dot(x, y1);
          dot(x, y2);
        }
      for (let y = y1; y <= y2; y++)
        if (y % 8 < 5) {
          dot(x1, y);
          dot(x2, y);
        }
    }
  for (let k = 0; k < boxes.length; k++) {
    const box = boxes[k];
    if (!box) continue;
    const x1 = Math.max(0, Math.min(w - 1, Math.floor(box.x * w))),
      x2 = Math.min(w - 1, Math.ceil((box.x + box.width) * w) - 1),
      y1 = Math.max(0, Math.min(h - 1, Math.floor(box.y * h))),
      y2 = Math.min(h - 1, Math.ceil((box.y + box.height) * h) - 1);
    const d = (x, y) => {
      const i = (y * out.width + k * (w + 4) + x) * 4;
      out.data.set([68, 233, 255, 255], i);
    };
    for (let x = x1; x <= x2; x++) {
      d(x, y1);
      d(x, y2);
    }
    for (let y = y1; y <= y2; y++) {
      d(x1, y);
      d(x2, y);
    }
  }
  return PNG.sync.write(out);
}
export async function beginCapture(page, region, probe) {
  const cdp = await page.context().newCDPSession(page),
    t0 = performance.now(),
    frames = [];
  let dropped = 0,
    ended = false,
    decodeErrors = 0;
  function append(buf, source) {
    if (ended) return;
    if (frames.length >= 120) {
      dropped++;
      return;
    }
    const at = performance.now() - t0;
    try {
      const im = PNG.sync.read(buf);
      const bright = brightFraction(im, region);
      const sprite = probe ? sampleColorSprite(im, probe) : null;
      frames.push({ at, bright, source, buf, ...(sprite ? { sprite } : {}) });
    } catch {
      decodeErrors++;
    }
  }
  const receiver = (e) => {
    void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
    append(Buffer.from(e.data, 'base64'), 'compositor');
  };
  cdp.on('Page.screencastFrame', receiver);
  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: 480,
    maxHeight: 370,
    everyNthFrame: 1,
  });
  append(await page.screenshot({ timeout: 2000 }), 'baseline');
  return async function stop() {
    append(await page.screenshot({ timeout: 2000 }), 'ending');
    await cdp.send('Page.stopScreencast').catch(() => {});
    ended = true;
    cdp.off('Page.screencastFrame', receiver);
    await cdp.detach().catch(() => {});
    return {
      frames,
      dropped,
      decodeErrors,
      clock: 'host receipt in milliseconds, not a display refresh clock',
    };
  };
}
