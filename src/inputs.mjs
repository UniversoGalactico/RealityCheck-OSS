import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { locate } from './locators.mjs';
import { deliveryFor } from './delivery.mjs';
/** The same normal input program is used by the CLI and exported standalone specs. */
export async function createInputRuntime(context, page, config, origin, controls = {}) {
  if ((config.cpuSlowdown ?? 1) > 1) {
    const emulation = await context.newCDPSession(page);
    await emulation.send('Emulation.setCPUThrottlingRate', { rate: config.cpuSlowdown });
  }
  const delays = config.delays ?? {},
    live = new Set(),
    network = [],
    log = [],
    pageErrors = [],
    blockedTypes = Object.create(null),
    failedLocalTypes = Object.create(null),
    policySeen = new Set();
  // Chromium may enforce its policy before a network route exists. Diagnostics only:
  // never loosen the policy; do not store blocked URLs, code snippets or console values.
  try {
    const audit = await context.newCDPSession(page);
    audit.on('Audits.issueAdded', ({ issue }) => {
      const d = issue?.details?.contentSecurityPolicyIssueDetails;
      if (!d || d.isReportOnly) return;
      if (/evalviolation/i.test(d.contentSecurityPolicyViolationType ?? ''))
        policySeen.add('script-evaluation');
      if (!d.blockedURL) return;
      try {
        const url = new URL(d.blockedURL);
        if (url.origin === origin || !['http:', 'https:'].includes(url.protocol)) return;
        const directive = (d.violatedDirective ?? '').split(' ')[0].split('-')[0];
        const type = {
          script: 'script',
          style: 'stylesheet',
          connect: 'fetch',
          img: 'image',
          font: 'font',
          frame: 'document',
          media: 'media',
        }[directive];
        if (type) blockedTypes[type] = Math.min(10000, (blockedTypes[type] ?? 0) + 1);
      } catch {
        /* non-URL diagnostic */
      }
    });
    await audit.send('Audits.enable');
  } catch {
    /* The pageerror fallback still catches uncaught blocked evaluations. */
  }
  let last = performance.now(),
    offline = false;
  const keep = (list, item) => {
    if (list.length < 200) list.push(item);
  };
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) {
      const type = req.resourceType();
      blockedTypes[type] = Math.min(10000, (blockedTypes[type] ?? 0) + 1);
      return route.abort('blockedbyclient').catch(() => {});
    }
    if (req.resourceType() === 'xhr' || req.resourceType() === 'fetch') {
      const delay = delays[url.pathname] ?? config.latencyMs ?? 0;
      keep(network, { path: url.pathname, delayMs: delay, offline });
      if (offline) return route.abort('internetdisconnected').catch(() => {});
      if (delay) await pause(delay);
    }
    return route.continue().catch(() => {});
  });
  await context.routeWebSocket('**/*', (s) => s.close());
  const assetMap = Object.create(null),
    mutated = new Set();
  let overflow = false;
  page.on('response', (response) => {
    const u = new URL(response.url());
    if (u.origin === origin && response.status() >= 400) {
      const key = response.request().resourceType();
      failedLocalTypes[key] = Math.min(10000, (failedLocalTypes[key] ?? 0) + 1);
    }
    if (u.origin !== origin || response.status() !== 200) return;
    const digest = response.headers()['x-realitycheck-content'];
    if (!/^[a-f0-9]{64}$/.test(digest ?? '')) return;
    if (Object.hasOwn(assetMap, u.pathname)) {
      if (assetMap[u.pathname] !== digest) mutated.add(u.pathname);
      return;
    }
    if (Object.keys(assetMap).length >= 96 || u.pathname.length > 250) {
      overflow = true;
      return;
    }
    assetMap[u.pathname] = digest;
  });
  const provenance = () => ({
    algorithm: 'SHA-256',
    scope: 'local static responses actually observed; query strings omitted',
    paths: Object.fromEntries(
      Object.entries(assetMap).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
    mutated: [...mutated].sort(),
    overflow,
  });
  page.on('request', (r) => {
    live.add(r);
    last = performance.now();
  });
  for (const event of ['requestfailed', 'requestfinished'])
    page.on(event, (r) => {
      live.delete(r);
      last = performance.now();
    });
  page.on('pageerror', (e) => {
    const msg = String(e.message);
    if (
      (e.name === 'EvalError' || /evaluat(e|ing).*(?:string|javascript)/i.test(msg)) &&
      /content security policy|unsafe-eval/i.test(msg)
    )
      policySeen.add('script-evaluation');
    keep(pageErrors, msg.slice(0, 320));
  });
  async function settle() {
    const deadline = performance.now() + 2500;
    while (performance.now() < deadline) {
      if (!live.size && performance.now() - last > 50) return;
      await pause(15);
    }
    throw Error('App did not reach network quiet within 2.5 seconds');
  }
  async function focusControl(loc, id) {
    if ((await loc.count()) !== 1 || !(await loc.isVisible()) || !(await loc.isEnabled()))
      throw Error('Control not focusable: ' + id);
    await loc.focus();
    if (
      !(await loc.evaluate(
        (el) => el === document.activeElement || el.contains(document.activeElement),
      ))
    )
      throw Error('Focus was not received by ' + id);
  }
  async function play(steps, start) {
    for (const s of steps) {
      if (s.paceMs) await pause(s.paceMs);
      const policy = deliveryFor(s, config),
        e = {
          op: s.op,
          id: s.id ?? s.key ?? null,
          stepId: s.stepId,
          atMs: Math.round(performance.now() - start),
          status: 'started',
          delivery: policy,
        };
      log.push(e);
      if (policy.delayMs) await pause(policy.delayMs);
      for (let n = 0; n < policy.copies; n++)
        switch (s.op) {
          case 'navigate':
          case 'click': {
            const loc = locate(page, s.id, controls);
            const matches = await loc.count();
            if (matches > 1)
              throw Error(
                'Ambiguous control ' +
                  s.id +
                  ': ' +
                  matches +
                  ' matches. Use a unique visible role, ID, test ID, or keypad data-key.',
              );
            if (matches !== 1 || !(await loc.isVisible()))
              throw Error('Control unavailable: ' + s.id);
            const activate = async () => {
              if (s.modality === 'keyboard') {
                await focusControl(loc, s.id);
                const key = await loc.evaluate((el) =>
                  el.matches(
                    'input[type=checkbox], input[type=radio], [role=checkbox], [role=radio], [role=switch]',
                  )
                    ? 'Space'
                    : 'Enter',
                );
                e.activationKey = key;
                await page.keyboard.press(key);
              } else if (config.touch) await loc.tap();
              else {
                if (s.modality === 'inspect-pointer') await loc.hover();
                await loc.click();
              }
            };
            if (s.op === 'navigate') {
              await Promise.all([
                page.waitForEvent('framenavigated', {
                  predicate: (f) => f === page.mainFrame(),
                  timeout: 2500,
                }),
                activate(),
              ]);
              await page.waitForLoadState('domcontentloaded', { timeout: 2500 });
            } else await activate();
            break;
          }
          case 'fill':
          case 'select': {
            const el = locate(page, s.id, controls);
            if ((await el.count()) !== 1 || !(await el.isVisible()) || !(await el.isEnabled()))
              throw Error('Form control unavailable: ' + s.id);
            const allowed = await el.evaluate((e) => {
              const tag = e.localName,
                type = (e.type || '').toLowerCase();
              if (/password|cc-|one-time-code|username/i.test(e.autocomplete ?? '')) return null;
              return tag === 'select'
                ? 'select'
                : tag === 'textarea' ||
                    (tag === 'input' && ['text', 'search', 'number'].includes(type))
                  ? 'fill'
                  : null;
            });
            if (allowed !== s.op)
              throw Error(
                'Only ordinary text/search/number fields, textareas and select controls are supported; sensitive fields are not recorded',
              );
            if (s.op === 'select') {
              const found = await el.selectOption(s.value);
              if (found.length !== 1) throw Error('Option not found: ' + s.id);
            } else await el.fill(s.value);
            break;
          }
          case 'focus':
            await focusControl(locate(page, s.id, controls), s.id);
            break;
          case 'key':
            await page.keyboard.press(s.key);
            break;
          case 'wait':
            await pause(s.ms);
            break;
          case 'offline':
            offline = s.value;
            await context.setOffline(offline);
            break;
          case 'settle':
            await settle();
            break;
          case 'viewport':
            if (s.width * s.height * (config.deviceScaleFactor ?? 1) ** 2 > 4000000)
              throw Error('Configured resize exceeds physical pixel budget');
            await page.setViewportSize({ width: s.width, height: s.height });
            break;
          default:
            throw Error('Unsupported input ' + s.op);
        }
      e.status = policy.copies ? 'dispatched' : 'dropped by fixture policy';
    }
  }
  return {
    settle,
    play,
    log,
    network,
    pageErrors,
    provenance,
    blockedTypes,
    failedLocalTypes,
    policyObservations: () => [...policySeen],
  };
}
