import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
/** Opt in: traces can contain local fixture content. Sources excluded. */
export async function beginTrace(context) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'realitycheck-trace-')),
    file = path.join(dir, 'trace.zip');
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true });
    throw e;
  }
  return async () => {
    try {
      await context.tracing.stop({ path: file });
      const stat = await fs.stat(file);
      return stat.size <= 12 * 1024 * 1024 ? await fs.readFile(file) : null;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  };
}
