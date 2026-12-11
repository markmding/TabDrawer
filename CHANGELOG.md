# Changelog

All notable changes to TabDrawer are documented here.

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
