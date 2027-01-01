const q = (id) => document.querySelector('[data-testid="' + id + '"]');
const canvas = document.querySelector('canvas'),
  ctx = canvas.getContext('2d');
const oldEdition = new URLSearchParams(location.search).get('edition') === 'before';
let lane = 0,
  active = false,
  paused = false,
  collected = new Set(),
  keys = null,
  previous = 0,
  movedAt = 0;
function text() {
  q('score').textContent = String(collected.size);
  q('lane').textContent = lane + 1 + ' / 5';
  q('state').textContent = !active
    ? 'Ready'
    : paused
      ? 'Paused'
      : collected.size === 4
        ? 'Route complete'
        : 'Running';
  q('pause-banner').hidden = !paused;
}
function move(delta) {
  if (!active || paused) return;
  const next = Math.min(4, Math.max(0, lane + delta));
  if (next === lane) return;
  previous = lane;
  lane = next;
  movedAt = performance.now();
  if (lane > 0) collected.add(lane);
  text();
}
function bind() {
  const listener = (e) => {
    if (e.repeat) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      move(e.key === 'ArrowRight' ? 1 : -1);
    }
  };
  document.addEventListener('keydown', listener);
  return listener;
}
q('start').addEventListener('click', () => {
  if (active) return;
  active = true;
  keys = bind();
  text();
});
q('left').addEventListener('click', () => move(-1));
q('right').addEventListener('click', () => move(1));
q('pause').addEventListener('click', () => {
  if (!active || paused) return;
  paused = true;
  text();
  q('resume').focus();
});
q('resume').addEventListener('click', () => {
  if (!paused) return;
  paused = false;
  if (oldEdition) {
    keys = bind();
  }
  text();
  q('pause').focus();
});
function draw(t) {
  const w = canvas.width,
    h = canvas.height;
  ctx.fillStyle = '#112c40';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1d4556';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const X = (n) => 76 + n * 142;
  ctx.strokeStyle = '#55968d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(X(0), 172);
  ctx.lineTo(X(4), 172);
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.roundRect(X(i) - 43, 164, 86, 16, 8);
    ctx.fillStyle = i === lane ? '#a6efc7' : '#477b7b';
    ctx.fill();
    if (i > 0 && !collected.has(i)) {
      ctx.strokeStyle = '#ffd57e';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(X(i), 115, 11, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
  const phase = Math.min(1, Math.max(0, (t - movedAt) / 170)),
    xx = X(previous) + (X(lane) - X(previous)) * phase,
    yy = 146 - 32 * Math.sin(phase * Math.PI);
  ctx.fillStyle = '#e9f7ee';
  ctx.beginPath();
  ctx.arc(xx, yy, 16, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = '#173142';
  ctx.beginPath();
  ctx.arc(xx + 4, yy - 3, 6, 0, 2 * Math.PI);
  ctx.fill();
  requestAnimationFrame(draw);
}
text();
requestAnimationFrame(draw);
