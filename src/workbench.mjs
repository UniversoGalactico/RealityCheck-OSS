import { readFileSync } from 'node:fs';
import { compileProfiles } from './profiles.mjs';
import { decodeVisualRule } from './import-visual-rule.mjs';
import { start } from './workbench-client.mjs';
const template = readFileSync(new URL('./templates/workbench.html', import.meta.url), 'utf8'),
  style = readFileSync(new URL('./templates/workbench.css', import.meta.url), 'utf8');
/** Build a single portable offline editor without ever interpreting app strings as HTML. */
export function workbench(manifest, inventory, { embeddedScreenshots = {} } = {}) {
  const data = JSON.stringify({
    manifest,
    inventory,
    embeddedScreenshots: Object.fromEntries(
      Object.entries(embeddedScreenshots).filter(
        ([k, v]) =>
          Object.hasOwn(inventory.editions, k) &&
          typeof v === 'string' &&
          /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v),
      ),
    ),
    profiles: Object.keys(compileProfiles(manifest.personas)),
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  const substitute = {
    STYLE: style,
    DATA: data,
    CLIENT: '(' + start.toString() + ')(' + decodeVisualRule.toString() + ')',
  };
  // One replacement pass also prevents user data that resembles a token from being expanded.
  return template.replace(/\{\{(STYLE|DATA|CLIENT)\}\}/g, (_, name) => substitute[name]);
}
