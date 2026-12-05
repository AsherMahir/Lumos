# Lumos – Dimmer, Night Light & Smart Dark

A Manifest V3 extension for any Chromium browser (Chrome, Edge, Brave, Opera, Vivaldi, Arc).

## Features
Every feature has its own on/off switch, and **Reset all** turns everything off at once.

- **Brightness 3–100%**: a black overlay that goes far below your monitor's minimum. It also covers fullscreen video.
- **Night light**: a warm tint you can adjust (5–100%) that cuts blue light, like Windows Night light.
- **Smart dark mode**: darkens only real surfaces (page backgrounds, cards, panels, menus) and lightens text only where the colour behind it really ends up dark. Video players and their controls, sliders, progress bars, small accents, photos and parts that are already dark keep their look. Thin light lines become subtle dark dividers. You can turn it off for individual sites.
- **Volume boost 0–600%**: raises a tab's sound past the normal maximum, with a limiter so it doesn't crackle. It's set separately for each tab. It can't boost players that stream audio from another website without permission (the browser would turn them silent, so Lumos leaves them alone).
- **Shortcuts**: Alt+Shift+↑/↓ brightness, Alt+Shift+D dark mode, Alt+Shift+N night light.

## Install (unpacked)
1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, etc.).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this `Lumos` folder.
4. Pin the extension and click its icon to open the controls.

## Turning it off
If you switch the extension off, remove it or reload it, open tabs go back to normal on their own within a couple of seconds. You don't need to reload them.

## If it doesn't seem to work on a page
Open the Lumos popup on that tab: it checks that Lumos is running there and starts it if needed. If your browser is blocking it, the popup says so. Then set Site access to "On all sites" on the extensions page.

## Limits
Browsers don't let any extension run on their own pages: `chrome://` pages, the New Tab page, the Web Store and the built-in PDF viewer.
