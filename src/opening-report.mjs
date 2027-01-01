import { readFileSync } from 'node:fs';
const style = readFileSync(new URL('./templates/report.css', import.meta.url), 'utf8');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const count = (xs, t) => xs.filter((x) => x.status === t).length;
export function openingReport(d) {
  const xs = d.results,
    n = count(xs, 'inspect'),
    u = count(xs, 'incomplete'),
    clear = count(xs, 'clear');
  const title = n
    ? 'Review ' + n + ' screen' + (n === 1 ? '' : 's')
    : u
      ? 'Opening check incomplete'
      : 'No opening issue observed';
  const headline = n
    ? 'The browser found a condition worth inspecting. A wide playfield or canvas may be intentional.'
    : u
      ? 'Some screens could not be verified offline. Missing evidence is not a pass.'
      : 'The sampled screens fit. No uncaught exception or visibly broken image was observed. App behavior has not been tested.';
  const ordered = [...xs].sort(
    (a, b) =>
      ['inspect', 'incomplete', 'clear'].indexOf(a.status) -
      ['inspect', 'incomplete', 'clear'].indexOf(b.status),
  );
  // Compare only directly observed labels of like-sized openings, never visual identity.
  // Unchanged/single-build results do not add another panel to the report.
  const changes = xs
    .filter((r) => r.edition === 'after')
    .flatMap((r) => {
      const before = xs.find(
        (x) =>
          x.edition === 'before' &&
          x.device === r.device &&
          x.width === r.width &&
          x.height === r.height,
      );
      return before && before.status !== r.status
        ? [
            {
              device: r.device,
              width: r.width,
              height: r.height,
              from: before.status,
              to: r.status,
            },
          ]
        : [];
    });
  const changesPanel = changes.length
    ? '<section class="segment"><h2>Changed opening checks</h2><p>Same viewport in each build. These are status changes, not proof of a defect or a visual match.</p><ul>' +
      changes
        .map(
          (x) =>
            '<li><strong>' +
            esc(x.device) +
            '</strong> · ' +
            x.width +
            ' × ' +
            x.height +
            ': ' +
            esc(x.from) +
            ' → ' +
            esc(x.to) +
            '</li>',
        )
        .join('') +
      '</ul></section>'
    : '';
  function row(r, open) {
    const b = r.samples.at(-1),
      h = b?.hints ?? [],
      broken = b?.brokenImages ?? [],
      local = Object.entries(r.failedLocalResources ?? {}),
      declared = Object.entries(r.declaredResources ?? {}),
      resources = Object.entries(r.blockedResources ?? {});
    return (
      '<details class="case"' +
      (open ? ' open' : '') +
      '><summary><span class="chip ' +
      { clear: 'good', inspect: 'bad', incomplete: 'warn' }[r.status] +
      '">' +
      esc({ clear: 'clear', inspect: 'inspect', incomplete: 'incomplete' }[r.status]) +
      '</span><span>' +
      esc(r.edition) +
      ' / ' +
      esc(r.device) +
      ' · ' +
      r.width +
      ' × ' +
      r.height +
      '</span></summary><div class="case-body"><p>' +
      esc(r.reasons?.join(' ') || 'No measured opening issue in these two samples.') +
      '</p>' +
      (r.notes?.length ? '<p class="muted">' + esc(r.notes.join(' ')) + '</p>' : '') +
      (h.length
        ? '<p class="muted">Right-edge clues (not proven causes): ' +
          h.map((x) => '<code>' + esc(x.element) + '</code> ' + x.right + 'px').join(' · ') +
          '</p>'
        : '') +
      (broken.length
        ? '<p class="muted">Unloaded image: ' +
          broken.map((i) => esc(i.element) + ' · ' + i.width + ' × ' + i.height).join(', ') +
          '</p>'
        : '') +
      (local.length
        ? '<p class="muted">Local resources with HTTP errors: ' +
          local.map(([k, v]) => esc(k) + ' ' + v).join(', ') +
          '.</p>'
        : '') +
      (declared.length
        ? '<p class="muted">External declarations in the page: ' +
          declared.map(([k, v]) => esc(k) + ' ' + v).join(', ') +
          '. Presence does not prove that the resource is essential.</p>'
        : '') +
      (resources.length
        ? '<p class="muted">External requests blocked: ' +
          resources.map(([k, v]) => esc(k) + ' ' + v).join(', ') +
          '. No external URL recorded.</p>'
        : '') +
      (r.screenshot
        ? '<a class="screenshot-link" href="' +
          esc(r.screenshot) +
          '">View viewport screenshot →</a>'
        : '') +
      '</div></details>'
    );
  }
  const next =
    '<section class="segment"><h2>Try a real interaction</h2><p>Choose a user action and what should happen. No changes are made to your app.</p><a class="cta" href="workbench.html">Build a functional check →</a></section>';
  const observations =
    '<section class="segment"><h2>Screen observations</h2>' +
    ordered.map((x, i) => row(x, i === 0 && x.status !== 'clear')).join('') +
    '</section>';
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\'; style-src \'unsafe-inline\'; base-uri \'none\'"><title>' +
    esc(title) +
    ' · RealityCheck</title><style>' +
    style +
    '.cta{display:inline-flex;padding:.75em 1em;border-radius:.55em;background:#9ff4d5;color:#10251f;text-decoration:none;font-weight:750;margin:.4rem 0}.case summary{min-height:44px}.shotlink{padding:8px}.counts{font-size:.9em}</style><main><div class="brand"><b aria-hidden="true">R</b><strong>RealityCheck</strong> / ' +
    esc(d.project) +
    '</div><header class="hero ' +
    (n || u ? 'warn' : 'good') +
    '"><div class="eyebrow">OPENING REVIEW</div><h1>' +
    esc(title) +
    '</h1><p>' +
    esc(headline) +
    '</p><p class="counts">' +
    clear +
    ' clear · ' +
    n +
    ' to inspect · ' +
    u +
    ' incomplete</p></header>' +
    changesPanel +
    (n || u ? observations + next : next + observations) +
    '<details class="tools"><summary>Scope &amp; files</summary><div class="tools-body"><p>' +
    esc(d.scope) +
    ' Touch is emulated, not a physical device. Width clues do not diagnose root cause.</p><a href="review.json">Measurement JSON</a><a href="project.json">Project definition</a></div></details><footer>Local Chromium ' +
    esc(d.browser) +
    ' · No external test service.</footer></main></html>'
  );
}
