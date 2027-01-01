/** Author-approved, stable aliases. No arbitrary selectors or evaluated commands. */
export const ROLES = Object.freeze(
  'button link checkbox radio textbox searchbox combobox switch tab option slider spinbutton heading status alert group region gridcell menuitem menuitemcheckbox menuitemradio img listbox progressbar application dialog main navigation table'.split(
    ' ',
  ),
);
// Some public games use a visible keycap rendered as a span. Match the stable key,
// not every copy of its text (the scoreboard can repeat the same digit).
export const validDataKey = (s) =>
  typeof s === 'string' &&
  /^(?:[A-Za-z0-9+*/%=.,×÷-]|Enter|Space|Delete|Backspace|Escape|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(
    s,
  );
export function validateControls(map) {
  if (map === undefined) return;
  if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 120)
    throw Error('Invalid scenario: controls must contain up to 120 aliases');
  for (const [id, c] of Object.entries(map)) {
    const keys =
      c && typeof c === 'object' && !Array.isArray(c) ? Object.keys(c).sort().join(',') : '';
    if (
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ||
      ['constructor', 'prototype', '__proto__'].includes(id)
    )
      throw Error('Invalid control alias: ' + id);
    if (
      keys === 'name,role' &&
      ROLES.includes(c.role) &&
      typeof c.name === 'string' &&
      c.name.length <= 140
    )
      continue;
    if (keys === 'dataKey' && validDataKey(c.dataKey)) continue;
    if (keys === 'text' && typeof c.text === 'string' && c.text.trim() && c.text.length <= 140)
      continue;
    if (
      keys === 'className' &&
      typeof c.className === 'string' &&
      /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(c.className)
    )
      continue;
    if (
      keys === 'testId' &&
      typeof c.testId === 'string' &&
      c.testId.length > 0 &&
      c.testId.length <= 140
    )
      continue;
    if (
      keys === 'domId' &&
      typeof c.domId === 'string' &&
      /^[A-Za-z_][\w:.@-]{0,95}$/.test(c.domId)
    )
      continue;
    throw Error(
      'Invalid control descriptor for ' +
        id +
        '; use an exact public role/name, DOM ID, test ID, known text, a visible keypad key, or a single class name',
    );
  }
}
export function locate(page, id, controls = {}) {
  const c = Object.hasOwn(controls, id) ? controls[id] : null;
  if (!c) return page.getByTestId(id);
  if (Object.hasOwn(c, 'role')) return page.getByRole(c.role, { name: c.name, exact: true });
  if (Object.hasOwn(c, 'text')) return page.getByText(c.text, { exact: true });
  if (Object.hasOwn(c, 'dataKey'))
    return page.locator('[data-key=' + JSON.stringify(c.dataKey) + ']');
  if (Object.hasOwn(c, 'className')) return page.locator('.' + c.className);
  if (Object.hasOwn(c, 'domId')) return page.locator('[id=' + JSON.stringify(c.domId) + ']');
  return page.getByTestId(c.testId);
}
export function selectedBindings(map = {}, steps = [], rule = {}) {
  const out = {};
  for (const id of [...steps.map((s) => s.id), rule.id, rule.left, rule.right]) {
    if (id && Object.hasOwn(map, id)) out[id] = map[id];
  }
  return out;
}
