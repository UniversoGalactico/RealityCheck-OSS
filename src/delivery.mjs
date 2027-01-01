/** Only controlled duplicate/drop/delay of ordinary player inputs on a local fixture.
 * A late step is held before dispatch; it does not emulate all OS/network ordering. */
export function deliveryFor(step, condition) {
  if (step.op !== 'click' && step.op !== 'key') return { copies: 1, delayMs: 0 };
  const rule = condition.inputDelivery?.[String(step.stepId)];
  return { copies: rule?.copies ?? 1, delayMs: rule?.delayMs ?? 0 };
}
export function validateDelivery(rules) {
  if (rules === undefined) return;
  if (!rules || typeof rules !== 'object' || Array.isArray(rules) || Object.keys(rules).length > 40)
    throw Error('Invalid scenario: inputDelivery map');
  for (const [k, v] of Object.entries(rules)) {
    if (
      !/^([1-9]|[1-3][0-9]|40)$/.test(k) ||
      !v ||
      typeof v !== 'object' ||
      Array.isArray(v) ||
      Object.keys(v).some((x) => !['copies', 'delayMs'].includes(x)) ||
      !Number.isInteger(v.copies ?? 1) ||
      (v.copies ?? 1) < 0 ||
      (v.copies ?? 1) > 2 ||
      !Number.isInteger(v.delayMs ?? 0) ||
      (v.delayMs ?? 0) < 0 ||
      (v.delayMs ?? 0) > 1000
    )
      throw Error(
        'Invalid scenario: expected copies=0,1,2 and delayMs=0–1000 on original step 1–40',
      );
  }
}
