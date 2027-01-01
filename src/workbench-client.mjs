/** Source embedded in the local offline editor; fixture strings enter textContent only. */
export function start(decodeVisualRule) {
  const $ = (id) => document.getElementById(id),
    state = JSON.parse($('payload').textContent),
    m = state.manifest,
    inv = state.inventory,
    steps = [],
    choices = Object.keys(m.controls);
  const make = (tag, txt) => {
    const el = document.createElement(tag);
    el.textContent = txt;
    return el;
  };
  const options = (sel, list) => {
    sel.replaceChildren();
    for (const [v, t] of list) {
      const o = make('option', t);
      o.value = v;
      sel.append(o);
    }
  };
  $('project').textContent = m.name;
  $('count').textContent =
    choices.length +
    ' selectors, observed in ' +
    Object.keys(inv.editions).length +
    ' local edition(s).';
  const groups = {};
  for (const [edition, item] of Object.entries(inv.editions)) {
    for (const el of item.items) {
      (groups[el.alias] ??= {
        label: el.name,
        role: el.role,
        interactive: el.interactive === true,
        editions: [],
      }).editions.push(edition);
    }
    const d = document.createElement('details'),
      s = make('summary', 'Opening screen · ' + edition),
      im = document.createElement('img');
    im.alt = 'Static first screenshot of ' + edition;
    im.src = state.embeddedScreenshots?.[edition] ?? encodeURIComponent(edition) + '.png';
    d.append(s, im);
    $('shots').append(d);
  }
  function list() {
    const q = $('filter').value.toLowerCase(),
      c = $('catalog');
    c.replaceChildren();
    for (const k of choices) {
      const item = groups[k];
      if (![k, item.label, item.role].join(' ').toLowerCase().includes(q)) continue;
      const li = make('li', k + ' · ' + item.label);
      li.append(make('small', item.role + ' / ' + item.editions.join(' + ')));
      c.append(li);
    }
  }
  list();
  $('filter').oninput = list;
  const sorted = [...choices].sort(
    (a, b) => Number(groups[b].interactive) - Number(groups[a].interactive),
  );
  const labels = sorted.map((k) => groups[k].label || k);
  const controlChoices = sorted.map((k, i) => [
    k,
    labels[i] + (labels.indexOf(labels[i]) !== labels.lastIndexOf(labels[i]) ? ' · ' + k : ''),
  ]);
  options($('control'), controlChoices);
  const observed = choices.find((k) => ['status', 'alert', 'output'].includes(groups[k].role));
  options($('watch'), [
    ...(!observed && choices.length ? [['', 'Choose the result to observe…']] : []),
    ...controlChoices,
  ]);
  if (observed) $('watch').value = observed;
  options(
    $('profile'),
    state.profiles.map((x) => [x, x]),
  );
  options(
    $('condition'),
    Object.keys(m.conditions).map((x) => [x, x]),
  );
  const editions = Object.keys(m.variants);
  options($('goodEdition'), [
    ...(editions.length > 1 ? [['', 'Choose a known-good edition…']] : []),
    ...editions.map((x) => [x, x]),
  ]);
  const occupied = new Set([...m.journeys, ...(m.walks ?? [])].map((x) => x.id));
  const keys = 'Escape Tab Shift+Tab Enter ArrowRight ArrowLeft ArrowUp ArrowDown Home End Space'
    .split(' ')
    .concat([...'abcdefghijklmnopqrstuvwxyz0123456789']);
  options(
    $('key'),
    keys.map((x) => [x, x]),
  );
  let visualRule = null,
    visualLoad = 0;
  function sync() {
    const op = $('op').value,
      kind = $('check').value;
    $('pickcontrol').hidden = !['click', 'focus', 'navigate', 'fill', 'select'].includes(op);
    $('typevalue').hidden = !['fill', 'select'].includes(op);
    $('pickkey').hidden = op !== 'key';
    $('pausevalue').hidden = op !== 'wait';
    $('pickwatch').hidden = ['noPageErrors', 'pageFits', 'noBlankPulse', 'visual-lab'].includes(
      kind,
    );
    $('visualUpload').hidden = kind !== 'visual-lab';
    $('wanted').hidden = !['text', 'value', 'checked', 'count'].includes(kind);
    $('wantedLabel').textContent =
      kind === 'checked'
        ? 'Expected state: true or false'
        : kind === 'count'
          ? 'Expected count'
          : kind === 'text'
            ? 'Expected text'
            : 'Expected public value';
    $('setupSummary').textContent = [$('profile').value, $('condition').value].join(' · ');
  }
  $('op').onchange = sync;
  $('check').onchange = sync;
  $('profile').onchange = sync;
  $('condition').onchange = sync;
  if (!sorted.some((k) => groups[k].interactive)) $('op').value = 'key';
  if (!choices.length) $('check').value = 'pageFits';
  sync();
  const status = (x) => ($('msg').textContent = x);
  function show() {
    $('steps').replaceChildren();
    $('emptySteps').hidden = steps.length > 0;
    steps.forEach((s, i) => {
      const li = make(
        'li',
        [s.op, s.id ?? s.key ?? s.ms, s.value].filter((v) => v !== undefined).join(' · '),
      );
      const b = make('button', 'Remove');
      b.type = 'button';
      b.setAttribute('aria-label', 'Remove step ' + (i + 1));
      b.onclick = () => {
        steps.splice(i, 1);
        show();
        const remaining = $('steps').querySelectorAll('button');
        (remaining[Math.min(i, remaining.length - 1)] ?? $('add')).focus();
        status('Removed step ' + (i + 1) + '.');
      };
      li.append(' ', b);
      $('steps').append(li);
    });
  }
  $('add').onclick = () => {
    try {
      if (steps.length >= 40) throw Error('Maximum 40 actions.');
      const op = $('op').value,
        s = { op };
      if (['click', 'focus', 'navigate', 'fill', 'select'].includes(op)) {
        if (!$('control').value) throw Error('No unique control found.');
        s.id = $('control').value;
      }
      if (op === 'key') s.key = $('key').value;
      if (['fill', 'select'].includes(op)) {
        s.value = $('literal').value;
        if (s.value.length > 180) throw Error('Synthetic value too long.');
      }
      if (op === 'wait') {
        s.ms = Number($('millis').value);
        if (!Number.isInteger(s.ms) || s.ms < 0 || s.ms > 1200)
          throw Error('Pause must be 0–1200 ms.');
      }
      steps.push(s);
      show();
      status('Added step ' + steps.length + '.');
    } catch (e) {
      status(e.message);
    }
  };
  function recipe(capture = false) {
    const kind = $('check').value,
      target = $('watch').value;
    const label = (id) => groups[id]?.label || id || 'app';
    const clause =
      {
        text: 'shows the expected text',
        value: 'has the expected value',
        visible: 'is visible',
        count: 'has the expected count',
        checked: 'has the expected state',
        focused: 'has focus',
        tabReachable: 'receives focus with Tab',
        receivesPointer: 'accepts a pointer',
        textFits: 'fits its container',
        pageFits: 'Page fits the viewport',
        noPageErrors: 'No page exceptions',
        noBlankPulse: 'No unexpected white pulse',
        'visual-lab': 'Visual rule remains satisfied',
      }[kind] || 'check';
    const prefix = steps.length
      ? (steps.at(-1).id ? label(steps.at(-1).id) : steps.at(-1).key || steps.at(-1).op) + ' → '
      : '';
    const title = (
      $('title').value.trim() ||
      prefix +
        (['pageFits', 'noPageErrors', 'noBlankPulse', 'visual-lab'].includes(kind)
          ? clause
          : label(target) + ' ' + clause)
    ).slice(0, 150);
    const slug =
      title
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'app-check';
    let auto = slug,
      n = 2;
    while (occupied.has(auto)) auto = slug + '-' + n++;
    const id = $('jid').value.trim() || auto;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) || occupied.has(id))
      throw Error('Enter a new simple journey ID.');
    if (!title || title.length > 150) throw Error('Enter a short title.');
    if (kind === 'visual-lab' && !visualRule)
      throw Error('Choose a valid check.json exported by the visual rule lab.');
    const check = kind === 'visual-lab' ? visualRule : { kind };
    if (!['noPageErrors', 'pageFits', 'noBlankPulse', 'visual-lab'].includes(kind)) {
      if (!$('watch').value) throw Error('Select an observable control.');
      check.id = $('watch').value;
    }
    if (!capture && ['text', 'value'].includes(kind)) {
      check.value = $('expected').value;
      if (kind === 'text' && !check.value) throw Error('Enter the expected text.');
    }
    if (!capture && kind === 'count') {
      const raw = $('expected').value.trim();
      const n = Number(raw);
      if (!/^\d{1,5}$/.test(raw) || !Number.isInteger(n) || n < 0 || n > 10000)
        throw Error('Use a whole count from 0–10000.');
      check.value = n;
    }
    if (!capture && kind === 'checked') {
      if (!['true', 'false'].includes($('expected').value))
        throw Error('Use true or false for the expected state.');
      check.value = $('expected').value === 'true';
    }
    if (kind === 'noBlankPulse') {
      check.minBrightFraction = 0.85;
      check.maxDurationMs = 220;
    }
    const ids = [...new Set([...steps.map((s) => s.id), check.id].filter(Boolean))];
    if (capture && !['text', 'value', 'checked', 'count'].includes(kind))
      throw Error('Known-good capture supports text, value, count and checkbox observations.');
    return {
      schema: 1,
      type: capture ? 'realitycheck-observation' : 'realitycheck-journey',
      id,
      title,
      profile: $('profile').value,
      condition: $('condition').value,
      steps: steps.map((x) => ({ ...x })),
      ...(capture ? { observe: { kind, id: check.id } } : { check }),
      bindings: Object.fromEntries(ids.map((k) => [k, m.controls[k]])),
    };
  }
  $('visualFile').onchange = async () => {
    const file = $('visualFile').files[0],
      token = ++visualLoad;
    visualRule = null;
    if (!file) return;
    try {
      if (file.size > 4096) throw Error('Visual rule files must be under 4 KB.');
      const parsed = decodeVisualRule(JSON.parse(await file.text()));
      if (token !== visualLoad) return;
      visualRule = parsed;
      status(
        'Visual rule loaded: ' + parsed.kind + '. Inspect the complete recipe before running it.',
      );
    } catch (e) {
      if (token === visualLoad) status(e.message);
    }
  };
  $('generate').onclick = () => {
    try {
      const r = recipe(),
        txt = JSON.stringify(r, null, 2) + '\n',
        name = r.id + '.recipe.json';
      $('json').textContent = txt;
      const blob = URL.createObjectURL(new Blob([txt], { type: 'application/json' })),
        a = document.createElement('a');
      a.href = blob;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(blob), 3000);
      $('command').textContent = 'node run.mjs add ./project.json ./' + name + ' --run';
      $('next').hidden = false;
      status('Saved ' + name + '.');
    } catch (e) {
      status(e.message);
    }
  };
  $('copyCommand').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('command').textContent);
      status('Command copied.');
    } catch {
      const r = document.createRange();
      r.selectNodeContents($('command'));
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      status('Command selected. Use your system Copy action.');
    }
  };
  $('baseline').onclick = () => {
    try {
      const good = $('goodEdition').value;
      if (!editions.includes(good)) {
        $('goodEdition').focus();
        throw Error('Choose a known-good edition first. No file was generated.');
      }
      const r = recipe(true),
        txt = JSON.stringify(r, null, 2) + '\n',
        name = r.id + '.observe.json';
      $('json').textContent = txt;
      const u = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      const a = make('a', 'Save observation');
      a.href = u;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 3000);
      $('command').textContent =
        'node run.mjs approve ./project.json ./' +
        name +
        ' --variant ' +
        good +
        ' --out ./baseline-proof';
      $('next').hidden = false;
      status(
        'Observation exported. Choose a trusted good edition; variable results will not produce a recipe.',
      );
    } catch (e) {
      status(e.message);
    }
  };
  $('playbook').onclick = () => {
    try {
      const r = recipe(),
        controls = [...new Set(r.steps.filter((s) => s.op === 'click').map((s) => s.id))];
      if (!$('jid').value.trim() && r.id.length > 38) {
        const base = r.id.slice(0, 32).replace(/-+$/, '');
        let next = base,
          n = 2;
        while (occupied.has(next)) next = base + '-' + n++;
        r.id = next;
      }
      if (
        r.steps.some((s) => s.op !== 'click') ||
        controls.length < 2 ||
        controls.length > 12 ||
        r.id.length > 38
      )
        throw Error(
          'Use only clicks on 2–12 distinct approved controls and an ID under 39 characters.',
        );
      const p = {
        schema: 1,
        type: 'realitycheck-playbook',
        id: r.id,
        title: r.title,
        profile: r.profile,
        condition: r.condition,
        controls,
        turns: [2, 4],
        finish: [],
        check: r.check,
        bindings: r.bindings,
      };
      const name = r.id + '.playbook.json',
        txt = JSON.stringify(p, null, 2);
      $('json').textContent = txt;
      const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
      const a = make('a', 'Save approved playbook');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      $('command').textContent = 'node run.mjs add ./project.json ./' + name + ' --run';
      $('next').hidden = false;
      status(
        'Playbook exported. After import: run cover --project YOUR_PROJECT --walk ' +
          r.id +
          '. Only the selected controls are eligible.',
      );
    } catch (e) {
      status(e.message);
    }
  };
  $('view').onclick = () => {
    try {
      $('json').textContent = JSON.stringify(recipe(), null, 2);
      status('Recipe ready for inspection.');
    } catch (e) {
      status(e.message);
    }
  };
}
