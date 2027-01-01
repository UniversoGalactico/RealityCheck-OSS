import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadProject } from '../src/manifest.mjs';
const base = fileURLToPath(new URL('../', import.meta.url));
const s = JSON.parse(await fs.readFile(path.join(base, 'schema/realitycheck.schema.json'), 'utf8'));
const ops = new Set(s.$defs.step.oneOf.map((v) => v.properties.op.const)),
  checks = new Set(s.$defs.check.oneOf.map((v) => v.properties.kind.const));
const jsons = (await fs.readdir(path.join(base, 'examples'))).filter((x) => x.endsWith('.json'));
let count = 0;
for (const name of jsons) {
  const p = await loadProject(path.join(base, 'examples', name));
  for (const j of [...p.journeys, ...(p.walks ?? [])]) {
    assert(checks.has(j.check.kind), 'missing documented check ' + j.check.kind);
    for (const st of [...(j.steps ?? []), ...(j.finish ?? [])])
      assert(ops.has(st.op), 'missing documented action ' + st.op);
    count++;
  }
}
console.log(
  jsons.length +
    ' public manifests and ' +
    count +
    ' journeys/playbooks agree with runtime names and load successfully. This is not a full JSON Schema evaluator.',
);
