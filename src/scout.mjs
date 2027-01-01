import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLab } from './runner.mjs';
import { createInputRuntime } from './inputs.mjs';
import { locate, ROLES, validDataKey } from './locators.mjs';
import { visualLab } from './visual-lab.mjs';
import { workbench } from './workbench.mjs';
import { loadProject } from './manifest.mjs';
const ordinary = new Set(ROLES);
const actionable = new Set(
  'button link checkbox radio textbox searchbox combobox switch tab option slider spinbutton menuitem menuitemcheckbox menuitemradio'.split(
    ' ',
  ),
);
const clean = (s) => typeof s === 'string' && s.length <= 140 && !/[\x00-\x1f\x7f]/.test(s);
const safeDom = (s) => typeof s === 'string' && /^[A-Za-z_][\w:.@-]{0,95}$/.test(s);
export function aliasFor(value, used) {
  const base =
    String(value ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 53) || 'control';
  let n = 0,
    key = base;
  while (used.has(key) || ['constructor', 'prototype', '__proto__'].includes(key))
    key = base + '-' + ++n;
  used.add(key);
  return key;
}
async function pickBuild(dir, entry) {
  const root = await fs.realpath(path.resolve(dir)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    throw Error(
      'Build directory not found. Build the app first, then pass the local folder containing its HTML entry.',
    );
  });
  if (!(await fs.stat(root)).isDirectory())
    throw Error('Supply a directory containing a built static app, not a URL');
  if (!/^[A-Za-z0-9_/-]+\.html$/.test(entry) || entry.includes('..') || path.isAbsolute(entry))
    throw Error('Entry must be a relative HTML file');
  const file = await fs.realpath(path.join(root, entry)).catch(async (error) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    // Read only conventional output names; never choose a different root or start a server implicitly.
    const candidates = [];
    for (const name of ['dist', 'build', 'out']) {
      const candidate = path.join(root, name, 'index.html');
      try {
        const resolved = await fs.realpath(candidate);
        if (resolved.startsWith(root + path.sep) && (await fs.stat(resolved)).isFile())
          candidates.push(name + '/');
      } catch {
        /* A missing optional directory is normal. */
      }
    }
    const next = candidates.length
      ? ' Found local build candidate(s): ' +
        candidates.join(', ') +
        '. Pass the intended folder explicitly.'
      : ' Build the app first, or use --entry relative/file.html for a different entry.';
    throw Error('No HTML entry "' + entry + '" in the selected folder.' + next);
  });
  if (!file.startsWith(root + path.sep) || !(await fs.stat(file)).isFile())
    throw Error('Entry is outside the static build');
  return { root, entry, query: '' };
}
export async function inspectControls(lab, edition) {
  const ctx = await lab.browser.newContext({
    viewport: { width: 900, height: 650 },
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  const target = lab.targets[edition],
    warnings = [];
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(1200);
    const io = await createInputRuntime(ctx, page, {}, target.origin);
    await page.goto(target.origin + '/' + target.entry + target.query, {
      waitUntil: 'load',
      timeout: 5000,
    });
    try {
      await io.settle();
    } catch {
      warnings.push(
        'The opening page did not become network quiet. The catalog may be incomplete.',
      );
    }
    const cdp = await ctx.newCDPSession(page);
    let omitted = 0;
    try {
      await cdp.send('Accessibility.enable');
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const byDescriptor = new Set(),
        items = [];
      const candidates = nodes.filter(
        (n) => !n.ignored && ordinary.has(n.role?.value) && n.backendDOMNodeId,
      );
      for (const n of candidates.slice(0, 250)) {
        if (items.length >= 100) {
          omitted++;
          continue;
        }
        const role = n.role.value;
        let name = n.name?.value ?? '';
        if (!clean(name)) continue;
        let props, tag;
        try {
          const { node } = await cdp.send('DOM.describeNode', {
            backendNodeId: n.backendDOMNodeId,
            depth: 0,
          });
          tag = node.localName;
          props = Object.fromEntries(
            Array.from({ length: (node.attributes?.length ?? 0) / 2 }, (_, i) =>
              node.attributes.slice(i * 2, i * 2 + 2),
            ),
          );
        } catch {
          continue;
        }
        // Never inventory a password/file/credential/payment field or its value.
        if (
          tag === 'input' &&
          (![
            'text',
            'search',
            'number',
            'checkbox',
            'radio',
            'range',
            'button',
            'submit',
            'reset',
            '',
          ].includes((props.type ?? 'text').toLowerCase()) ||
            /password|cc-|one-time-code|username/i.test(props.autocomplete ?? ''))
        )
          continue;
        const options = [];
        if (props['data-testid'] && clean(props['data-testid']))
          options.push({ testId: props['data-testid'] });
        if (name) options.push({ role, name });
        if (safeDom(props.id)) options.push({ domId: props.id });
        if (validDataKey(props['data-key']) && name === props['data-key'])
          options.push({ dataKey: props['data-key'] });
        if (!options.length) continue;
        let selected;
        for (const d of options) {
          const el = locate(page, 'c', { c: d });
          if ((await el.count()) === 1 && (await el.isVisible())) {
            selected = d;
            break;
          }
        }
        if (!selected) {
          omitted++;
          continue;
        }
        const token = JSON.stringify(selected);
        if (byDescriptor.has(token)) continue;
        byDescriptor.add(token);
        items.push({
          descriptor: selected,
          role,
          name: name || props['data-testid'] || props.id,
          interactive: actionable.has(role),
          disabled:
            n.properties?.some((p) => p.name === 'disabled' && p.value.value === true) ?? false,
          tag,
          preferredAlias: props['data-testid'] || props.id || name || role,
        });
      }
      // Text-only scoreboards and card counters are sometimes absent from the AX tree.
      const anchors = await page.locator('[data-testid], [id], [data-key]').evaluateAll((els) =>
        els.slice(0, 400).map((e) => ({
          tag: e.localName,
          id: e.id,
          tid: e.getAttribute('data-testid'),
          key:
            e.getAttribute('data-key') === e.innerText?.trim() ? e.getAttribute('data-key') : null,
          label: e.getAttribute('aria-label') || '',
          type: e.getAttribute('type') || '',
          auto: e.getAttribute('autocomplete') || '',
          visible:
            e.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false &&
            e.getBoundingClientRect().width > 0 &&
            e.getBoundingClientRect().height > 0,
        })),
      );
      for (const a of anchors) {
        if (items.length >= 100) break;
        if (
          !a.visible ||
          ['html', 'body', 'script', 'style', 'form', 'input', 'textarea', 'select'].includes(a.tag)
        )
          continue;
        const key = validDataKey(a.key) ? a.key : null;
        const prefer = a.tid || a.id || (key ? 'key-' + key : null);
        if (!prefer || items.some((i) => i.preferredAlias === prefer)) continue;
        const d =
          a.tid && clean(a.tid)
            ? { testId: a.tid }
            : safeDom(a.id)
              ? { domId: a.id }
              : key
                ? { dataKey: key }
                : null;
        if (!d) continue;
        const k = JSON.stringify(d),
          l = locate(page, 'c', { c: d });
        if (byDescriptor.has(k) || (await l.count()) !== 1 || !(await l.isVisible())) continue;
        byDescriptor.add(k);
        items.push({
          descriptor: d,
          role: key ? 'keycap' : a.tag,
          name: clean(a.label) && a.label ? a.label : key || prefer,
          interactive: Boolean(key),
          disabled: false,
          tag: a.tag,
          preferredAlias: prefer,
        });
      }
      const plainLinks = await page
        .locator('a:not([href])')
        .evaluateAll((es) =>
          es.slice(0, 30).map((e) => (e.textContent || '').trim().replace(/\s+/g, ' ')),
        );
      for (const name of plainLinks) {
        if (items.length >= 100 || !name || !clean(name) || items.some((i) => i.name === name))
          continue;
        const d = { text: name },
          l = locate(page, 'c', { c: d });
        if ((await l.count()) === 1 && (await l.isVisible()))
          items.push({
            descriptor: d,
            role: 'text action',
            name,
            interactive: true,
            disabled: false,
            tag: 'a',
            preferredAlias: name,
          });
      }
      omitted += Math.max(0, candidates.length - 250);
      if (omitted) warnings.push(omitted + ' ambiguous or over-budget candidate(s) omitted.');
      return {
        items,
        warnings,
        exceptions: io.pageErrors.length,
        title: (await page.title()).slice(0, 120),
        screenshot: await page.screenshot({ timeout: 2500 }),
      };
    } finally {
      await cdp.detach().catch(() => {});
    }
  } finally {
    await ctx.close();
  }
}
export async function scout(
  buildPath,
  { candidate, entry = 'index.html', out },
  log = console.log,
  observeAdditional = null,
) {
  if (!buildPath || !out)
    throw Error(
      'Usage: realitycheck scout BUILT_APP --out NEW_QA_DIR [--candidate OTHER_BUILT_APP]',
    );
  const first = await pickBuild(buildPath, entry),
    second = candidate ? await pickBuild(candidate, entry) : null;
  const dest = path.resolve(out);
  // Resolve the first existing ancestor before creating directories. A mistyped
  // --out ./dist/new/nested/qa must not leave an empty folder in the build.
  const rejectInBuild = (target) => {
    for (const app of [first, second].filter(Boolean))
      if (target === app.root || target.startsWith(app.root + path.sep))
        throw Error(
          'Put the QA output outside the app build; the app directory remains untouched.',
        );
  };
  let parent = path.dirname(dest);
  const missing = [path.basename(dest)];
  while (true) {
    try {
      const real = await fs.realpath(parent);
      rejectInBuild(path.join(real, ...missing));
      break;
    } catch (error) {
      if (error.code !== 'ENOENT' || path.dirname(parent) === parent) throw error;
      missing.unshift(path.basename(parent));
      parent = path.dirname(parent);
    }
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  rejectInBuild(path.join(await fs.realpath(path.dirname(dest)), path.basename(dest)));
  await fs.mkdir(dest, { recursive: false }).catch((e) => {
    if (e.code === 'EEXIST')
      throw Error('Choose a NEW QA directory; no existing folder is overwritten.');
    throw e;
  });
  try {
    const variants = second ? { before: first, after: second } : { current: first };
    const p = { variantConfigs: variants },
      data = {},
      descriptors = new Map(),
      used = new Set();
    const lab = await createLab(p);
    try {
      for (const id of Object.keys(variants)) {
        const r = await inspectControls(lab, id);
        await fs.writeFile(path.join(dest, id + '.png'), r.screenshot);
        const { screenshot, ...meta } = r;
        data[id] = { ...meta, items: [] };
        for (const item of r.items) {
          const k = JSON.stringify(item.descriptor);
          let key = descriptors.get(k);
          if (!key) {
            if (used.size >= 100) {
              data[id].warnings.push('Combined catalog reached 100 public controls.');
              break;
            }
            key = aliasFor(item.preferredAlias, used);
            descriptors.set(k, key);
          }
          data[id].items.push({ ...item, alias: key });
        }
      }
      if (observeAdditional) await observeAdditional(lab, dest);
    } finally {
      await lab.close();
    }
    const rel = (root) => path.relative(dest, root).split(path.sep).join('/') || '.';
    const controls = Object.fromEntries([...descriptors].map(([s, a]) => [a, JSON.parse(s)]));
    const manifest = {
      schema: 1,
      name: data[Object.keys(variants)[0]].title || 'Local playtest',
      root: rel(first.root),
      entry,
      variants: Object.fromEntries(
        Object.entries(variants).map(([k, b]) => [k, { root: rel(b.root) }]),
      ),
      controls,
      conditions: {
        desktop: { viewport: { width: 900, height: 650 } },
        phone: { viewport: { width: 390, height: 780 }, touch: true },
        'slow-phone': {
          viewport: { width: 390, height: 780 },
          touch: true,
          cpuSlowdown: 4,
          latencyMs: 180,
        },
      },
      journeys: [
        {
          id: 'fits-desktop',
          title: 'Entry page fits the desktop viewport',
          profile: 'relaxed',
          condition: 'desktop',
          steps: [],
          check: { kind: 'pageFits' },
        },
        {
          id: 'fits-phone',
          title: 'Entry page fits the phone viewport',
          profile: 'relaxed',
          condition: 'phone',
          steps: [],
          check: { kind: 'pageFits' },
        },
        {
          id: 'entry-exceptions',
          title: 'Opening the app raises no uncaught JavaScript exceptions',
          profile: 'relaxed',
          condition: 'desktop',
          steps: [],
          check: { kind: 'noPageErrors' },
        },
      ],
    };
    const mf = path.join(dest, 'project.json');
    await fs.writeFile(mf, JSON.stringify(manifest, null, 2) + '\n');
    await loadProject(mf);
    const inventory = { schema: 1, project: manifest.name, editions: data };
    await fs.writeFile(
      path.join(dest, 'inventory.json'),
      JSON.stringify(inventory, null, 2) + '\n',
    );
    // A copied command should work with both an extracted source ZIP and a local npm install.
    // Keep the machine-specific path hint separate from shareable evidence.
    await fs.copyFile(
      new URL('./templates/qa-runner.mjs', import.meta.url),
      path.join(dest, 'run.mjs'),
    );
    const installation = fileURLToPath(new URL('../', import.meta.url));
    await fs.writeFile(
      path.join(dest, '.realitycheck-local.json'),
      JSON.stringify({ installation: path.relative(dest, installation) || '.' }) + '\n',
      { mode: 0o600 },
    );
    await fs.writeFile(path.join(dest, '.gitignore'), '.realitycheck-local.json\n');
    await fs.writeFile(path.join(dest, 'workbench.html'), workbench(manifest, inventory));
    log(
      'Found ' +
        used.size +
        ' unique public control(s). No buttons were pressed and no input values were collected.',
    );
    const firstImage = await fs.readFile(path.join(dest, Object.keys(variants)[0] + '.png'));
    await fs.writeFile(path.join(dest, 'visual-lab.html'), visualLab(firstImage));
    log('Visual rule lab: ' + path.join(dest, 'visual-lab.html'));
    log('Workbench: ' + path.join(dest, 'workbench.html'));
    log('Manifest: ' + mf);
    log(
      'Run the ' +
        (second ? 'comparison: realitycheck compare' : 'checks: realitycheck run') +
        ' --project ' +
        JSON.stringify(mf),
    );
    return { manifest, inventory };
  } catch (error) {
    /* Only remove the directory that we created if empty. Never delete concurrent user files. */ await fs
      .rmdir(dest)
      .catch(() => {});
    throw error;
  }
}
