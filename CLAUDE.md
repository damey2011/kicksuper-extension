# dia-tab-age

Chrome extension for tab age management, targeting Dia and Arc browsers.

## Stack

- Plain HTML/CSS/JS — no framework, no bundler, no dependencies
- Chrome Extension Manifest V3
- Popup-based UI (no sidePanel — broken in Arc)

## Key Files

- `manifest.json` — extension manifest (permissions: tabs, storage, alarms)
- `background.js` — service worker: tab lifecycle tracking, reconciliation, auto-close alarm, badge updates
- `popup/popup.html` — popup entry point
- `popup/popup.css` — styles with CSS custom properties for light/dark theming
- `popup/popup.js` — three views (tabs, rules, settings) rendered by swapping innerHTML
- `icons/icon.svg` — source icon, converted to PNG at 16/48/128px

## Architecture Notes

- Service workers terminate after 30s of inactivity. All state is persisted to `chrome.storage.local`. The background reconciles stored `tabData` with real browser tabs on every alarm tick.
- Only the background service worker writes to `tabData`. The popup reads it and calls `chrome.tabs.remove()` directly; the background's `onRemoved` listener cleans up.
- `formatAge()` is duplicated in background.js and popup.js intentionally — MV3 service workers don't reliably support ES modules across all Chromium forks.

## Conventions

- No build step — edit files directly and reload the extension
- Auto-save on all form changes in the popup (no save buttons)
- Test by loading unpacked in chrome://extensions
