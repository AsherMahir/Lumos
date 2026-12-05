const DEFAULTS = { dimOn: false, brightness: 60, warmOn: false, warmth: 40, dark: false, darkExcluded: [] };

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
  // Older versions had a master "enabled" switch; it no longer exists.
  if ('enabled' in current) {
    if (current.enabled === false) Object.assign(current, { dark: false, warmOn: false });
    delete current.enabled;
    await chrome.storage.local.remove('enabled');
  }
  if (!('dimOn' in current) && typeof current.brightness === 'number') current.dimOn = current.brightness < 100;
  await chrome.storage.local.set({ ...DEFAULTS, ...current });

  // Tabs that were already open don't get the content script until reload,
  // so inject it now. The script guards against running twice.
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const tab of tabs) {
    chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content.js'] })
      .catch(() => {});
  }
});

// Volume boost is per tab, kept in session storage (cleared when the browser closes).
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'getVolume' && sender.tab) {
    const key = 'vol_' + sender.tab.id;
    chrome.storage.session.get(key).then((r) => sendResponse({ volume: r[key] ?? 100 }));
    return true;
  }
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove('vol_' + tabId));

chrome.commands.onCommand.addListener(async (command) => {
  const s = await chrome.storage.local.get(DEFAULTS);
  const step = (v) => (v <= 20 ? 3 : 10);
  switch (command) {
    case 'brightness-down':
      await chrome.storage.local.set({ dimOn: true, brightness: Math.max(3, (s.dimOn ? s.brightness : 100) - step(s.dimOn ? s.brightness : 100)) });
      break;
    case 'brightness-up':
      const up = Math.min(100, s.brightness + step(s.brightness - 1));
      await chrome.storage.local.set({ brightness: up, dimOn: up < 100 });
      break;
    case 'toggle-dark':
      await chrome.storage.local.set({ dark: !s.dark });
      break;
    case 'toggle-night':
      await chrome.storage.local.set({ warmOn: !s.warmOn });
      break;
  }
});
