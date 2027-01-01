import { inspectTabRoute } from './keyboard-route.mjs';
import { inspectLayout } from './layout.mjs';
import { locate } from './locators.mjs';
export async function readOracle(page, rule, controls = {}, runtime = {}) {
  const target = (id) => locate(page, id, controls),
    flag = (ok, expected, actual) => ({ status: ok ? 'pass' : 'fail', expected, actual });
  const exist = async (id) => {
    if ((await target(id).count()) !== 1) throw Error('Expected one control: ' + id);
    if (!(await target(id).isVisible())) throw Error('Control not visible: ' + id);
    return target(id);
  };
  switch (rule.kind) {
    case 'tabReachable':
      return inspectTabRoute(page, await exist(rule.id), rule);
    case 'receivesPointer':
    case 'textFits':
      return inspectLayout(await exist(rule.id), rule);
    case 'count': {
      const n = await target(rule.id).count();
      return flag(n === rule.value, rule.value, n);
    }
    case 'visible': {
      const el = target(rule.id),
        n = await el.count();
      if (n > 1) throw Error('Ambiguous visible control: ' + rule.id);
      return flag(n === 1 && (await el.isVisible()), true, n === 1 && (await el.isVisible()));
    }
    case 'value': {
      const el = await exist(rule.id);
      const supported = await el.evaluate(
        (e) =>
          !/password|cc-|one-time-code|username/i.test(e.autocomplete ?? '') &&
          (e.localName === 'select' ||
            e.localName === 'textarea' ||
            (e.localName === 'input' && ['text', 'search', 'number'].includes(e.type))),
      );
      if (!supported) throw Error('Value assertions only support non-sensitive ordinary fields');
      const actual = await el.inputValue();
      return flag(actual === rule.value, rule.value, actual);
    }
    case 'checked': {
      const el = await exist(rule.id);
      const v = await el.isChecked();
      return flag(v === rule.value, rule.value, v);
    }
    case 'pageFits': {
      const r = await page.evaluate(() => ({
        documentWidth: Math.max(
          document.documentElement.scrollWidth,
          document.body?.scrollWidth ?? 0,
        ),
        viewport: document.documentElement.clientWidth,
      }));
      return flag(r.documentWidth <= r.viewport + 1, 'Document fits horizontally', r);
    }
    case 'noPageErrors': {
      const errs = runtime.pageErrors ?? [];
      return flag(errs.length === 0, 'No uncaught page exceptions', errs.slice(0, 6));
    }
    case 'sameText': {
      const a = (await (await exist(rule.left)).innerText()).trim(),
        b = (await (await exist(rule.right)).innerText()).trim();
      if (!a && !b)
        return { status: 'inconclusive', reason: 'Both reference and observed labels were empty' };
      return flag(a === b, a, b);
    }
    case 'text': {
      const actual = (await (await exist(rule.id)).innerText()).trim();
      return flag(actual === rule.value, rule.value, actual);
    }
    case 'attribute': {
      const el = await exist(rule.id);
      if (!(await el.isVisible()))
        return {
          status: 'blocked',
          reason: 'Expected control not visible when checking ' + rule.id,
        };
      const val = await el.getAttribute(rule.name);
      return flag(val === rule.value, rule.value, val);
    }
    case 'focused': {
      const el = await exist(rule.id);
      const yes = await el.evaluate((e) => e === document.activeElement);
      const actual = yes
        ? rule.id
        : await page.evaluate(
            () =>
              document.activeElement?.getAttribute('data-testid') ??
              document.activeElement?.tagName ??
              null,
          );
      return flag(yes, rule.id, actual);
    }
    case 'insideViewportX': {
      const el = await exist(rule.id),
        box = await el.boundingBox(),
        viewport = page.viewportSize();
      if (!box) return { status: 'blocked', reason: 'No visible bounding box' };
      return flag(
        box.x >= -0.5 && box.x + box.width <= viewport.width + 0.5,
        'Entire control inside horizontal viewport',
        {
          left: Math.round(box.x),
          right: Math.round(box.x + box.width),
          viewportWidth: viewport.width,
        },
      );
    }
    default:
      throw Error('Unexpected rule: ' + rule.kind);
  }
}
