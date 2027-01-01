/** Separate a limited test environment from an application defect.
 * This module only observes Chromium diagnostics. It does not change the browser or app policy. */
export function withEnvironment(raw, policy) {
  const restricted = Array.isArray(policy) && policy.includes('script-evaluation');
  if (!restricted || raw.status !== 'fail') return raw;
  return {
    ...raw,
    status: 'inconclusive',
    underlyingStatus: raw.status,
    environmentLimit: 'script-evaluation',
    description:
      'Script evaluation was blocked by a Content Security Policy during this check. The app and local fixture policies can differ. This run does not establish an app defect.',
  };
}
