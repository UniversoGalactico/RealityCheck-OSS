/** Generated working-folder bridge. Runs an already-installed RealityCheck CLI.
 * Never downloads packages or launches a shell. Local path hints are not evidence.
 * A copied report or standalone HTML does not need this file. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const roots = [];
try {
  const installed = createRequire(import.meta.url).resolve('realitycheck-local/package.json');
  roots.push(path.dirname(installed));
} catch {
  /* source checkout or QA outside an installed npm project */
}
for (let dir = here; ; dir = path.dirname(dir)) {
  roots.push(dir);
  if (path.dirname(dir) === dir) break;
}
try {
  const hint = JSON.parse(await fs.readFile(path.join(here, '.realitycheck-local.json'), 'utf8'));
  if (typeof hint.installation === 'string' && hint.installation.length <= 4096)
    roots.push(path.resolve(here, hint.installation));
} catch {
  /* optional local-only metadata */
}
let entry;
for (const root of new Set(roots)) {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
    if (pkg.name !== 'realitycheck-local' || pkg.bin?.realitycheck !== './bin/realitycheck.mjs')
      continue;
    const candidate = path.join(root, 'bin', 'realitycheck.mjs');
    if ((await fs.stat(candidate)).isFile()) {
      entry = candidate;
      break;
    }
  } catch {
    /* not the package */
  }
}
if (!entry) {
  console.error(
    'RealityCheck installation not found. Run review again from your source checkout, or install the local RealityCheck tarball in this project. Nothing was downloaded.',
  );
  process.exitCode = 2;
} else {
  process.chdir(here);
  await import(pathToFileURL(entry).href);
}
