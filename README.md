# TabDrawer

A local-first, structured tab library for Chrome and Firefox.

TabDrawer keeps the tabs you set aside in a searchable, movable, exportable tree instead of a flat list.

## Features

- Stash the current window or just the current tab.
- Nested categories, source batches, and pages filed directly under categories.
- Expand categories and batches in place to reach deep tabs without navigating level by level.
- Drag to move/reorder, search, multi-select, and bulk move/delete.
- 30-day trash with restore.
- Lossless JSON export/import, per-category export, and flat JSON export.
- OneTab HTML and `URL | title` text import.
- Chinese/English UI, theme and mouse settings.
- One source for Chrome and Firefox Manifest V3.

## Build

Requires Node.js >= 22.12.

```bash
npm ci
npm run build
```

The extension is written to `dist/`.

### Chrome / Edge

1. Open `chrome://extensions`.
2. Enable developer mode.
3. Choose “Load unpacked” and select `dist/`.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose “Load Temporary Add-on”.
3. Select `dist/manifest.json`.

Chrome reads `background.service_worker`; Firefox reads `background.scripts`. The same `dist/` works in both. Firefox minimum is 140 (desktop) / 142 (Android).

## Privacy

No host permissions, no page content, no uploads, no account, no cloud sync. See [PRIVACY.md](PRIVACY.md).

## License

ISC. See [LICENSE](LICENSE).

## Version

0.3.2
