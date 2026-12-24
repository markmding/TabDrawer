# TabDrawer

[简体中文](README.md) · English

**TabDrawer is local-first. Links live on your machine, and the export is a readable JSON file.**

A stashed tab is worth more than a bare URL. TabDrawer keeps your categories and stashes, so a stashed tab is still findable, sortable, and portable.

`Local-first` · `No sign-up` · `No account` · `Data on device` · `Export JSON anytime`

## Why

1. **Stashing means losing** — tabs collapse into a wall of links, and once the list grows you never find anything again.
2. **Stashing evaporates** — some exports keep only links and drop category and stash names, so switching tools means rebuilding your structure by hand.
3. **Sync is someone else's promise** — accounts, clouds, shutdowns, and changing privacy terms are all outside your control.

TabDrawer turns "put these tabs aside" into **a structured local library you own.**

## What it is

A library stored in your browser's local storage, with three layers:

| Layer | Answers | Example |
| ------------ | ----------------------------------------- | ------------------------ |
| **Category** | Which topic does this belong to? | Work, Work / Frontend |
| **Stash** | When and where did these links come from? | Stashed 2026-12-16 13:00 |
| **Link** | Which exact link is it? | An MDN article |

- Categories nest without limit; links live directly in a category and can carry a stash tag.
- **Categories describe topics, stashes describe origin.** Keeping them apart means no re-sorting after every stash.

## What it does

- **Stashing keeps structure** — one click closes every unpinned tab in the window into _Uncategorized_ and frees its memory. No category needed up front; sort it out later, with categories that nest without limit.
- **Stashes keep the origin** — each stash run gets a timestamped stash, so you know where a set of links came from. Restore a whole stash or individual links.
- **Organize and edit** — drag to move, use right-click actions, and search titles, URLs and notes with full category paths. Sort each stash or ungrouped category list by title, URL, date added or manually. Edit a link's title, URL, notes and icon; multi-select for bulk move or stash assignment; refresh icons for selected links, a category subtree or the whole library.
- **Exports keep the names** — export the whole library or a single category as structured JSON with every category name, stash name, title, URL and capture time intact. Re-import it as-is; a flat JSON export is available for external tools.
- **Move across devices without an account** — export JSON and import it on another device. Import TabDrawer JSON (including older versions), OneTab HTML, browser-bookmarks HTML, `URL | title` text and pasted text / OneTab text / URL lists / JSON.
- **Automatic backups and recovery** — snapshots before delete, trash-empty and import, plus optional daily/weekly/monthly schedules; up to five snapshots and a 30-day trash. The interval timer is stored separately from the snapshot pool, so manual/safety snapshots, rolling pruning or deleting snapshots never reset it.
- **Local open statistics** — cumulative and this-week / this-month / this-year open counts with open timestamps, stored only on this device, not included in JSON exports, and clearable at any time.
- **Starred, TOP and Duplicate categories** — star any link to collect it in the Starred category block at the top of All categories and in the sidebar's Starred category, newest first; the sidebar entry opens its own read-only view. Enable "TOP category" to show the 10 most-opened links in the sidebar and at the top, ranked by local cumulative opens, with a dedicated ranking view. Enable "Duplicate category" to collect matching normalized URLs in that category, which shows where each one lives. Edit, move, star, copy or delete a single duplicate link, or add/remove it from a stash right there — nothing is merged or changed automatically. The "Clean up all" button beside the Duplicate category count first shows the total, kept and removed counts for confirmation: one link stays in each group, and the rest are gathered into a new timestamped stash moved to Trash together, where you can restore them. The Appearance settings have independent switches for Starred, TOP and Duplicate categories; an enabled virtual category with nothing to show is hidden automatically and returns when matching content exists. The three switchable categories appear in order before Uncategorized and normal categories, with the same names in Settings and the library.
- **Private and local-first** — no sign-up, no injected scripts, no page-content reading, no telemetry, no uploads, no account or cloud sync; five permissions in total. Inline raster favicons are shown locally; saved remote favicons are requested directly by the browser with no referrer and lazy loading.
- **Open source and cross-platform** — ISC-licensed source, one build serving multiple mainstream browsers.

## Data and privacy

**Your data stays on your device unless you explicitly export it.**

| Permission | Why |
| ------------------ | ------------------------------------------------------------------------------------- |
| `tabs` | Read tab titles / URLs / icons to save and restore them; close tabs you have stashed. |
| `storage` | Keep your library and settings on this device. |
| `unlimitedStorage` | Let a large library fit. |
| `contextMenus` | Add "Open TabDrawer" and stash entries to the toolbar context menu. |
| `alarms` | Wake the background periodically to check automatic backups. |

- **No host permissions**, so page content is never read or injected into; **nothing is uploaded to a developer or third-party server**, and there is no account, cloud sync or telemetry. Link icons use locally saved inline raster data when available; saved remote favicons are loaded directly by the browser from their sites with no referrer and lazy loading.
- Local open statistics stay on this device, are never uploaded and are not included in JSON exports; they can be cleared from the Statistics page.
- Your library lives in the extension's local storage. Export first if you plan to clear extension data — that is the only external dependency.
- **The export format is the promise**: JSON with a `schemaVersion` and export time, containing every category name, stash name, title and URL. Older files still import.
- Deletes go to a 30-day trash; only "empty trash" removes things permanently.

## Who it is for

- People who keep dozens of tabs open and refuse to just close them.
- People who want their research filed by topic without handing it to a cloud service.
- People who need to be able to take their data elsewhere: export JSON and migrate whenever.

**Not for**: automatic cross-device sync, cloud collaboration, built-in web-page sharing links, native browser tab-group integration, live crash/session recovery or a read-later reader experience. Those are not capabilities of the current version.

## Quick start

1. **Stash** — click the toolbar icon; every unpinned tab in the window lands in _Uncategorized_.
2. **Organize** — open TabDrawer (context menu or shortcut), create categories, drag things into place, search, multi-select.
3. **Keep a copy** — use "Import / Export" in TabDrawer to export JSON somewhere you control; the settings page controls the backup interval.

## Import and migration

- **Coming from elsewhere**: import TabDrawer JSON (including older versions), OneTab HTML, browser-bookmarks HTML, a plain-text `URL | title` list, or pasted text / OneTab text / URL lists / JSON.
- **Going elsewhere / sharing**: the structured JSON export keeps categories, stashes, titles, URLs and capture times, and you can pass it to others or move it to another tool. If a tool only wants a flat list, use "Export flat JSON" (one row per link with its category path, for external tools, not for re-import).
- **Moving devices**: export JSON and import it on another device; there is no cloud sync or account.
- Importing never overwrites the existing library: it adds categories and suffixes their names with the import time.

## FAQ

**Do you upload my data?**
No. The extension has no account, no cloud sync and no telemetry, and it does not upload data. When the library displays saved links, the browser requests favicons from those sites; local open statistics stay on this device, are never uploaded and are not included in JSON exports.

**How do I move to another machine?**
Export JSON and import it there. There is no automatic cross-device sync — that is deliberate, so data only moves through your hands.

**How is this different from browser bookmarks or OneTab-style tools?**
Browser bookmarks are long-term and usually tied to an account or sync; OneTab-style tools offer list-based stashing, sharing and optional cloud sync. TabDrawer's trade-off is **preserving the category structure after stashing while keeping data local by default**: unlimited nested categories, stashes that record origin, lossless structured JSON round-trips, no account or cloud sync, and local-only link open statistics. OneTab's exported HTML can also be imported into TabDrawer.

**What is the file format? Can I re-import it?**
JSON with a `schemaVersion` and export time. Older files import fine; a file from a newer version is rejected by an older build with a readable message rather than read incorrectly.

**Are there backups?**
Yes. A snapshot is taken before every delete, trash-empty and import; you can also schedule daily, weekly or monthly backups. Five snapshots are kept.

**Is it open source?**
Yes — the source is available under the ISC license, and the export format and import/export implementation are auditable.

**Can I change the theme and language?**
Yes — system / light / dark, and an interface in Chinese, English, Japanese, Korean, Spanish, French, German, Brazilian Portuguese or Russian, or following the browser language.

## Feedback

- Issues and suggestions: <https://github.com/markmding/TabDrawer/issues>
- If it saves you time hunting for tabs, a store review helps a small independent project a lot.

## Development

```bash
npm install
npm run build      # produces dist/, loadable as an unpacked extension
npm run typecheck  # TypeScript only
npm run lint:ff    # extension manifest and API checks (run after build)
```

The source uses plain DOM and TypeScript; browser differences are confined to one platform layer, and a single build serves multiple mainstream browsers.

The full quality gate (formatting, unit tests, end-to-end tests) runs in the development repository.

## License

ISC — see `LICENSE`.

<sub>This directory is the development repository: it keeps design notes, tests and CI. The public repository ships only buildable source, so the two READMEs are intentionally out of sync.</sub>
