const c = document.querySelector('canvas'),
  g = c.getContext('2d'),
  note = document.querySelector('output');
const edition = new URLSearchParams(location.search).get('edition') || 'after';
let effect = 'rest',
  phase = 0,
  shift = 0,
  serial = 0;
function ship(x, y, w, h) {
  g.save();
  g.translate(x, y);
  g.scale(w, h);
  g.fillStyle = '#3ee6b2';
  g.beginPath();
  g.moveTo(-26, -13);
  g.lineTo(-9, -9);
  g.lineTo(1, -17);
  g.lineTo(27, 0);
  g.lineTo(1, 17);
  g.lineTo(-9, 9);
  g.lineTo(-26, 13);
  g.lineTo(-17, 0);
  g.closePath();
  g.fill();
  g.restore();
}
function draw() {
  g.fillStyle = '#12283a';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#264457';
  g.lineWidth = 1;
  for (let x = 0; x < c.width; x += 32) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  for (let y = 0; y < c.height; y += 32) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  g.fillStyle = '#677287';
  for (let i = 1; i < 18; i++) {
    const x = (i * 137) % 640,
      y = (i * 67) % 280;
    g.fillRect(x, y, 3, 3);
  }
  g.strokeStyle = '#f4ab69';
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(320, 145, 180, 65, 0, 0, Math.PI * 2);
  g.stroke();
  const x = 305 + shift;
  if (effect !== 'missing') ship(x, 140, effect === 'warp' ? 2.4 : 1, effect === 'warp' ? 0.45 : 1);
  if (edition === 'ambiguous') ship(425, 121, 1, 1);
  g.fillStyle = '#d0b290';
  g.font = '12px monospace';
  g.fillText('COMET / 03     PAD: C', 14, 22);
  g.fillStyle = '#ffcd8c';
  g.fillRect(55 + phase * 2, 252, 3, 3);
}
function maneuver(name) {
  serial++;
  const token = serial;
  note.textContent = name;
  effect =
    edition === 'before'
      ? name === 'Bank turn'
        ? 'warp'
        : name === 'Clear dust'
          ? 'missing'
          : 'rest'
      : 'rest';
  if (name === 'Coast normally') shift = shift ? 0 : 30;
  draw();
  let n = 0;
  function frame() {
    if (token !== serial) return;
    phase = ++n;
    if (n >= 6) {
      effect = 'rest';
      draw();
      return;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
for (const b of document.querySelectorAll('button'))
  b.addEventListener('click', () => maneuver(b.textContent));
draw();
