/** Compare only bytes served at common public paths. Not a signature or full dependency tree. */
export function compareAssets(previous, current) {
  const a = previous?.paths ?? {},
    b = current?.paths ?? {},
    both = Object.keys(a)
      .filter((p) => Object.hasOwn(b, p))
      .sort(),
    changed = both.filter((p) => a[p] !== b[p]);
  const missing = Object.keys(a)
      .filter((p) => !Object.hasOwn(b, p))
      .sort(),
    additional = Object.keys(b)
      .filter((p) => !Object.hasOwn(a, p))
      .sort();
  const unstable = [...new Set([...(previous?.mutated ?? []), ...(current?.mutated ?? [])])].sort();
  const status =
    changed.length || unstable.length
      ? 'changed'
      : !both.length
        ? 'unavailable'
        : previous?.overflow || current?.overflow
          ? 'partial'
          : 'matching observed paths';
  return {
    status,
    compared: both.length,
    changed,
    changedDuringRun: unstable,
    notRequestedThisTime: missing,
    notInReference: additional,
  };
}
