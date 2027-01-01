/** A semantic dashboard summary. No numerical quality score; incomplete checks remain visible. */
const bad = new Set(['finding', 'regression', 'still failing']),
  okay = new Set(['clean', 'unchanged pass']);
export function groupCases(cases) {
  const groups = { attention: [], unknown: [], fixed: [], clean: [] };
  for (const c of cases) {
    groups[
      bad.has(c.classification)
        ? 'attention'
        : c.classification === 'fixed'
          ? 'fixed'
          : okay.has(c.classification)
            ? 'clean'
            : 'unknown'
    ].push(c);
  }
  return groups;
}
export function verdict(g) {
  const b = g.attention.length,
    u = g.unknown.length,
    f = g.fixed.length,
    c = g.clean.length,
    t = b + u + f + c;
  if (!t)
    return {
      tone: 'unknown',
      title: 'No checks ran',
      line: 'This run does not establish anything about the app.',
    };
  if (b)
    return {
      tone: 'bad',
      title: b === 1 ? '1 failing check' : b + ' failing checks',
      line: u
        ? 'Start with the failing behavior. ' +
          u +
          ' other check' +
          (u === 1 ? ' was' : 's were') +
          ' not verified.'
        : 'Start with the failed expectation. Expand a row to compare evidence and replay it.',
    };
  if (u)
    return {
      tone: 'unknown',
      title: u === 1 ? '1 check not verified' : u + ' checks not verified',
      line: 'No confirmed failure in this run. An incomplete or inconsistent observation is not a pass.',
    };
  if (f) {
    const repeated = g.fixed.every((x) => x.reduction?.verified || x.confirmation?.stable);
    return {
      tone: 'good',
      title: f + (f === 1 ? ' fix ' : ' fixes ') + (repeated ? 'verified' : 'observed'),
      line:
        (f === 1
          ? 'The check failed on the earlier edition and passed on the candidate.'
          : 'These checks failed on the earlier edition and passed on the candidate.') +
        ' No new failure was observed in the tested journeys.',
    };
  }
  return {
    tone: 'good',
    title: t === 1 ? '1 check passed' : t + ' checks passed',
    line: 'The tested expectations held here. Untested screens, inputs and devices are not covered.',
  };
}
