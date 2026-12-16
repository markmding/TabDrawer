# TabDrawer

[简体中文](README.md) · English

**A tab library that never goes online. Links live on your machine, and the export is a readable JSON file.**

Most "stash your tabs" tools flatten everything into one long list — titles and groups disappear the moment you export. TabDrawer keeps your categories and groupes, so a stashed tab is still findable, sortable, and portable.

`No network` · `No sign-up` · `No account` · `Data on device` · `Export JSON anytime`

## Why

1. **Stashing means losing** — tabs collapse into a wall of links, and once the list grows you never find anything again.
2. **Grouping evaporates** — exports drop category and group names, so switching tools means rebuilding your structure by hand.
3. **Sync is someone else's promise** — accounts, clouds, shutdowns, and changing privacy terms are all outside your control.

TabDrawer turns "put these tabs aside" into **a local library you own.**

## What it is

A link library stored in your browser's local storage, with three layers:

| Layer | Answers | Example |
|---|---|---|
| **Category** | Which topic does this belong to? | Work, Work / Frontend |
| **group** | When and where did these links come from? | Stashed 2026-12-16 13:00 |
| **Tab** | Which exact link is it? | A MDN article |

- Categories nest without limit; groupes live under a category; tabs live under a group or directly under a category.
- **Categories describe topics, groupes describe origin.** Keeping them apart means no re-sorting after every stash.

## What it does

- **Stashing keeps structure** — one click sends every unpinned tab in the window into *Uncategorized*. No category needed up front; sort it out later.
- **groupes keep the origin** — stash as a group and each run gets a timestamped group, so you know where a set of links came from.
- **Exports keep the names** — export the whole library or a single category as JSON with every category name, group name, title, URL and capture time intact. Re-import it as-is.
- **Automatic backups** — a snapshot is taken before every delete, trash-empty and import; you can also back up daily, weekly or monthly. Up to five snapshots, restorable at any time.
- **Private by default** — no network requests, no sign-up, no injected scripts, no page content. Four permissions in total.
- **Findable and editable** — global search shows the full category path; tabs support multi-select for bulk move or delete.

## Data and privacy

**Your data only does two things: stays on your device, and gets exported when you ask.**

| Permission | Why |
|---|---|
| `tabs` | Read tab titles / URLs / icons to save and restore them; close tabs you have stashed. |
| `storage` | Keep the library and settings on this device. |
| `unlimitedStorage` | Let a large library fit. |
| `contextMenus` | Add "open library / stash tabs" entries to the toolbar context menu. |

- **No host permissions**, so no site content is ever accessed; **no network requests**, so nothing is uploaded and nothing is measured.
- The library lives in the extension's local storage. Export first if you plan to clear extension data — that is the only external dependency.
- **The export format is the promise**: JSON with a `schemaVersion` and export time, containing every category name, group name, title and URL. Older files still import.
- Deletes go to a 30-day trash; only "empty trash" removes things permanently.

## Who it is for

- People who keep dozens of tabs open and refuse to just close them.
- People who want their research filed by topic without handing it to a cloud service.
- People who need to be able to take their data elsewhere: export JSON and migrate whenever.

**Not for**: automatic cross-device sync, cloud collaboration, or a read-later reader experience. We deliberately skip those, because they would tie you back to an account.

## Quick start

1. **Stash** — click the toolbar icon; every unpinned tab in the window lands in *Uncategorized*.
2. **Organize** — open the library (context menu or shortcut), create categories, drag things into place, search, multi-select.
3. **Keep a copy** — use "Import / Export" in the library to export JSON somewhere you control; the settings page controls the backup interval.

## Import and migration

- **Coming from elsewhere**: import OneTab's exported HTML, or a plain-text `URL | title` list; you can also paste text straight into the library page.
- **Going elsewhere**: the JSON export is the full structure. If a tool only wants a flat list, use "Export flat JSON" (one row per page with its category path, for external tools, not for re-import).
- Importing never overwrites the existing library: it adds categories and suffixes their names with the import time.

## FAQ

**Do you upload my data?**
No. The extension makes no network requests, has no account, no analytics, and holds no host permissions.

**How do I move to another machine?**
Export JSON and import it there. There is no automatic cross-device sync — that is deliberate, so data only moves through your hands.

**How is this different from browser bookmarks or OneTab-style tools?**
Bookmarks are long-term and usually tied to an account or sync; OneTab-style tools flatten tabs into a single list. TabDrawer's focus is **keeping the category structure after stashing**: nested categories, groupes that record origin, and exports that keep the names.

**What is the file format? Can I re-import it?**
JSON with a `schemaVersion` and export time. Older files import fine; a file from a newer version is rejected by an older build with a readable message rather than read incorrectly.

**Are there backups?**
Yes. A snapshot is taken before every delete, trash-empty and import; you can also schedule daily, weekly or monthly backups. Five snapshots are kept.

**Can I change the theme and language?**
Yes — system / light / dark, and a Chinese or English interface.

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

ISC — see `LICENSE`. Current version `0.6.0`.

<sub>This directory is the development repository: it keeps design notes, tests and CI. The public repository ships only buildable source, so the two READMEs are intentionally out of sync.</sub>
