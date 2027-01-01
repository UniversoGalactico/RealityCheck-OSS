import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadRecording } from '../src/replay.mjs';
const root = fileURLToPath(new URL('../', import.meta.url)),
  dir = path.join(root, 'evidence/quick-v02/regressions'),
  file = path.join(dir, 'stale-briefing.replay.json'),
  manifest = path.join(root, 'examples/skyline.json');
test('shipped recordings may omit irrelevant approved steps but retain their original indices, timing and recipient', async () => {
  const ok = await loadRecording(file);
  assert(ok.r.steps.length > 0);
  let tmp;
  try {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-replay-integrity-'));
    for (const mode of ['step', 'order', 'tempo', 'profile']) {
      const r = JSON.parse(await fs.readFile(file, 'utf8'));
      if (mode === 'step') r.steps[0].id = 'a-different-control';
      if (mode === 'order') r.steps.reverse();
      if (mode === 'tempo') r.steps[0].paceMs++;
      if (mode === 'profile') r.profile = 'not-a-declared-profile';
      const f = path.join(tmp, mode + '.json');
      await fs.writeFile(f, JSON.stringify(r));
      await assert.rejects(loadRecording(f, manifest), /approved journey|input profile/);
    }
  } finally {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true });
  }
});
test('all recorded pair plans are legal subsets after replay recomputes the exact seeded schedule', async () => {
  const b = path.join(root, 'evidence/pairs/regressions'),
    files = (await fs.readdir(b)).filter((f) => f.endsWith('.replay.json'));
  assert(files.length >= 4);
  for (const f of files)
    assert.equal((await loadRecording(path.join(b, f))).r.generatedFrom.strategy, 'pairs');
});
