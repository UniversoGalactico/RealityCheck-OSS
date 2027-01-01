const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function evidenceDetail(o) {
  if (Array.isArray(o.route))
    return (
      '<div class="facts">Tab presses: ' +
      esc(o.tabCount) +
      ' · Focus route (tags only): ' +
      o.route.map(esc).join(' → ') +
      '</div>'
    );
  if (o.layout?.kind === 'pointer sample') {
    return (
      '<div class="facts">Read-only hit test: <b>' +
      o.layout.hits +
      '/5</b> reached this control. Each point (CSS x,y → top surface): ' +
      o.layout.sample
        .map((p) => esc([p.x, p.y].join(',')) + ' → ' + esc(p.top) + (p.hit ? ' ✓' : ' ×'))
        .join(' · ') +
      '</div>'
    );
  }
  if (o.layout?.kind === 'text box') {
    return (
      '<div class="facts">Client box ' +
      esc(o.layout.client.join('×')) +
      ' CSS px; measured content ' +
      esc(o.layout.scroll.join('×')) +
      '; overflow ' +
      esc(o.layout.policy.join('/')) +
      '. Intentional clipping is not automatically a defect.</div>'
    );
  }
  if (o.coverage?.colorAnchor) {
    return (
      '<div class="facts"><b>' +
      esc(o.coverage.colorAnchor) +
      '</b> color anchor · ' +
      o.coverage.captured +
      ' compositor/endpoint samples · amber: watched region; cyan: measured blob. Same colors or occlusion can make the result inconclusive.</div>'
    );
  }
  if (o.coverage) {
    const peaks = o.coverage.frames.map((f) => f.bright),
      peak = Math.max(0, ...peaks);
    const line =
      o.msToNextDarkerFrame !== undefined
        ? '<b>' + o.msToNextDarkerFrame + ' ms</b> to next darker sample · '
        : '';
    return (
      '<div class="facts">' +
      line +
      '<b>' +
      Math.round(peak * 100) +
      '%</b> brightest sampled white area · ' +
      o.coverage.captured +
      ' captured samples' +
      (o.coverage.region
        ? ' · outlined region (normalized ' +
          esc(
            [
              o.coverage.region.x,
              o.coverage.region.y,
              o.coverage.region.width,
              o.coverage.region.height,
            ].join(', '),
          ) +
          ')'
        : ' · full frame') +
      '</div>'
    );
  }
  if (o.geometry) {
    const span =
      o.msToRecovery !== undefined
        ? '<b>' + o.msToRecovery + ' ms</b> to observed recovery · '
        : '';
    const ratio =
      o.baseArea > 0
        ? ' · area ratio <b>' + Number((o.pulseArea / o.baseArea).toFixed(2)) + '×</b>'
        : '';
    return (
      '<div class="facts">' +
      span +
      o.geometry.sampleCount +
      ' layout samples' +
      ratio +
      (o.baseAspect ? ' · aspect ' + esc(o.baseAspect) + ' → ' + esc(o.pulseAspect) : '') +
      '</div>'
    );
  }
  return '';
}
export function timelineHtml(r) {
  const list = r.log ?? [],
    network = r.network ?? [];
  const lines = list
    .map(
      (e) =>
        '<tr><td>' +
        esc(e.atMs) +
        ' ms</td><td>' +
        esc(e.op) +
        ' ' +
        esc(e.id) +
        '</td><td>' +
        esc(e.delivery?.copies === 2 ? '×2' : e.delivery?.copies === 0 ? 'dropped' : e.status) +
        '</td></tr>',
    )
    .join('');
  const transfers = network.length
    ? '<p class="mono">Local data requests: ' +
      network
        .map((n) => esc(n.path) + ' (' + (n.offline ? 'offline' : esc(n.delayMs) + ' ms') + ')')
        .join(' · ') +
      '</p>'
    : '';
  return (
    '<details class="timeline"><summary>Observed input timeline (' +
    list.length +
    ')</summary>' +
    (lines
      ? '<table><thead><tr><th>Time</th><th>Input</th><th>Delivery</th></tr></thead><tbody>' +
        lines +
        '</tbody></table>'
      : '<p>Initial state; no input needed.</p>') +
    transfers +
    '</details>'
  );
}
export function scopeHtml(report) {
  const strata = new Map();
  for (const c of report.cases) {
    const k = c.profile + ' / ' + c.condition;
    const a = strata.get(k) ?? { name: k, n: 0, observed: 0, unknown: 0 };
    a.n++;
    if (c.results.some((r) => r.status === 'fail')) a.observed++;
    if (c.results.some((r) => !['pass', 'fail'].includes(r.status))) a.unknown++;
    strata.set(k, a);
  }
  return (
    '<details class="scope"><summary>Tested behavior and environments · ' +
    strata.size +
    ' combinations</summary><div class="scroll"><table><thead><tr><th>Input profile / condition</th><th>Cases</th><th>Cases with any failure</th><th>Unknown</th></tr></thead><tbody>' +
    [...strata.values()]
      .map(
        (a) =>
          '<tr><td>' +
          esc(a.name) +
          '</td><td>' +
          a.n +
          '</td><td>' +
          a.observed +
          '</td><td>' +
          a.unknown +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table></div></details>'
  );
}
export function navHtml(cases) {
  return (
    '<nav aria-label="Jump to case"><span class="mono">JUMP TO</span> ' +
    cases.map((c) => '<a href="#case-' + esc(c.id) + '">' + esc(c.id) + '</a>').join(' ') +
    '</nav>'
  );
}

export function individualFrames(r) {
  const cov = r.observation?.coverage,
    idx = cov?.contactSheetIndices;
  if (!Array.isArray(idx) || !idx.length) return '';
  const rows = idx
    .map((n, i) => {
      const f = cov.frames?.[n],
        im = r.artifacts?.['sample-' + i + '.png'];
      if (!im || !f) return '';
      const first = cov.frames[0]?.at ?? f.at,
        ms = Math.max(0, Math.round(f.at - first));
      return (
        '<div class="raw-frame"><p><b>Sample ' +
        (n + 1) +
        ' / ' +
        cov.captured +
        '</b> · ' +
        ms +
        ' ms after first capture</p><a href="' +
        esc(im) +
        '"><img loading="lazy" src="' +
        esc(im) +
        '" alt="Unaltered browser sample ' +
        (n + 1) +
        '"></a></div>'
      );
    })
    .join('');
  return rows
    ? '<details class="frame-inspector"><summary>Inspect original samples individually</summary><p>Static originals, no animation. Labels are sampled browser time, not a guarantee every display refresh was captured.</p>' +
        rows +
        '</details>'
    : '';
}

export function assetReceipts(r) {
  const a = r.assets;
  if (!a) return '';
  const pairs = Object.entries(a.paths ?? {});
  return (
    '<details><summary>Observed build bytes · ' +
    pairs.length +
    ' local asset(s)</summary><p>SHA-256 of the actual static responses observed in this browser run. This is not a full build inventory, signature or secret scan. Compare unchanged paths with replay --strict-build. Paths omit queries.</p><div class="scroll"><table><thead><tr><th>Local path</th><th>SHA-256</th></tr></thead><tbody>' +
    pairs
      .map(([p, h]) => '<tr><td>' + esc(p) + '</td><td><code>' + esc(h) + '</code></td></tr>')
      .join('') +
    '</tbody></table></div>' +
    (a.overflow ? '<p>Path collection reached its cap.</p>' : '') +
    '</details>'
  );
}
