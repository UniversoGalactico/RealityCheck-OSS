import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { serveFixture } from '../src/static.mjs';
test('static server only serves selected fixture and known public types', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-unit-'));
  const root = path.join(tmp, 'fixture');
  let srv;
  try {
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'index.html'), '<h1>Local example</h1>');
    await fs.writeFile(path.join(root, 'notes.txt'), 'unserved source note');
    srv = await serveFixture(root, 'index.html');
    assert.match(srv.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.match(await (await fetch(srv.origin)).text(), /Local example/);
    assert.equal((await fetch(srv.origin + '/missing.jpg')).status, 404);
    assert.equal((await fetch(srv.origin + '/notes.txt')).status, 404);
    assert.equal((await fetch(srv.origin, { method: 'POST' })).status, 405);
  } finally {
    if (srv) await srv.close();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
