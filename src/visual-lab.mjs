import { readFileSync } from 'node:fs';
import { sampleColorSprite } from './color-sprite.mjs';
import { startVisualLab } from './visual-lab-client.mjs';
const template = readFileSync(new URL('./templates/visual-lab.html', import.meta.url), 'utf8');
export function visualLab(png) {
  const image =
    png?.length && png.length <= 1600000
      ? 'data:image/png;base64,' + Buffer.from(png).toString('base64')
      : '';
  const vars = {
    STYLE: readFileSync(new URL('./templates/visual-lab.css', import.meta.url), 'utf8'),
    IMAGE: image,
    CLIENT: '(' + startVisualLab.toString() + ')(' + sampleColorSprite.toString() + ')',
  };
  return template.replace(/\{\{(STYLE|IMAGE|CLIENT)\}\}/g, (_, k) => vars[k]);
}
