/** Purely observational, explicitly scoped layout checks. No click/scroll/focus is dispatched. */
export async function inspectLayout(el, rule) {
  const evidence = await el.evaluate((node, r) => {
    if (r.kind === 'receivesPointer') {
      const b = node.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) return { unusable: 'Target has no measurable box' };
      if (node.matches(':disabled,[aria-disabled="true"]') || node.closest('[inert]'))
        return {
          unusable:
            'Target is explicitly disabled or inert; declare a different active-state invariant',
        };
      const sample = [
        [0.5, 0.5],
        [0.25, 0.5],
        [0.75, 0.5],
        [0.5, 0.25],
        [0.5, 0.75],
      ].map(([fx, fy]) => {
        const x = b.left + b.width * fx,
          y = b.top + b.height * fy,
          inside =
            x >= 0 &&
            y >= 0 &&
            x < document.documentElement.clientWidth &&
            y < document.documentElement.clientHeight;
        let top = inside ? document.elementFromPoint(x, y) : null;
        // Drill through open shadow roots for ordinary custom elements; closed trees are not observable.
        for (let i = 0; i < 5 && top?.shadowRoot; i++) {
          const nested = top.shadowRoot.elementFromPoint?.(x, y);
          if (!nested || nested === top) break;
          top = nested;
        }
        let t = top,
          hit = false;
        while (t) {
          if (t === node) {
            hit = true;
            break;
          }
          t = t.parentElement ?? t.getRootNode?.()?.host ?? null;
        }
        return {
          x: Math.round(x),
          y: Math.round(y),
          hit,
          top: inside ? (top?.localName ?? 'none') : 'outside viewport',
        };
      });
      return {
        kind: 'pointer sample',
        sample,
        hits: sample.filter((p) => p.hit).length,
        minimum: r.minHits ?? 3,
      };
    }
    const style = getComputedStyle(node);
    if (!node.getClientRects().length || node.clientWidth <= 0)
      return { unusable: 'No measurable text box; use a visible fixed-size label' };
    if (!node.textContent?.trim()) return { unusable: 'The watched box has no text' };
    const horizontal = node.scrollWidth - node.clientWidth,
      vertical = node.scrollHeight - node.clientHeight;
    return {
      kind: 'text box',
      x: Math.max(0, horizontal),
      y: Math.max(0, vertical),
      client: [node.clientWidth, node.clientHeight],
      scroll: [node.scrollWidth, node.scrollHeight],
      policy: [style.overflowX, style.overflowY],
      axes: r.axes ?? 'x',
      tolerance: r.tolerancePx ?? 1,
    };
  }, rule);
  if (evidence.unusable) return { status: 'inconclusive', reason: evidence.unusable };
  if (rule.kind === 'receivesPointer')
    return {
      status: evidence.hits >= evidence.minimum ? 'pass' : 'fail',
      expected: 'At least ' + evidence.minimum + ' of 5 hit points reach the approved control',
      actual: evidence.hits,
      layout: evidence,
    };
  const ok =
    (evidence.axes === 'y' || evidence.x <= evidence.tolerance) &&
    (evidence.axes === 'x' || evidence.y <= evidence.tolerance);
  return {
    status: ok ? 'pass' : 'fail',
    expected:
      'Text extent fits the approved ' +
      evidence.axes +
      ' axis/axes within ' +
      evidence.tolerance +
      ' CSS px',
    actual: {
      ...(evidence.axes !== 'y' ? { x: evidence.x } : {}),
      ...(evidence.axes !== 'x' ? { y: evidence.y } : {}),
    },
    layout: evidence,
  };
}
