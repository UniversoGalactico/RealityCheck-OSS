import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
/** No overwrites: callers get a new directory or an explicit error. */
export async function writeStarter(folder) {
  if (!folder) throw Error('Usage: realitycheck init NEW_DIRECTORY');
  const out = path.resolve(folder),
    source = fileURLToPath(new URL('../examples/', import.meta.url));
  await fs.mkdir(path.dirname(out), { recursive: true });
  try {
    await fs.mkdir(out);
  } catch (e) {
    if (e.code === 'EEXIST') throw Error('Starter destination already exists: ' + out);
    throw e;
  }
  await fs.mkdir(path.join(out, 'before'));
  await fs.mkdir(path.join(out, 'after'));
  await fs.copyFile(
    path.join(source, 'ticket-desk-v1', 'index.html'),
    path.join(out, 'before', 'index.html'),
  );
  await fs.copyFile(
    path.join(source, 'ticket-desk', 'index.html'),
    path.join(out, 'after', 'index.html'),
  );
  const template = JSON.parse(await fs.readFile(path.join(source, 'tickets.json'), 'utf8'));
  template.$schema = './realitycheck.schema.json';
  template.name = 'My first RealityCheck';
  template.root = 'after';
  template.variants = { before: { root: 'before' }, after: { root: 'after' } };
  await fs.copyFile(
    fileURLToPath(new URL('../schema/realitycheck.schema.json', import.meta.url)),
    path.join(out, 'realitycheck.schema.json'),
  );
  await fs.writeFile(path.join(out, 'project.json'), JSON.stringify(template, null, 2) + '\n');
  await fs.writeFile(
    path.join(out, 'README.md'),
    '# My RealityCheck project\n\nTwo small, real static builds. Replace the contents of before/ and after/ with your own builds and adjust the normal user controls and invariants in project.json. Each control uses a stable data-testid.\n\nFrom RealityCheck, compare with: node bin/realitycheck.mjs compare --project ' +
      JSON.stringify(path.join(out, 'project.json')) +
      ' --before before --after after\n\nNo public URL or credentials are required. Do not put credentials or private data in demonstration reports.\n',
  );
  return out;
}
