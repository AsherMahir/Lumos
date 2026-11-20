const DEFAULTS = { enabled: true, brightness: 100, warmOn: false, warmth: 40, dark: false, darkExcluded: [] };
const $ = (id) => document.getElementById(id);
let S = { ...DEFAULTS };
let host = '';

function save(patch) {
  Object.assign(S, patch);
  chrome.storage.local.set(patch);
  render();
}

function render() {
  $('enabled').checked = S.enabled;
  $('controls').classList.toggle('off', !S.enabled);

  $('brightness').value = S.brightness;
  $('brightnessOut').textContent = S.brightness + '%';
  for (const b of document.querySelectorAll('#presets button')) {
    b.classList.toggle('on', +b.dataset.v === +S.brightness);
  }

  $('warmOn').checked = S.warmOn;
  $('warmth').value = S.warmth;
  $('warmthOut').textContent = S.warmth + '%';

  $('dark').checked = S.dark;
  $('host').textContent = host || 'this site';
  $('siteDark').checked = !S.darkExcluded.includes(host);
  $('siteRow').classList.toggle('disabled', !S.dark || !host);
}

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
$('brightness').addEventListener('input', (e) => save({ brightness: +e.target.value }));
$('warmOn').addEventListener('change', (e) => save({ warmOn: e.target.checked }));
$('warmth').addEventListener('input', (e) => save({ warmth: +e.target.value, warmOn: true }));
$('dark').addEventListener('change', (e) => save({ dark: e.target.checked }));
$('siteDark').addEventListener('change', (e) => {
  const list = S.darkExcluded.filter((h) => h !== host);
  if (!e.target.checked) list.push(host);
  save({ darkExcluded: list });
});
$('presets').addEventListener('click', (e) => {
  const v = e.target.dataset && e.target.dataset.v;
  if (v) save({ brightness: +v });
});

chrome.storage.local.get(DEFAULTS, (items) => {
  S = { ...DEFAULTS, ...items };
  render();
});

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  try {
    const u = new URL(tab.url);
    if (/^(https?|file):$/.test(u.protocol)) host = u.hostname;
    else $('restricted').hidden = false;
    if (/chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons/.test(tab.url)) {
      $('restricted').hidden = false;
    }
  } catch (e) {
    $('restricted').hidden = false;
  }
  render();
});
