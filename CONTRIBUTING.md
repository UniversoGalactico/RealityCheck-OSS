# Contributing

Start with a small normal-user bug and a similar case that should remain healthy.

1. Install the project and Chromium as described in [the README](README.md).
2. Run `npm test` and `npm run test:browser`. For startup/authoring changes also run `npm run test:review`.
3. Explain the visible behavior, the expected outcome, what you measured and what you did not test. Keep fixture data synthetic. Do not upload private traces or third-party artwork.
4. Include a deterministic or clearly repeatable case and a negative control. A missing measurement is not a pass.

The GitHub workflow exercises semantic tests across Node 20/22/24 and a local Chromium smoke test. Browser/device combinations outside that matrix remain unverified.

For sensitive information, see [SECURITY.md](SECURITY.md). Code contributed to this project is intended to be distributed under [MIT](LICENSE).
