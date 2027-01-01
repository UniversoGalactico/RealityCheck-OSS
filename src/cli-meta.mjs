// String helpers shared by documentation and simple CI adapters.
export function matrixSummary(cases) {
  const groups = {};
  for (const c of cases) {
    const failure = c.results.find((r) => r.status === 'fail');
    if (!failure) continue;
    const o = failure.observation;
    const fingerprint = JSON.stringify([
      c.generatedFrom?.walk ?? c.id,
      c.check.kind,
      c.check.left ?? c.check.id ?? '',
      o.description ?? '',
      o.expected ?? null,
      o.actual ?? null,
    ]);
    const entry = (groups[fingerprint] ??= { representative: c.id, count: 0, cases: [] });
    entry.count++;
    entry.cases.push(c.id);
    groups[fingerprint] = entry;
  }
  return Object.values(groups);
}
