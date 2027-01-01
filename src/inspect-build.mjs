import { serveFixture } from './static.mjs';
/** A manual player can inspect the same local build. No automatic browser opening. */
export async function inspectBuild(project, variant, seconds, log = console.log) {
  if (!Object.hasOwn(project.variantConfigs, variant))
    throw Error('Unknown local edition: ' + variant);
  const b = project.variantConfigs[variant],
    srv = await serveFixture(b.root, b.entry);
  let timer, done;
  const stopped = new Promise((resolve) => {
    done = resolve;
  });
  const finish = () => done();
  process.once('SIGINT', finish);
  process.once('SIGTERM', finish);
  try {
    log('Local preview: ' + srv.origin + '/' + b.entry + b.query);
    log(
      'Only this machine can connect. Ctrl+C stops it; automatic stop in ' + seconds + ' seconds.',
    );
    timer = setTimeout(finish, seconds * 1000);
    await stopped;
  } finally {
    clearTimeout(timer);
    process.off('SIGINT', finish);
    process.off('SIGTERM', finish);
    await srv.close();
  }
}
