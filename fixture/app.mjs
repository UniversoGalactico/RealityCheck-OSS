// Two editions of the same local application. Test oracles read only public UI.
const old = new URLSearchParams(location.search).get('edition') === 'before';
document.body.dataset.edition = old ? 'before' : 'after';
const $ = (id) => document.querySelector('[data-testid="' + id + '"]');
const dialog = document.querySelector('.guide');
let choice = 'orbit',
  sequence = 0,
  detailed = false,
  sent = false;
async function load(code) {
  choice = code;
  const mine = ++sequence;
  const button = $('pick-' + code);
  const label = button.querySelector('b').textContent;
  $('selected').textContent = label;
  document.querySelectorAll('.route').forEach((b) => {
    const selected = b === button;
    b.classList.toggle('active', selected);
    b.setAttribute('aria-pressed', String(selected));
  });
  $('load-state').textContent = 'Loading';
  $('retry').hidden = true;
  try {
    const res = await fetch('/routes/' + code + '.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Cannot load');
    const info = await res.json();
    // The old edition allows a slow, superseded response to paint over a newer selection.
    if (!old && mine !== sequence) return;
    $('preview').textContent = info.name;
    document.querySelector('#description').textContent = info.description;
    $('load-state').textContent = 'Ready';
  } catch {
    if (mine !== sequence) return;
    $('load-state').textContent = 'Offline: retry when connected';
    $('retry').hidden = false;
  }
}
for (const button of document.querySelectorAll('.route'))
  button.addEventListener('click', () => load(button.dataset.code));
$('retry').addEventListener('click', () => load(choice));
function showLabels() {
  $('labels').setAttribute('aria-pressed', String(detailed));
  $('labels').textContent = 'Detailed labels: ' + (detailed ? 'on' : 'off');
}
$('help').addEventListener('click', () => {
  if (old) detailed = false;
  showLabels();
  dialog.hidden = false;
  $('labels').focus();
});
$('labels').addEventListener('click', () => {
  detailed = !detailed;
  showLabels();
});
function close() {
  if (dialog.hidden) return;
  dialog.hidden = true;
  if (!old) $('help').focus();
  if (old) {
    document.body.classList.add('blank-pulse');
    setTimeout(() => document.body.classList.remove('blank-pulse'), 130);
  }
}
$('close').addEventListener('click', close);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
$('dispatch').addEventListener('click', () => {
  sent = !sent;
  $('session').textContent = sent ? 'Session active' : 'Standing by';
});
