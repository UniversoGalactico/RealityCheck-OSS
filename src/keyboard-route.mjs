/** An opt-in check of the observed Tab route, not a whole-app accessibility claim.
 * No input text, visible labels or key events other than unmodified Tab are recorded. */
export async function inspectTabRoute(page, target, rule) {
  const max = rule.maxTabs ?? 48;
  const probe = await target.evaluateHandle((node) => {
    const seen = new WeakMap();
    let next = 0;
    const unsupported = Boolean(
      node.closest('[inert],[aria-disabled="true"]') || node.matches(':disabled'),
    );
    return {
      read() {
        let active = document.activeElement;
        for (let i = 0; i < 8 && active?.shadowRoot?.activeElement; i++)
          active = active.shadowRoot.activeElement;
        if (!active)
          return { key: 'outside', tag: 'outside', hit: false, complex: false, unsupported };
        if (!seen.has(active)) seen.set(active, ++next);
        const top = active === document.body || active === document.documentElement;
        const ad = active.getAttribute('aria-activedescendant');
        const hit =
          active === node || Boolean(ad && active.ownerDocument.getElementById(ad) === node);
        return {
          key: top ? 'outside' : seen.get(active),
          tag: top ? 'browser/body' : active.localName,
          hit,
          complex:
            active.localName === 'iframe' ||
            Boolean(ad) ||
            Boolean(
              active.closest(
                '[role="grid"],[role="listbox"],[role="tree"],[role="toolbar"],[role="tablist"]',
              ),
            ),
          unsupported: unsupported || !node.isConnected,
        };
      },
    };
  });
  const seen = [],
    route = [];
  let complex = false;
  try {
    let s = await probe.evaluate((x) => x.read());
    for (let n = 0; n <= max; n++) {
      if (s.unsupported)
        return {
          status: 'inconclusive',
          description:
            'The target is disabled, inert, or no longer present; select an active state.',
        };
      if (n > 0 && s.hit)
        return {
          status: 'pass',
          description:
            'The keyboard route reached the control or its active descendant after ' +
            n +
            ' Tab press' +
            (n === 1 ? '' : 'es') +
            '.',
          tabCount: n,
          route,
        };
      if (n > 0) {
        seen.push(s.key);
        route.push(s.tag);
        complex ||= s.complex;
        // Do not call a missing control a failure just because a time/keypress budget expired.
        if (!complex && seen.length >= 4)
          for (let length = 1; length <= Math.floor(seen.length / 2); length++) {
            const a = seen.slice(-length),
              b = seen.slice(-2 * length, -length);
            if (
              new Set(a).size > 1 &&
              a.some((x) => x !== 'outside') &&
              a.every((x, i) => x === b[i])
            ) {
              return {
                status: 'fail',
                description:
                  'Two matching Tab cycles skipped the selected control. Other shortcuts or meanings are not tested.',
                tabCount: n,
                cycleLength: length,
                route,
              };
            }
          }
      }
      if (n === max) break;
      await page.keyboard.press('Tab');
      await page.waitForTimeout(12);
      s = await probe.evaluate((x) => x.read());
    }
    return {
      status: 'inconclusive',
      description: complex
        ? 'A composite widget or frame needs an explicit keyboard journey.'
        : 'The Tab budget ended without reaching the target or establishing a repeated focus cycle.',
      tabCount: max,
      route,
    };
  } finally {
    await probe.dispose();
  }
}
