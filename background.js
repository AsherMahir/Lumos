const DEFAULTS = { enabled: true, brightness: 100, warmOn: false, warmth: 40, dark: false, darkExcluded: [] };

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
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
      await chrome.storage.local.set({ enabled: true, brightness: Math.max(3, s.brightness - step(s.brightness)) });
      break;
    case 'brightness-up':
      await chrome.storage.local.set({ enabled: true, brightness: Math.min(100, s.brightness + step(s.brightness - 1)) });
      break;
    case 'toggle-dark':
      await chrome.storage.local.set({ enabled: true, dark: !s.dark });
      break;
    case 'toggle-night':
      await chrome.storage.local.set({ enabled: true, warmOn: !s.warmOn });
      break;
  }
});
