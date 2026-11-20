const DEFAULTS = { enabled: true, brightness: 100, warmOn: false, warmth: 40, dark: false, darkExcluded: [] };
const $ = (id) => document.getElementById(id);
let S = { ...DEFAULTS };
let host = '';
let tabId = null;
let volume = 100;

function renderVolume() {
  $('volume').value = volume;
  $('volumeOut').textContent = volume + '%';
  $('volumeOut').classList.toggle('loud', volume > 300);
  for (const b of document.querySelectorAll('#volPresets button')) {
    b.classList.toggle('on', +b.dataset.v === volume);
  }
  $('volumeBox').classList.toggle('disabled', tabId == null || !host);
}

function setVolume(v) {
  volume = v;
  renderVolume();
  if (tabId == null) return;
  chrome.storage.session.set({ ['vol_' + tabId]: v });
  chrome.tabs.sendMessage(tabId, { type: 'setVolume', value: v }).catch(() => {});
}

$('volume').addEventListener('input', (e) => setVolume(+e.target.value));
$('volPresets').addEventListener('click', (e) => {
  const v = e.target.dataset && e.target.dataset.v;
  if (v) setVolume(+v);
});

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
  if (tab && tab.id != null) {
    tabId = tab.id;
    chrome.storage.session.get('vol_' + tabId).then((r) => {
      volume = r['vol_' + tabId] ?? 100;
      renderVolume();
    });
  }
  renderVolume();
});
