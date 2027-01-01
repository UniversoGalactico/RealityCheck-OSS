# RealityCheck

**Turn “that looked wrong” into a browser test you can run again.** RealityCheck plays a short sequence of ordinary actions against a local static web app, checks the outcome you specify, and saves screenshots, a replay and a standard Playwright test. No account or paid AI required.

**See it first:** download [the offline demo](demo/RealityCheck-Demo.html), then open the HTML file. The example uses an original flight-dispatch app: a user selects Amber, then Tide. An older response overwrites the latest choice. The repaired app keeps Tide. These are captured browser results, not a simulation running on this page.

![Actual browser comparison from the bundled fictional app](demo/comparison.png)

## Run the example

Use Node.js 22 or 24 for the simplest cross-platform setup. Node 20 also runs the CLI; on shells that pass wildcards literally, use Node 22 or 24 for the contributor test suite.

From a Git clone (or skip the first two lines if you extracted the source ZIP):

```sh
git clone https://github.com/UniversoGalactico/RealityCheck-OSS.git
cd RealityCheck-OSS
npm ci
npx --no-install playwright install chromium --only-shell
npm run quick -- --out ./first-report
```

Open **first-report/index.html**. Expand the result to see the failure in the earlier build, the passing candidate, and the three-step replay. Dependencies and Chromium need a one-time download; the checks then run on your machine. On minimal Linux images the browser may require system dependencies.

## Check your own app

```sh
npm run rc -- review ./dist --out ./qa
```

Point at the **built** directory containing `index.html`, not the repository root unless the built HTML lives there. Use a new output folder outside your app. Open **qa/index.html**: four opening views are checked without clicking anything. A clean opening view is **not** a passing functional test.

Choose **Build a functional check**, add an action and an expected result, then download the recipe. Place it beside `qa/project.json`. From that folder run the command shown by the editor, for example:

```sh
node run.mjs add ./project.json ./YOUR-CHECK.recipe.json --run
```

Use disposable data. The editor has no autosave: download the recipe before leaving it. Open the visual lab in another tab to keep editing the current draft.

## What the evidence means

- **Pass / fail:** a declared expectation matched or failed in this run. A stable visual difference can still be intentional.
- **Blocked / inconclusive:** evidence was missing or a local restriction affected the test. Neither is proof of an app defect.
- **Compare:** test two builds, repeat in fresh contexts, then reduce an observed difference. Replays reproduce evidence, not necessarily the root cause.
- **Scope:** headless Chromium; keyboard, pointer and emulated touch. No guarantee of catching a single flash, no user-liking score, no real-device, sound, multiplayer or native game certification.

This distribution contains the tool, original fixtures, source tests and a demonstrable failure; no reports from third-party applications. npm publishing is intentionally disabled. There is no need to look up or install a similarly named npm package.

## License

The project is [MIT licensed](LICENSE). You may use, modify, redistribute and sell the original software, including in commercial products, as long as you keep the copyright and permission notice in copies or substantial portions. Dependencies retain their [own licenses](NOTICES.md).

[Command guide](docs/COMMANDS.md) · [Contribute](CONTRIBUTING.md) · [Report privately](SECURITY.md) · [Third-party notices](NOTICES.md) · [MIT license](LICENSE)
