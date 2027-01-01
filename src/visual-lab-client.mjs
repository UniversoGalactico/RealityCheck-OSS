export function startVisualLab(sampleColorSprite) {
  const $ = (id) => document.getElementById(id),
    c = $('picture'),
    o = $('overlay'),
    ctx = c.getContext('2d', { willReadFrequently: true }),
    ox = o.getContext('2d');
  const pct = (n) => Math.round(n * 1000) / 1000,
    clamp = (n) => Math.max(0, Math.min(1, n));
  let picture = null,
    mode = 'region',
    down = null,
    rule = null,
    loadId = 0;
  const region = () => {
    const a = ['x', 'y', 'w', 'h'].map((id) => Number($(id).value));
    if (
      a.some(
        (n, i) => !Number.isFinite(n) || n < 0 || n > 1 || $(['x', 'y', 'w', 'h'][i]).value === '',
      ) ||
      a[2] < 0.03 ||
      a[3] < 0.03 ||
      a[0] + a[2] > 1.000000001 ||
      a[1] + a[3] > 1.000000001
    )
      return null;
    return { x: a[0], y: a[1], width: a[2], height: a[3] };
  };
  function update() {
    $('saved').textContent = '';
    const r = region(),
      t = Number($('tol').value),
      sprite = $('kind').value === 'stableColorSprite';
    $('colorTools').hidden = !sprite;
    $('pick').disabled = !sprite;
    ox.clearRect(0, 0, o.width, o.height);
    if (!r || (sprite && (!Number.isInteger(t) || t < 0 || t > 60 || $('tol').value === ''))) {
      rule = null;
      $('code').textContent =
        'Invalid input. Keep the region inside the image, at least 3% on each axis.';
      $('health').textContent = 'No valid calibration';
      $('save').disabled = true;
      return;
    }
    rule = sprite
      ? {
          kind: 'stableColorSprite',
          region: r,
          color: $('color').value,
          tolerance: t,
          minPixels: 6,
          maxAreaRatio: 1.8,
          maxAspectRatio: 2,
          maxDurationMs: 380,
        }
      : {
          kind: 'noBlankPulse',
          region: r,
          minBrightFraction: 0.8,
          minContrastDelta: 0.5,
          maxDurationMs: 380,
        };
    $('code').textContent = JSON.stringify(rule, null, 2);
    $('save').disabled = !picture;
    if (!picture) return;
    const W = o.width,
      H = o.height;
    ox.lineWidth = Math.max(2, W / 420);
    ox.strokeStyle = '#ffdd42';
    ox.strokeRect(
      r.x * W + 1,
      r.y * H + 1,
      Math.max(0, r.width * W - 2),
      Math.max(0, r.height * H - 2),
    );
    if (!sprite) {
      $('health').textContent =
        'Region selected. A sequence of captured frames is required to evaluate a pulse.';
      return;
    }
    const s = sampleColorSprite(picture, rule);
    $('save').disabled = s.state !== 'seen';
    $('health').textContent =
      {
        seen: 'Unique anchor found',
        missing: 'No matching anchor',
        ambiguous: 'Ambiguous: multiple similar components',
        insufficient: 'Insufficient sampled region',
      }[s.state] +
      ' · ' +
      s.components +
      ' component(s)' +
      (s.state === 'seen' ? '' : ' · Narrow the area or pick a distinctive color to save.');
    if (s.box) {
      const b = s.box;
      ox.strokeStyle = '#ec58de';
      ox.strokeRect(b.x * W, b.y * H, b.width * W, b.height * H);
    }
  }
  function setMode(m) {
    mode = m;
    $('pick').setAttribute('aria-pressed', String(m === 'pick'));
    $('region').setAttribute('aria-pressed', String(m === 'region'));
  }
  const pos = (e) => {
    const b = c.getBoundingClientRect();
    return [clamp((e.clientX - b.left) / b.width), clamp((e.clientY - b.top) / b.height)];
  };
  const pointRegion = (p, q) => {
    let x = pct(Math.min(p[0], q[0])),
      y = pct(Math.min(p[1], q[1])),
      w = pct(Math.max(p[0], q[0]) - x),
      h = pct(Math.max(p[1], q[1]) - y);
    if (w <= 0 || h <= 0) return;
    [x, y, w, h].forEach((n, i) => ($(['x', 'y', 'w', 'h'][i]).value = n));
    update();
  };
  c.addEventListener('pointerdown', (e) => {
    if (!picture || !e.isPrimary || e.button !== 0) return;
    const p = pos(e);
    if (mode === 'pick' && $('kind').value === 'stableColorSprite') {
      const i =
        (Math.min(c.height - 1, Math.floor(p[1] * c.height)) * c.width +
          Math.min(c.width - 1, Math.floor(p[0] * c.width))) *
        4;
      $('color').value =
        '#' +
        Array.from(picture.data.slice(i, i + 3))
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('');
      update();
      return;
    }
    down = p;
    c.setPointerCapture(e.pointerId);
  });
  c.addEventListener('pointermove', (e) => {
    if (down) pointRegion(down, pos(e));
  });
  c.addEventListener('pointerup', (e) => {
    if (down) pointRegion(down, pos(e));
    down = null;
  });
  c.addEventListener('pointercancel', () => (down = null));
  $('region').onclick = () => setMode('region');
  $('pick').onclick = () => setMode('pick');
  for (const id of ['x', 'y', 'w', 'h', 'color', 'tol', 'kind'])
    $(id).oninput = () => {
      if ($('kind').value === 'noBlankPulse') setMode('region');
      update();
    };
  async function load(src, id) {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (id !== loadId) return;
    if (!img.width || !img.height || img.width * img.height > 4000000)
      throw Error('Choose a PNG of at most four million pixels.');
    c.width = o.width = img.width;
    c.height = o.height = img.height;
    ctx.drawImage(img, 0, 0);
    picture = ctx.getImageData(0, 0, c.width, c.height);
    $('error').textContent = '';
    update();
  }
  $('file').onchange = async () => {
    const f = $('file').files[0],
      id = ++loadId;
    if (!f) return;
    let url;
    try {
      if (f.size > 6000000) throw Error('PNG must be at most 6 MB.');
      const a = new Uint8Array(await f.slice(0, 24).arrayBuffer());
      if (
        a.length !== 24 ||
        ![137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every((n, i) => a[i] === n)
      )
        throw Error('This file is not a PNG.');
      const v = new DataView(a.buffer),
        w = v.getUint32(16),
        h = v.getUint32(20);
      if (!w || !h || w * h > 4000000) throw Error('Choose a PNG of at most four million pixels.');
      url = URL.createObjectURL(f);
      await load(url, id);
    } catch (e) {
      if (id === loadId) $('error').textContent = e.message + ' Previous screenshot retained.';
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  };
  $('save').onclick = () => {
    if (!rule || !picture || $('save').disabled) return;
    const u = URL.createObjectURL(
      new Blob([JSON.stringify(rule, null, 2) + '\n'], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = u;
    a.download = 'check.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2500);
    $('saved').textContent = 'Saved check.json. Import it in your check editor.';
  };
  update();
  const initial = JSON.parse($('source').textContent);
  if (!initial) {
    $('replace').open = true;
    $('health').textContent = 'Choose a local screenshot to begin.';
  }
  if (initial)
    load(initial, ++loadId).catch((e) => {
      $('error').textContent = e.message;
    });
}
