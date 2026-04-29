# dia-tab-age

Chrome extension for tab age management. Auto-close stale tabs, track tab ages, and manage exemptions. Built for Dia and Arc browsers.

## Features

- **Tab age tracking** — see how long each tab has been open or inactive
- **Auto-close** — automatically close tabs older than a configurable threshold
- **Exemptions** — pin tabs, whitelist domains, or rely on the built-in protections (active tab, internal URLs are never closed)
- **Badge count** — shows how many tabs are approaching the age threshold
- **Light/dark theme** — follows system preference or manual override

## Install

1. Go to `chrome://extensions` in Dia, Arc, or Chrome
2. Enable **Developer mode**
3. Click **Load unpacked** and select this folder
4. Click the extension icon to open the popup

## Usage

The popup has three sections (vertical tabs on the left):

- **Tabs** — all open tabs sorted by age. Click a row to switch to that tab, or hit × to close it. "Close N old" bulk-closes everything past the threshold.
- **Rules** — configure the auto-close threshold, choose whether age is based on "last active" or "opened", set the check interval, exempt pinned tabs, and whitelist domains.
- **Settings** — master toggle, badge count toggle, theme picker, manual sweep button.

Auto-close is **off by default**. Flip the toggle in the header to enable it.

## Architecture

- **Manifest V3** — no sidePanel (broken in Arc), popup-only UI
- **Service worker** (`background.js`) — tracks tab lifecycle events, reconciles state on every alarm tick to handle service worker termination gaps, persists everything to `chrome.storage.local`
- **Popup** (`popup/`) — plain HTML/CSS/JS, no build step, no dependencies
- **Icons** — generated from `icons/icon.svg`

## Permissions

| Permission | Why |
|---|---|
| `tabs` | Query and close tabs, read tab URLs/titles |
| `storage` | Persist tab metadata, rules, and settings |
| `alarms` | Periodic auto-close checks (service workers can't use setInterval) |
