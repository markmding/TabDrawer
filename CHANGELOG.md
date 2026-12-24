# Changelog

All notable changes to TabDrawer are documented here.

## [0.13.1] - 2026-12-24

### Changed

- Importing is lighter and faster: TabDrawer JSON reuses the parsed tree instead of cloning it a second time, browser bookmarks HTML passes structured categories directly instead of being serialized to JSON and parsed again, OneTab plain text is parsed in the background, and file size is measured by UTF-8 byte length without allocating an encoded copy.

### Fixed

- A library within the supported range now always re-imports after export: writes that would push exportable data past 50,000 nodes or 20MB are rejected before saving (deletions and shrinking edits still work, and already-oversized libraries stay readable). Imports now count categories, links and collections against one shared 50,000-node budget instead of counting collections separately.
- Import errors are explicit and consistent across formats: flat JSON exports report that they cannot be re-imported, non-integer schema versions are rejected, UTF-8 BOM files load, and malformed category, link or collection containers report a bad file instead of being silently emptied. OneTab and bookmarks imports enforce the same title/URL/note/icon/name lengths, depth limits and node limits as JSON imports.

## [0.13.0] - 2026-12-24

### Added

- Automatic interval backups now actually run on schedule: a one-shot `alarms` timer wakes the background at the next due time instead of relying only on library writes. Checks also run on startup, install/update, settings changes, opening the library, listing or creating backups, and restoring; failed or overdue checks retry after one hour, turning interval backups off clears the alarm, and installs without a saved anchor create their first interval snapshot on the first check. This adds the `alarms` permission (five permissions in total). Failed mutations no longer leave an orphan safety snapshot that consumes one of the five backup slots.
- Saved remote favicons are shown again: the extension page CSP permits `https:`/`http:` images, remote images load with `no-referrer`, lazy loading and async decoding, and fall back to the globe icon on error. Only valid http(s) URLs and inline raster data URLs are accepted; scripts remain restricted to the extension itself.

### Changed

- Hovering a link title now shows its full URL instead of the title, on the library list and the Ranking statistics table.
- The statistics link table is renamed "排行统计" (Open rankings) in all nine languages. Each row now shows the link icon on the left, with this period's opens and cumulative total on the right; existing category, last-opened and properties columns are kept.
- Importing TabDrawer JSON now preserves original category and collection names exactly — no import timestamp is appended. Re-importing can keep same-name categories and collections side by side; OneTab imports still generate time-based names.
- Focus and visibility refreshes now compare lightweight persisted revision counters instead of re-reading and re-rendering the whole library on every focus change. The revision counters are written atomically with library/settings updates, survive background restarts, and external storage edits are counted too.
- Duplicate-link grouping is cached per library object in the UI, so rendering and cleanup confirmation reuse the result until the library is refreshed.

### Fixed

- Fixed unreachable collection drag-and-drop, dropping links onto another category's "no collection" header not moving them to that category, and dialog shortcuts leaking through when the edit or paste dialog is open.
- Stashing now reports success even if closing the source tabs fails afterwards, and closing tabs no longer creates an unnecessary blank tab.
- Import now accepts only http/https links (other schemes are counted as invalid), truncates oversized fields, and enforces the 20MB limit by UTF-8 bytes. Deleting or dissolving a collection clears dangling references in the trash.
- Link open statistics keep the newest 5,000 timestamps per link per year; the statistics page and edit dialog cap rendered rows at the newest 300 / 200 and show how many older records were omitted in all nine languages.
- Backup list now stays in sync between open Settings tabs.

### Security

- Background messages now verify the sender is this extension and validate basic request structure before dispatch; OneTab import splitting no longer uses the backtracking-prone whitespace regex, and category nesting is capped at 100 levels for new trees.
- Stored libraries now have a generous 1,000-level depth cap so damaged or hostile deeply nested data cannot overflow recursion, while valid existing libraries remain readable. Extension pages restrict images to `'self'`, `data:`, `https:` and `http:` and scripts to `'self'`.

## [0.12.5] - 2026-12-22

### Changed

- The Settings page now uses a balanced two-column waterfall on desktop: all six cards, including Backup and About, share the same column width and flow into the shorter column. The original top-to-bottom reading and keyboard order is preserved, and screens ≤900px fall back to one column. The layout reflows when backup history expands, fonts load or the interface language changes.
- Backup records are now consistently two lines: the first line shows the backup name (time and reason) with export, restore and delete actions; the second shows its category, stash and link counts plus size. Records no longer squeeze or wrap awkwardly when the Settings cards become half-width.
- Hint and explanatory text now uses one smaller type scale across the library, statistics and Settings pages. The Starred, TOP and Duplicate category descriptions were shortened in all nine languages to a single sentence.

### Fixed

- Automatic interval backups no longer restart their schedule when safety or manual snapshots push the old interval snapshot out of the five-slot history, or when a snapshot is deleted. The interval anchor is persisted separately from the rolling snapshot pool, survives background restarts, and migrates from the newest surviving interval snapshot on existing installs. The five-snapshot / 8MB limits and write-time interval checks are unchanged.

## [0.12.4] - 2026-12-22

### Added

- The Starred category now has its own sidebar entry and read-only view, matching its overview block. It appears when the Starred category switch is on and at least one link is starred, counts the starred links, and lists them newest-starred first. Unstarring the last link, emptying the category or turning the switch off hides the sidebar entry and view; leaving it while selected returns to All categories. Rows only offer open and star/unstar, with no checkboxes, drag handles or bulk actions.

### Changed

- Virtual categories now appear in a consistent order: Starred category → TOP category → Duplicate category → Uncategorized → normal categories. Settings, hints, sidebar entries, overview blocks, views and cleanup confirmations now use the same names in all nine languages: "星标分类", "TOP分类" and "重复链接分类" (English: "Starred category", "TOP category" and "Duplicate category"). Old labels such as "TOP virtual category", "Detect duplicate links" and "Duplicates" are gone, along with the redundant "Virtual category" badge.
- Top-level pages now show a single page heading instead of repeating the same text as a breadcrumb. All categories, Uncategorized, virtual categories, search and statistics each have one title; nested categories keep their parent-path breadcrumbs so orientation is preserved. Page headers now share one builder.

## [0.12.3] - 2026-12-22

### Added

- A separate "Starred category" switch in Settings › Appearance. It is on by default, so existing starred links remain visible after upgrading; turning it off only hides the Starred block and does not clear stars.

### Changed

- Virtual categories now follow one visibility rule: each one is shown only when its switch is on and it has content. An enabled Starred, TOP or Duplicates category with zero links is hidden, and appears again automatically when matching links exist. An empty Uncategorized category stays hidden. Hiding or emptying the currently open virtual category returns to All categories.
- Duplicate detection no longer shows an empty Duplicates page: with no duplicate groups, both its sidebar entry and content are hidden, including right after cleaning up the last group.

### Fixed

- Automatic interval backups are no longer postponed by manual or safety snapshots. The interval schedule is anchored only to the latest interval backup and is read from persisted backup history, so it survives restarts and snapshot deletion. Every library write now checks the interval even when it also records a safety snapshot, and restoring a snapshot records the pre-restore state without losing the snapshot you selected.

## [0.12.2] - 2026-12-22

### Added

- One-click duplicate cleanup: the Duplicates heading now has a "Clean up all" button beside the link count. Clicking it opens a confirmation showing the total duplicate links, the unique links kept (one per group) and the duplicate links to be removed; cancelling leaves the library unchanged. After confirming, the first link in each group stays, while the other duplicates are gathered into a new timestamped stash and moved to Trash together as one restorable entry.
- Seven new interface languages: Japanese, Korean, Spanish, French, German, Brazilian Portuguese and Russian, alongside Chinese and English. Choose one in Settings › Appearance or let Auto follow the browser language; an unrecognised language falls back to English. The choice takes effect immediately and is kept after reopening, with dates shown in the selected language.

### Fixed

- Turning off the TOP virtual category now always removes it from both the sidebar and the library content. A library page that missed settings updates while in the background or restored from the back-forward cache re-reads settings and library data when it regains focus or becomes visible again; late replies cannot restore stale settings, and any leftover TOP block is cleared on render.

## [0.12.1] - 2026-12-22

### Added

- Duplicates view now lets you manage each duplicate link: row buttons for star, edit, move and delete, plus a full per-link context menu that also includes copy, add to stash and remove from stash. There are still no checkboxes or drag handles. Edits, moves and deletions recalculate groups immediately, and a group disappears once only one matching link remains.

### Changed

- The sidebar now orders available entries as TOP virtual category → Duplicates → Uncategorized → regular categories, followed by Trash and Statistics.
- Link-list sort labels are shorter: Order, Title, URL and Date. The sort fields and saved behaviour are unchanged.

### Fixed

- Turning the TOP virtual category off in Settings now takes effect when returning to the library, even if the page was restored from the back-forward cache or missed storage notifications while in the background. The library data is also refreshed on restore.
- Clicking All categories while TOP is enabled no longer makes the TOP sidebar entry disappear briefly and reappear.

## [0.12.0] - 2026-12-22

### Added

- Independent sorting for each link list: sort a category's ungrouped links or any stash by title, URL or date added, in ascending or descending order. Sorting only changes the current view and lasts for the browser session; it never rewrites the saved order or exports. In automatic sort modes, dragging within the same list is disabled while moving to another list still works. Dragging within a stash in Manual order now persists too.
- Optional duplicate detection: Settings › Appearance has a new "Detect duplicate links" switch, off by default. When enabled, a Duplicates virtual category appears in the sidebar and opens a read-only view of links whose URLs match after conservative normalization (host casing, fragments, known tracking parameters, query order, trailing slashes and default ports). Each group shows every matching link's full category path and stash name. Links can be opened or starred; they are never merged, moved or deleted automatically.
- TOP now has a "TOP virtual category" entry in the sidebar. When enabled and at least one in-library link has been opened, it appears in the sidebar and overview and opens a dedicated ranking view. When no links qualify, nothing is shown, and a selected empty view returns to All categories. The ranking logic is unchanged: up to 10 links by cumulative local opens.

### Changed

- Searching now matches notes in addition to titles and URLs; the search placeholder says so.
- Uncategorized is hidden from both the sidebar and the overview when it has no links. When shown, it uses a help-question-mark icon in the same gold as the TOP star. It remains the real default destination and still accepts links and subcategories.
- "Show top 10 links" and the "TOP10" heading are renamed to "TOP virtual category" (the stored `showTop10` setting is unchanged). Settings schema moves from 5 to 6 for `detectDuplicates`, off by default. The library schema stays at 6 and existing data needs no migration.

### Fixed

- Manually dragging a link inside a category's ungrouped list now lands at the visible drop position even when that category also contains grouped links in stashes.
- Clearing the search box or pressing Escape while viewing the TOP virtual category keeps TOP selected instead of jumping back to All categories.

## [0.11.1] - 2026-12-21

### Fixed

- Libraries that grew past the import safety limits (50,000 nodes or 100 nesting levels) can be loaded again instead of falling into read-only recovery. The import limits still apply to external JSON and OneTab imports; OneTab now counts the new root category, stashes and links together. Existing data needs no migration.
- One damaged automatic backup snapshot no longer hides the remaining snapshots: damaged entries are skipped, while the other snapshots stay listable and restorable.

## [0.11.0] - 2026-12-21

### Added

- Starred links: every link row now has a star toggle. Starred links appear in a Starred block at the top of All categories, newest first, and the block stays hidden when nothing is starred. It is a virtual view, not a category: it has no checkboxes or drag handles, and its rows offer open and unstar only; edit, move and delete links from their original category. Starred state survives trash/restore and JSON export/import.
- Optional TOP10 links block: Settings › Appearance now has "Show top 10 links" (off by default). When enabled, All categories shows the 10 in-library links with the most local opens, ranked by cumulative opens (ties: most recently opened, then title). Links with zero opens are not listed. The block shows loading, empty and read-error states, and refreshes after a link is opened.

### Changed

- Favicons are easier to see in dark theme: link rows and the link properties preview use a light rounded tile behind the favicon, while light theme keeps the existing transparent background. Preset icons and the globe fallback are unchanged.
- The saved library schema is now 6 (the optional star field is backward-compatible) and settings schema is 5. Existing data loads without a manual migration.

## [0.10.3] - 2026-12-21

### Fixed

- The icon-refresh summary ("updated / skipped") now hides itself after 4 seconds instead of staying until the next action. Error, warning and read-only banners stay visible.

## [0.10.2] - 2026-12-20

### Changed

- Market-facing copy and store materials are now aligned with the shipped feature set: local-first positioning, accurate favicon-request wording, local link-open statistics, link editing and icon auto-save, batch icon refresh, cross-device JSON migration, supported import formats, open-source licensing and cross-platform support.
- Clarified the privacy model: no account, no cloud sync, no telemetry and no uploads; saved-link favicons are requested by the browser from the link's site. The store reviewer notes and known limitations now state that local statistics are not exported and that native tab groups, live crash recovery, built-in web sharing and cloud sync are not current capabilities.
- The extension short description and store long descriptions now use the local-first positioning.

## [0.10.1] - 2026-12-20

### Changed

- Link properties now save icon actions immediately: choosing a preset icon, updating to the latest favicon, or clearing the icon no longer needs the Save button. Cancel only discards unsaved title, URL and notes edits. Updating the favicon validates the current URL and saves it with the icon when the URL changed.

## [0.10.0] - 2026-12-20

### Added

- Link open statistics: opening a link through the management page (including each link opened by a stash "Open all") records a local timestamp. The new Stats sidebar view shows cumulative/period counts, links with opens, last opened, a link stats table and a per-period open record table; the period selector supports 本周/本月/本年.
- Link properties (edit dialog) now show cumulative opens, last opened, the selected-period count and the link's full open-history table.
- Stats use a separate local index plus yearly volumes (`tabdrawer.stats.v1` and `tabdrawer.stats.v1.<year>`); they are not included in JSON export/import, and "清空统计" requires confirmation and leaves links/categories untouched.

### Changed

- Link open actions now go through the background `link:open` message so opens can be counted; a stats write failure does not block opening.

## [0.9.0] - 2026-12-20

### Added

- Batch icon refresh: update link icons for the selected links, a category subtree (header button or context menu), or every link (all-categories header). A confirmation shows the count and warns that preset icons are replaced; invalid URLs are skipped and reported.

### Fixed

- The Unstash confirmation button now says 解散 (Unstash) instead of 删除 (Delete). Confirm dialogs now require an explicit action label; delete actions still show 删除.

## [0.8.5] - 2026-12-19

### Changed

- English UI and docs now consistently use the product name **TabDrawer**: extension description, toolbar action, command and context menus, stash actions ("Stash all to TabDrawer" etc.), settings labels and page title.
- Chinese command label now matches the context menu: 「打开链屉管理页」.
- README, brand, privacy, store and Firefox manual wording aligned to the current model (links, stashes, 链屉) and stale README version lines removed.

## [0.8.4] - 2026-12-19

### Fixed

- Bulk stash assignment/removal now happens in one background mutation, so an interrupted operation cannot leave half the selected links changed.
- Library requests no longer throw when the background worker stops; a failed request shows the normal action error instead.
- If a backup snapshot cannot be created, the operation still completes and the UI now says the backup was not created.
- Settings are saved through the same serialized queue, and the extension-icon context menu is rebuilt on browser startup.
- Deleting the newest snapshot now resets the interval-backup anchor correctly.
- The extension icon's right-click menu item is now "打开链屉管理页" (en: Open TabDrawer).

## [0.8.3] - 2026-12-19

### Changed

- Settings: removed the language hint and the right-click menu hint; the row label is now "插件图标的右键菜单" (en: Right-click menu on the extension icon).
- Settings: the shortcut label is now "打开链屉管理页" (en: Open TabDrawer).

## [0.8.2] - 2026-12-19

### Fixed

- Settings backup rows: restore/export/delete are proper icon buttons; the delete button keeps its danger styling.
- Selection survives collapsing a stash: the stash checkbox stays visible and the bulk toolbar still operates on its links.
- The move dialog indents category options by hierarchy (four non-breaking spaces per level).
- Library and page scrollbars use the custom thin style on both pages.
- The all-categories view now shows each category's full contents with action buttons (new subcategory, rename, move, delete, export) instead of the sparse card overview; subcategory rows also expose those actions.

## [0.8.1] - 2026-12-17

### Changed

- The library and settings headers stay sticky while scrolling.
- Selection toolbar buttons are proper icon buttons grouped on the right.
- Category options in the move dialog are indented by depth (non-breaking spaces).
- Draggable rows show a move cursor; interactive controls keep the pointer cursor.
- User-facing name for the library page is now **链屉 / TabDrawer** (title "TabDrawer 链屉", command "打开链屉", stash actions "收纳进屉"); internal names unchanged.

## [0.8.0] - 2026-12-17

### Added

- Link editing: title, URL, notes, and icon (preset icons or "update to latest icon"). Notes are searchable.
- Unified link management: checkboxes, Ctrl/Cmd+click toggle, Shift+click range, Ctrl/Cmd+A select all, Esc clear; the selection toolbar replaces the content header; context menus on links, stashes and categories; multi-select drag with insertion line and auto-scroll.
- Search results now use the same link rows with actions and selection.
- Icon-only action buttons for category headers, the selection toolbar and backup rows.

### Changed

- Link rows are two lines (title; host, path in search, notes); the captured time moved to the edit dialog.
- Schema version 5: links gain `notes` and `icon`; older libraries and exports get defaults.

## [0.7.5] - 2026-12-17

### Changed

- The auto-stash hint is now one line ("Off: links go straight into Uncategorized."); all hint text on the settings and library pages uses a new, smaller and lighter `--hint` style.
- Removed the "data stays on this device" note from the settings page.

## [0.7.4] - 2026-12-17

### Changed

- Settings: the backup history list is collapsible (collapsed by default) and each backup can be deleted with a confirmation.
- The backup retention hint moved next to the "Automatic backup interval" label as small text.
- Shortcut section: the command is now "Open TabDrawer"; the button reads "Shortcut settings"; the hint line and the manual-path line were removed.
- About section: removed the "Local-first..." line; "Project" became "Open-source project"; the URL is right-aligned.
- The library's unparsable-records notice now has a **Clear** action (with confirmation) in addition to exporting the raw data.

## [0.7.3] - 2026-12-17

### Changed

- The stash action formerly called "Ungroup" is now **Unstash** (Chinese stays 解散集合): it removes the stash label from all its links and keeps them in their categories.
- The move dialog now offers **No stash** for links, so a single link can be removed from its stash.
- Definitions for Stash / Unstash / Open all / Delete stash and links are now in the design docs.

## [0.7.2] - 2026-12-17

### Changed

- Internal naming aligned with the stash vocabulary: the message type `capture` became `stash`; settings fields were renamed (`closeAfterCapture` → `closeAfterStash`, `stashOnCapture` → `autoStash`, `menuCapture*` → `menuStash*`) with old stored names still read; drag kinds `page`/`group` became `link`/`stash`; `openPage` → `openLink`; `collapsedLoose` → `collapsedNoStash`. No user-visible behavior change.
- Settings schema is now `settingsVersion` 4; values stored under the old field names are read and normalized on load.

## [0.7.1] - 2026-12-17

### Fixed

- Exporting a single category now carries its stashes, so re-importing keeps the stash names and link membership.
- Deleting the "No stash" section now deletes only unstashed links; it used to delete every link in the category.
- A stash record survives while any of its links sits in the trash; restoring the link brings the stash back. Purging the trash now prunes orphan stashes.
- Deleting a category keeps stashes still used by other categories; restoring a category or stash reuses an existing shared stash instead of re-keying it.
- The "No stash" section is hidden when the category has no unstashed links.
- Dropping a link on a stash card assigns it to that stash; dropping on a stash list no longer applies a wrong index.
- A v4 export whose `categories` is not an array is rejected as a bad file; stashes dropped during parsing count as skipped.
- Browser bookmark import parses once and reports skipped links in the summary.
- Import only creates stashes referenced by links that survive validation.

### Changed

- Wording: the store description, the English setting hint, README and pdd now say "categories and stashes".

## [0.7.0] - 2026-12-17

### Changed

- Data model rebuilt: **a category is the only container**. Links live in a category and carry an optional `stash_id`; a **Stash** is now a source label on links, not a container. `schemaVersion` 4.
- Terminology unified: page → **Link**, group → **Stash**, "ungrouped" → **No stash** (a derived view, shown only when non-empty).
- Stash cards aggregate links by `stash_id`; actions: open all, move, rename, **ungroup** (keep links), or **delete** (links go to trash).
- Trash keeps three kinds: link, category and **stash** (deleting a stash creates one restorable entry).
- Import is now a set of adapters: TabDrawer JSON v4, v1–v3 conversion, OneTab HTML/text, **browser bookmarks HTML** (folders → categories, no stashes), URL lists.
- Settings: each backup snapshot can now be exported as a standard JSON file (no trash).
- Setting renamed: `captureAsBatch` → `stashOnCapture` (`settingsVersion` 3, old storage is read-compatible).

### Migration

- Old libraries upgrade automatically on read: groups → stashes, links get `stash_id`; old export files are converted on import.

## [0.6.3] - 2026-12-17

### Fixed

- The “restore backup” confirmation in the settings page now labels both buttons. The confirm button had no text, so it rendered as an empty red pill beside Cancel.
- Dialog action buttons keep a minimum width, so a dialog can no longer open with an unlabelled button.

## [0.6.2] - 2026-12-16

### Changed

- The sidebar no longer has a “分类” header row: “全部” became “全部分类”, and every row carries a `+` next to its count — root category on the All row, a subcategory on any other row.
- Categories in the sidebar now list their groups as leaf rows; clicking a group opens its parent category, expands the group and scrolls to it.
- “未分组” can be collapsed, deleted as a whole, and shows an inline hint when empty. Empty groups show a hint with an inline delete button.
- The system “未分类” category is muted so it reads as a special, fixed node.

## [0.6.1] - 2026-12-16

### Changed

- Stashing now creates a group named after the time (“收纳 2026-12-16 13:00” / “Stashed …”) by default. Turning the option off still sends the links straight into Uncategorized.
- Existing installs adopt the new default once; the next save pins whatever the user chose (`settingsVersion`).

### Fixed

- “未分组” (links placed directly under a category) and “未命名” (a group whose stored name is empty) are separate states and are no longer conflated; stashing never produces an unnamed group.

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
