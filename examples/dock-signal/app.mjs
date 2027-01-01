// Small, opt-in diagnostic actions; effects start only when an ordinary control is pressed.
const room = document.querySelector('.room'),
  state = document.querySelector('[role=status]'),
  legacy = new URLSearchParams(location.search).get('edition') === 'before';
let serial = 0;
function once(name, turns = 4) {
  const token = ++serial;
  room.classList.remove('spot', 'shape', 'drift', 'beacon');
  room.classList.add(name);
  function tick(n) {
    if (token !== serial) return;
    if (n <= 0) {
      room.classList.remove(name);
      return;
    }
    requestAnimationFrame(() => tick(n - 1));
  }
  requestAnimationFrame(() => tick(turns - 1));
}
for (const b of document.querySelectorAll('button'))
  b.addEventListener('click', () => {
    const action = b.textContent.trim();
    if (action === 'Scan cargo') {
      state.textContent = 'Cargo inspected';
      if (legacy) once('spot');
    }
    if (action === 'Confirm dock') {
      state.textContent = 'Dock confirmed';
      once('beacon');
    }
    if (action === 'Recalibrate drone') {
      state.textContent = 'Calibration complete';
      if (legacy) once('shape');
    }
    if (action === 'Shift position') {
      state.textContent = 'Position corrected';
      once('drift');
    }
    if (action === 'Test monitor lamp') {
      state.textContent = 'Lamp tested intentionally';
      once('spot');
    }
  });
