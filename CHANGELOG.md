# Changelog

All notable changes to TabDrawer are documented here.

## [0.6.0] - 2026-12-16

### Changed

- Terminology is now 分类 / 分组 / 链接 (Category / Group / Link). “Tab” is reserved for the browser tab a link comes from; the library itself stores links.
- New visual system derived from the extension icon (ink `#0E4F49`) plus two supporting hues, applied to both themes and to the settings page.
- The library page was re-laid out: a 280 px sidebar with 32 px rows and an indent that stops at the fourth level, a `分类 +` header instead of a bottom button, no separate “root drop” row (drop on “All” instead), and a two-level content header that keeps category information above the link selection bar.
- Group and link row actions are now always-visible icon buttons.

### Fixed

- The sidebar and the content area now share the same first-line baseline.

## [0.5.4] - 2026-12-16

### Changed

- The extension description shown by the browser and the stores now leads with the product promise: “An offline tab library: keep categories and batches, export links anytime.” (Chinese equivalent in the `zh_CN` catalog). The store documentation previously quoted a description that did not match the manifest.
- Rewrote the store long description around the same positioning as the README: local-first storage, the “flat list loses your groups” problem, kept categories and batches, lossless JSON export, and automatic backups.

## [0.5.3] - 2026-12-16

### Fixed

- The Firefox package no longer ships `background.service_worker`, which Firefox ignores and its validator reports as a warning. Each store now gets a manifest with only the background keys it supports: Chromium packages keep `service_worker` and drop `scripts`, the Firefox package keeps `scripts` and drops `service_worker`.
- The Firefox lint gate now checks the packaged manifest shape instead of the dual-key development build, so an unsupported key can no longer hide behind an “expected” warning.

## [0.5.2] - 2026-12-16

### Changed

- Rewrote the README as a product page for end users: the positioning, the “stashing flattens your structure” problem, what stays local, how to migrate, and a FAQ. Added an English mirror in `README.en.md`, with a language switch at the top of both.

## [0.5.1] - 2026-12-16

### Changed

- Timestamps now read as relative time for the last week (just now / N minutes ago / N hours ago / yesterday / N days ago) and as `YYYY-MM-DD HH:mm` after that; hovering a tab shows the full `YYYY-MM-DD HH:mm:ss`.
- Backup times on the settings page are absolute `YYYY-MM-DD HH:mm:ss` instead of a day/month label.
- Import/export menu items are named after what they do — Smart import, Import from clipboard, Export JSON, Export flat JSON — each with a tooltip describing the format it handles.

## [0.5.0] - 2026-12-15

### Changed

- Data no longer stores interface language: the Uncategorized category and unnamed categories/batches keep an empty name in storage and in exports, and are labeled in the current UI language when displayed.
- `schemaVersion` is now 3. Libraries and export files from v1/v2 migrate automatically on load; only the known default name (“未分类” / “Uncategorized”) is cleared, so custom names are preserved.
- v3 export files cannot be imported by older builds (they refuse a newer schema with a readable message); v1/v2 files still import.

## [0.4.0] - 2026-12-15

### Added

- Automatic backups: a snapshot is taken before every delete, empty-trash, and import, on a daily/weekly/monthly schedule, and on demand. Up to 5 snapshots (8MB total) are kept; trash is excluded.
- Restore from a backup replaces the category tree only — the current trash and quarantined records are kept, and the pre-restore state is saved as a backup first.
- “Import from clipboard”: paste OneTab text, a URL list, or TabDrawer JSON into a dialog and import it through the same pipeline as files, without granting clipboard permission.
- The import/export button now shows a chevron, and each menu item states which formats it accepts.

### Changed

- Settings gained a Backup section (schedule, last snapshot, snapshot list with restore). Section order is now Appearance, Stashing, Backup, Mouse, Shortcut, About.

### Fixed

- Restoring a trashed item whose id already exists (for example after restoring a backup) now re-keys it instead of creating duplicate ids.

## [0.3.4] - 2026-12-15

### Fixed

- A single damaged record no longer makes the whole library unreadable. Unparsable nodes are kept verbatim in a quarantine area, the rest of the library stays usable, and a notice reports how many records were set aside with a link to export raw data.
- A stored library whose root category list is not an array is now refused instead of being read as empty and overwritten on the next save.
- The import size limit (20MB) and node limit are now enforced by the background too, and groups and tabs count toward the node limit instead of only categories.
- Tabs and batches skipped while parsing an imported file are now included in the import summary's skipped count.

## [0.3.3] - 2026-12-15

### Fixed

- The right-click menu item now reads “Open TabDrawer” instead of “Open tab library”.
- Importing a file larger than 20MB shows a readable message instead of a raw error key.
- A failed save now reports “Save failed. Please retry.” instead of a generic error.
- Export file names use local time and the documented `YYYYMMDD-HHmm` shape.
- Bulk move and bulk delete follow the on-screen order of the selected tabs instead of the order they were clicked.
- Search results translate “Uncategorized” for imported libraries whose system category name came from another language.
- The settings page shows the shortcut settings address as selectable text; the button only attempts to open it, because browsers block extensions from opening those pages.
- Two stashes within two seconds no longer clear the badge early.
- Changing settings right after install no longer risks a duplicate context-menu item error.

## [0.3.2] - 2026-12-11

### Changed

- Firefox add-on ID set to `tabdrawer@users.noreply.github.com`.
- Firefox desktop minimum raised to 140 and Android minimum to 142, matching the data-collection manifest support.

## [0.3.1] - 2026-12-11

### Added

- Settings option “Group captured tabs as a batch”; captures go directly into Uncategorized by default.
- Flat JSON export with each page's category path and optional batch name.
- Group is now labeled “Batch” throughout the UI.

### Fixed

- Library and settings top bars now share the same fixed height and control height, so the brand mark no longer shifts vertically when switching pages.
- Import, export, and flat export are grouped into one “Import / Export” dropdown.
- Chromium store packages no longer include `background.scripts`, which Edge rejects under MV3.

## [0.3.0] - 2026-12-11

### Added

- Inline outline for categories and groups: expand any branch in place to see nested tabs without navigating level by level; subcategories start collapsed, group pages start expanded, with expand-all/collapse-all controls.
- Library search is focused automatically on open (desktop), so typing starts immediately.
- Type icons and colors for categories, groups, pages, and trash, with the same treatment in the sidebar, content, search, and trash.
- Complete page multi-select: master select-all/none with indeterminate state, per-group selection, Shift range selection, Ctrl/Cmd+A, Esc, and automatic removal of hidden selections.
- Shared brand shell: logo + wordmark + version in both pages, settings back link moved to the top, and an About section with version, permissions, license, privacy statement, and project URL.
- `favicon_url` in exported JSON, placed before the legacy `favicon` field, preserving the original icon URL.
- Per-category JSON export from the category action row, containing only that category subtree.
- New brand/extension icon from `TabDrawer-icon.png`, applied to the manifest icons, page favicons, and in-page brand mark.
- Flat JSON export (`format: "flat"`) with each page's category path and optional batch name for external tools.
- “Group captured tabs as a batch” setting; capture now writes directly into Uncategorized by default.

### Changed

- Settings page now uses the same header, cards, tokens, and responsive rules as the library.
- The `Group` concept is labeled “Batch” in the UI; import/restore/delete copy no longer says “group”.
- `schemaVersion` is now 2; older v1 exports still import and fall back to `favicon`.

### Fixed

- Long English labels or large browser font sizes no longer split page/group actions or push them to the left edge.
- The page checkbox now has a 28px hit area; clicking near it or on row controls no longer opens the link.
- Multi-select toolbar now lives at the top of the content column instead of spanning the whole page.
- Drag handles are now the leftmost control in page, group, and category rows.
- `favicon_url` no longer stores `data:`/base64 or invalid URLs; `favicon` still keeps the original encoded icon.
- Settings controls render defaults immediately and re-fill normalized values after saving, so theme/language/mouse selects no longer reopen blank when the first background message is slow or fails.
- Settings and library now share the same 1100px shell and brand alignment; the settings version chip and the library capture button were removed.
- Options page rows now use the shared `box-sizing: border-box` reset and `scrollbar-gutter: stable`, so logo and shell width no longer shift with scrollbars.
- Library header actions (search, import, export, settings) are right-aligned; the sidebar stays sticky while long content scrolls.
- Settings section order is now Appearance, Stashing, Mouse, Shortcut, About, and the top back link reads “Back”.
- The settings back button no longer shows an extra arrow.
- The “Saved” status now sits inline with the Settings heading and is vertically centered.

## [0.2.0] - 2026-12-11

### Added

- Settings page now covers theme (system/light/dark), interface language (auto/Chinese/English), left-click capture scope (all tabs/current tab), right-click menu entries, and the effective keyboard shortcut with a link to browser shortcut settings.
- Page-level multi-select with bulk move and bulk delete; each deleted page keeps its own 30-day trash entry.
- In-page text dialog for creating categories/subcategories and renaming categories/groups.
- Subcategories now use a single-column list with per-category collapse/expand, defaulting to expanded, and a drag handle for moving them straight onto another category.
- Layout adapts to long labels, large browser font sizes, and either UI language: action groups wrap as a unit and stay right-aligned instead of splitting apart.

### Fixed

- Category creation and renaming work in Firefox extension pages, where `window.prompt` is blocked.
- Background notifications, context menus, and captured group names follow the selected interface language.
- Page/group actions no longer split or drift to the left edge when English labels or larger fonts widen the buttons.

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
