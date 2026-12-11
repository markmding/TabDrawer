# Changelog

All notable changes to TabDrawer are documented here.

## [0.1.0] - 2026-12-11

### Added

- One-click stash of unpinned tabs into `Uncategorized`.
- Recursive category tree with groups and directly filed tabs.
- Drag-and-drop for tabs, groups, and categories, including reordering and cycle protection.
- Trash with 30-day restore, empty-trash confirmation, and read-only recovery tools.
- Lossless JSON export/import, plus OneTab HTML and `URL | title` text import.
- Search with debounce and keyboard shortcuts, category tree collapse, and recursive counts.
- Chinese/English UI, extension icons, and settings for closing tabs after stashing.
- Chrome and Firefox Manifest V3 support from a single `dist/`.

### Fixed

- Trash cleanup no longer writes outside the storage queue and cannot overwrite concurrent captures.
- Root-level category reordering no longer lands on the wrong sibling.
- Read-only mode disables all write controls; storage corruption shows retry and raw-export actions.
- Importing the system category merges it into the local `Uncategorized` instead of creating duplicates.

### Security

- No host permissions, no page DOM access, no network requests, and no remote code.
- Dynamic UI rendering uses DOM text nodes instead of `innerHTML`.
