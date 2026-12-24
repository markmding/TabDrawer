import {
  DataError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_DEPTH,
  MAX_IMPORT_NODES,
  SCHEMA_VERSION,
  createCategory,
  createLink,
  createStash,
  nowMs,
  utf8ByteLength,
  type Library,
} from "../core/model";
import { stampDateTime, stampShort } from "../core/datetime";
import {
  MoveError,
  deleteCategory,
  deleteLink,
  deleteStash,
  emptyTrash,
  findCategory,
  findLink,
  assignStash,
  findStash,
  moveCategory,
  moveLink,
  moveLinkInStash,
  moveStash,
  purgeTrash,
  restoreTrashEntry,
  setLinkStar,
  systemCategory,
  unstash,
  updateLink,
} from "../core/library";
import { importLibrary, importLibraryValue } from "../core/export";
import { importOneTabStashes, oneTabImportNodeCount, parseOneTabText } from "../core/onetab";
import { cleanupDuplicateLinks } from "../core/duplicates";
import {
  captureSnapshotSafely,
  deleteSnapshot,
  exportSnapshotText,
  intervalBackupDue,
  listSnapshots,
  maybeIntervalSnapshot,
  restoreBackupSnapshot,
  snapshotFailures,
  syncBackupAlarm,
  BACKUP_ALARM_NAME,
} from "../platform/backup";
import { browser, SETTINGS_KEY, STORAGE_KEY } from "../platform/browser";
import { bumpRevisions, getRevisions, REVISIONS_KEY } from "../platform/revisions";
import { readSettings, writeSettings } from "../platform/settings";
import { clearStats, readStatsVolumes, recordOpensSafely } from "../platform/stats";
import { mutateLibrary, readLibrary, runInQueue, writeLibrary } from "../platform/storage";
import {
  stashActiveTab,
  stashWindowTabs,
  closeTabs,
  openLibrary,
  openLink,
  restoreStash,
} from "../platform/tabs";
import { resolveLanguage, setLanguage, t } from "../shared/i18n";
import { isRestorableUrl } from "../core/url";
import type { StashResult, StashScope, Req, Res, Settings } from "../shared/messages";

function ok<T>(data: T): Res<T> {
  return { ok: true, data };
}

function fail(error: unknown): Res<never> {
  if (error instanceof DataError || error instanceof MoveError) {
    return { ok: false, code: error.code };
  }
  return {
    ok: false,
    code: "E_UNKNOWN",
    message: error instanceof Error ? error.message : String(error),
  };
}

function assertRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DataError("E_BAD_FILE");
  }
  return value as Record<string, unknown>;
}

function requireId(value: unknown): string {
  if (typeof value !== "string" || !value) throw new DataError("E_BAD_FILE");
  return value;
}

function requireStringArray(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item)) {
    throw new DataError("E_BAD_FILE");
  }
  return value as string[];
}

function assertMoveTarget(value: unknown): void {
  const target = assertRecord(value);
  if (target.kind === "root") return;
  if (target.kind === "category" && typeof target.id === "string" && target.id) return;
  throw new DataError("E_BAD_FILE");
}

function assertOptionalIndex(value: unknown): void {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new DataError("E_BAD_FILE");
}

let badgeTimer: ReturnType<typeof setTimeout> | undefined;

async function flashBadge(text: string, title: string, ms = 2000): Promise<void> {
  try {
    await browser.action.setBadgeBackgroundColor({ color: "#2563eb" });
    await browser.action.setBadgeText({ text });
    await browser.action.setTitle({ title });
  } catch {
    // Badge is visual feedback only.
  }
  // A second capture inside the clear window must not lose its own timer.
  if (badgeTimer !== undefined) clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => {
    badgeTimer = undefined;
    void browser.action.setBadgeText({ text: "" });
  }, ms);
}

async function loadLibrary(): Promise<Library> {
  const lib = await readLibrary();
  // Purge in memory only; persistence happens inside the mutation queue so a
  // read-triggered write can never overwrite a concurrent capture/import.
  purgeTrash(lib);
  return lib;
}

/**
 * Lazy interval-backup check for reads/startup/settings changes. Runs inside
 * the shared queue so backup state cannot race with a library mutation.
 */
async function loadLibraryChecked(): Promise<Library> {
  return runInQueue(async () => {
    const lib = await loadLibrary();
    await maybeIntervalSnapshot(lib);
    return lib;
  });
}

async function checkInterval(): Promise<void> {
  const due = await intervalBackupDue().catch(() => false);
  if (!due) return;
  await loadLibraryChecked().catch(() => undefined);
}

let languageReady: Promise<void> | null = null;

function applyLanguage(settings: Settings): void {
  setLanguage(resolveLanguage(settings.language, browser.i18n.getUILanguage()));
}

function ensureLanguage(): Promise<void> {
  if (!languageReady) {
    languageReady = readSettings()
      .then(applyLanguage)
      .catch(() => undefined);
  }
  return languageReady;
}

async function stashTabs(scope: StashScope = "all"): Promise<StashResult> {
  await ensureLanguage();
  const stashed = scope === "current" ? await stashActiveTab() : await stashWindowTabs();
  if (stashed.links.length === 0) {
    await flashBadge("", t("badgeNoTabs"));
    return { stashed: 0, skipped: stashed.skipped };
  }

  const stampValue = stampDateTime(nowMs());
  const stashName = t("stashDefaultName", [stampValue]);
  const settings = await readSettings();
  applyLanguage(settings);

  const stashedLinks = stashed.links.map((link) => createLink(link));
  await mutateLibrary((lib) => {
    const system = systemCategory(lib);
    if (settings.autoStash) {
      const stash = createStash(stashName);
      for (const link of stashedLinks) link.stash_id = stash.id;
      lib.stashes.unshift(stash);
      system.links.unshift(...stashedLinks);
    } else {
      system.links.unshift(...stashedLinks);
    }
  });

  if (settings.closeAfterStash) {
    try {
      await closeTabs(stashed.windowId, stashed.tabIds);
    } catch {
      // The links are already saved; closing tabs is best-effort so a browser
      // refusal must not make the user think the stash failed and retry.
    }
  }

  const n = stashed.links.length;
  const title = stashed.skipped
    ? t("badgeStashedSkipped", [String(n), String(stashed.skipped)])
    : t("badgeStashed", [String(n)]);
  await flashBadge(`+${n}`, title);
  return { stashed: n, skipped: stashed.skipped };
}

async function rebuildMenus(): Promise<void> {
  try {
    await browser.contextMenus.removeAll();
  } catch {
    // Nothing to remove on a fresh profile.
  }

  const settings = await readSettings();
  applyLanguage(settings);

  const items: Array<[string, string]> = [["open-library", t("contextOpenLibrary")]];
  if (settings.menuStashAll) items.push(["stash-all", t("contextStashAll")]);
  if (settings.menuStashCurrent) items.push(["stash-current", t("contextStashCurrent")]);

  for (const [id, title] of items) {
    try {
      await browser.contextMenus.create({ id, title, contexts: ["action"] });
    } catch {
      // A concurrent rebuild may have created it first; the later rebuild wins.
    }
  }
}

let menuQueue: Promise<void> = Promise.resolve();

/**
 * Serialize menu rebuilds: onInstalled and settings:set can fire close
 * together, and interleaved removeAll/create rejects on duplicate ids.
 */
function createContextMenus(): Promise<void> {
  // Never let a menu failure reject the caller: the menu is optional, but
  // settings:set and onInstalled must not fail because of it.
  menuQueue = menuQueue.then(rebuildMenus, rebuildMenus).catch(() => undefined);
  return menuQueue;
}

async function dispatch(req: Req): Promise<Res<unknown>> {
  try {
    await ensureLanguage();
    switch (req.type) {
      case "state:version":
        await revisionBumpQueue;
        return ok(await getRevisions());

      case "library:get": {
        await revisionBumpQueue;
        const revision = (await getRevisions()).library;
        const lib = await loadLibraryChecked();
        return { ok: true, data: lib, revision };
      }

      case "link:open": {
        const id = requireId(req.id);
        const lib = await readLibrary();
        const hit = findLink(lib, id);
        if (!hit || !isRestorableUrl(hit.link.url)) return ok(false);
        await openLink(hit.link.url);
        await recordOpensSafely([hit.link.id]);
        return ok(true);
      }

      case "stats:get":
        return ok(await readStatsVolumes());

      case "stats:clear":
        await clearStats();
        return ok(null);

      case "duplicates:cleanup": {
        const at = nowMs();
        const name = t("libraryDuplicatesCleanupStashName", [stampDateTime(at)]);
        return ok(
          await mutateLibrary((lib) => cleanupDuplicateLinks(lib, name, at), {
            snapshot: "before-delete",
          }),
        );
      }

      case "stash":
        return ok(await stashTabs("all"));

      case "trash:list": {
        const lib = await loadLibraryChecked();
        return ok(lib.trash);
      }

      case "trash:restore": {
        const id = requireId(req.id);
        const entry = await mutateLibrary((lib) => restoreTrashEntry(lib, id));
        return ok(entry);
      }

      case "trash:empty": {
        const removed = await mutateLibrary((lib) => emptyTrash(lib), {
          snapshot: "before-empty-trash",
        });
        return ok({ removed });
      }

      case "link:delete": {
        const id = requireId(req.id);
        return ok(await mutateLibrary((lib) => deleteLink(lib, id), { snapshot: "before-delete" }));
      }

      case "links:delete": {
        const ids = requireStringArray(req.ids);
        let removed = 0;
        await mutateLibrary(
          (lib) => {
            for (const id of ids) {
              try {
                deleteLink(lib, id);
                removed += 1;
              } catch {
                // Skip entries that disappeared since the page rendered.
              }
            }
          },
          { snapshot: "before-delete" },
        );
        return ok({ removed });
      }

      case "links:refresh-icons": {
        const ids = requireStringArray(req.ids);
        const at = nowMs();
        let updated = 0;
        let skipped = 0;
        await mutateLibrary((lib) => {
          for (const id of new Set(ids)) {
            const hit = findLink(lib, id);
            if (!hit || !isRestorableUrl(hit.link.url)) {
              skipped += 1;
              continue;
            }
            hit.link.icon = null;
            hit.link.favicon_url = `${new URL(hit.link.url).origin}/favicon.ico?v=${at}`;
            updated += 1;
          }
        });
        return ok({ updated, skipped });
      }

      case "links:move": {
        const ids = requireStringArray(req.ids);
        assertMoveTarget(req.target);
        let moved = 0;
        await mutateLibrary((lib) => {
          for (const id of ids) {
            try {
              moveLink(lib, id, req.target);
              moved += 1;
            } catch {
              // Skip entries that disappeared since the page rendered.
            }
          }
        });
        return ok({ moved });
      }

      case "links:stash": {
        const ids = requireStringArray(req.ids);
        if (req.stashId !== null && typeof req.stashId !== "string") {
          throw new DataError("E_BAD_FILE");
        }
        if (req.categoryId !== undefined && typeof req.categoryId !== "string") {
          throw new DataError("E_BAD_FILE");
        }
        await mutateLibrary((lib) => {
          for (const id of ids) {
            if (req.categoryId) {
              const hit = findLink(lib, id);
              if (hit && hit.category.id !== req.categoryId) {
                moveLink(lib, id, { kind: "category", id: req.categoryId });
              }
            }
            assignStash(lib, id, req.stashId);
          }
        });
        return ok(null);
      }

      case "stash:delete": {
        const id = requireId(req.id);
        return ok(
          await mutateLibrary((lib) => deleteStash(lib, id), { snapshot: "before-delete" }),
        );
      }

      case "category:delete": {
        const id = requireId(req.id);
        return ok(
          await mutateLibrary((lib) => deleteCategory(lib, id), {
            snapshot: "before-delete",
          }),
        );
      }

      case "stash:open": {
        const stashId = requireId(req.id);
        const lib = await readLibrary();
        const hit = findStash(lib, stashId);
        if (!hit) throw new DataError("E_TARGET_GONE");
        const links: Array<{ id: string; url: string; title: string }> = [];
        const walk = (list: Library["categories"]): void => {
          for (const category of list) {
            for (const link of category.links) {
              if (link.stash_id === stashId) {
                links.push({ id: link.id, url: link.url, title: link.title });
              }
            }
            walk(category.categories);
          }
        };
        walk(lib.categories);
        const valid = links.filter((link) => isRestorableUrl(link.url));
        const opened = await restoreStash(valid.map(({ url, title }) => ({ url, title })));
        await recordOpensSafely(valid.map((link) => link.id));
        return ok({ opened });
      }

      case "link:move": {
        const id = requireId(req.id);
        assertMoveTarget(req.target);
        assertOptionalIndex(req.index);
        await mutateLibrary((lib) => moveLink(lib, id, req.target, req.index));
        return ok(null);
      }

      case "link:moveInStash": {
        const id = requireId(req.id);
        const categoryId = requireId(req.categoryId);
        const stashId = requireId(req.stashId);
        assertOptionalIndex(req.index);
        await mutateLibrary((lib) => moveLinkInStash(lib, id, categoryId, stashId, req.index));
        return ok(null);
      }

      case "link:update": {
        const id = requireId(req.id);
        if (typeof req.patch !== "object" || req.patch === null) {
          throw new DataError("E_BAD_FILE");
        }
        await mutateLibrary((lib) => updateLink(lib, id, req.patch));
        return ok(null);
      }

      case "link:star": {
        const id = requireId(req.id);
        if (typeof req.starred !== "boolean") throw new DataError("E_BAD_FILE");
        await mutateLibrary((lib) => setLinkStar(lib, id, req.starred));
        return ok(null);
      }

      case "link:stash": {
        const id = requireId(req.id);
        if (req.stashId !== null && typeof req.stashId !== "string") {
          throw new DataError("E_BAD_FILE");
        }
        await mutateLibrary((lib) => assignStash(lib, id, req.stashId));
        return ok(null);
      }

      case "stash:move": {
        const id = requireId(req.id);
        const targetCategoryId = requireId(req.targetCategoryId);
        await mutateLibrary((lib) => moveStash(lib, id, targetCategoryId));
        return ok(null);
      }

      case "stash:unstash": {
        const id = requireId(req.id);
        await mutateLibrary((lib) => unstash(lib, id));
        return ok(null);
      }

      case "category:move": {
        const id = requireId(req.id);
        assertMoveTarget(req.target);
        assertOptionalIndex(req.index);
        await mutateLibrary((lib) => moveCategory(lib, id, req.target, req.index));
        return ok(null);
      }

      case "category:create": {
        if (typeof req.name !== "string") throw new DataError("E_BAD_FILE");
        if (
          req.parentId !== undefined &&
          req.parentId !== null &&
          typeof req.parentId !== "string"
        ) {
          throw new DataError("E_BAD_FILE");
        }
        const created = await mutateLibrary((lib) => {
          const category = createCategory(req.name.trim() || t("libraryUntitled"));
          if (req.parentId) {
            const parent = findCategory(lib, req.parentId);
            if (!parent) throw new DataError("E_TARGET_GONE");
            if (parent.path.length >= MAX_IMPORT_DEPTH) {
              throw new MoveError("E_MOVE_INVALID");
            }
            parent.category.categories.push(category);
          } else {
            lib.categories.push(category);
          }
          return category;
        });
        return ok(created);
      }

      case "category:rename": {
        const id = requireId(req.id);
        if (typeof req.name !== "string") throw new DataError("E_BAD_FILE");
        await mutateLibrary((lib) => {
          const hit = findCategory(lib, id);
          if (!hit) throw new DataError("E_TARGET_GONE");
          if (hit.category.is_system) throw new DataError("E_MOVE_INVALID");
          hit.category.name = req.name.trim() || hit.category.name;
        });
        return ok(null);
      }

      case "stash:rename": {
        const id = requireId(req.id);
        if (typeof req.name !== "string") throw new DataError("E_BAD_FILE");
        await mutateLibrary((lib) => {
          const hit = findStash(lib, id);
          if (!hit) throw new DataError("E_TARGET_GONE");
          hit.stash.name = req.name.trim() || hit.stash.name;
        });
        return ok(null);
      }

      case "import:json": {
        // The UI checks this too, but the message itself is the trust boundary.
        if (typeof req.text !== "string" || utf8ByteLength(req.text) > MAX_IMPORT_BYTES) {
          throw new DataError("E_FILE_TOO_LARGE");
        }
        const summary = await mutateLibrary((lib) => importLibrary(lib, req.text, nowMs()), {
          snapshot: "before-import",
        });
        return ok(summary);
      }

      case "import:onetab": {
        if (!Array.isArray(req.stashes)) throw new DataError("E_BAD_FILE");
        if (oneTabImportNodeCount(req.stashes) > MAX_IMPORT_NODES) {
          throw new DataError("E_IMPORT_TOO_DEEP");
        }
        const skipped =
          typeof req.skipped === "number" && Number.isFinite(req.skipped) && req.skipped > 0
            ? Math.floor(req.skipped)
            : 0;
        const at = nowMs();
        const categoryName = t("oneTabCategoryName", [stampShort(at)]);
        const summary = await mutateLibrary(
          (lib) => importOneTabStashes(lib, req.stashes, at, categoryName),
          { snapshot: "before-import" },
        );
        return ok({ ...summary, skipped: summary.skipped + skipped });
      }

      case "import:onetab-text": {
        if (typeof req.text !== "string" || utf8ByteLength(req.text) > MAX_IMPORT_BYTES) {
          throw new DataError("E_FILE_TOO_LARGE");
        }
        const parsed = parseOneTabText(req.text, (index) => t("oneTabStashName", [String(index)]));
        if (parsed.total === 0) throw new DataError("E_IMPORT_EMPTY");
        const at = nowMs();
        const categoryName = t("oneTabCategoryName", [stampShort(at)]);
        const summary = await mutateLibrary(
          (lib) => importOneTabStashes(lib, parsed.stashes, at, categoryName),
          { snapshot: "before-import" },
        );
        return ok({ ...summary, skipped: summary.skipped + parsed.skipped });
      }

      case "import:bookmarks": {
        if (!Array.isArray(req.categories)) throw new DataError("E_BAD_FILE");
        const skipped =
          typeof req.skipped === "number" && Number.isFinite(req.skipped) && req.skipped > 0
            ? Math.floor(req.skipped)
            : 0;
        const envelope = {
          app: "TabDrawer",
          schemaVersion: SCHEMA_VERSION,
          categories: req.categories,
          stashes: [],
        };
        const summary = await mutateLibrary((lib) => importLibraryValue(lib, envelope, nowMs()), {
          snapshot: "before-import",
        });
        return ok({ ...summary, skipped: summary.skipped + skipped });
      }

      case "backup:list": {
        await checkInterval();
        await syncBackupAlarm();
        return ok(await listSnapshots());
      }

      case "backup:create": {
        await runInQueue(async () => {
          const lib = await readLibrary();
          await maybeIntervalSnapshot(lib);
          await captureSnapshotSafely(lib, "manual");
        });
        await syncBackupAlarm();
        return ok(await listSnapshots());
      }

      case "backup:export": {
        if (typeof req.id !== "string" || !req.id) throw new DataError("E_BAD_FILE");
        return ok(await exportSnapshotText(req.id));
      }

      case "backup:delete": {
        if (typeof req.id !== "string" || !req.id) throw new DataError("E_BAD_FILE");
        await runInQueue(() => deleteSnapshot(req.id));
        return ok(await listSnapshots());
      }

      case "quarantine:clear": {
        await mutateLibrary(
          (lib) => {
            lib.quarantine = [];
          },
          { snapshot: "before-delete" },
        );
        return ok(null);
      }

      case "backup:restore": {
        if (typeof req.id !== "string" || !req.id) throw new DataError("E_BAD_FILE");
        await runInQueue(async () => {
          const lib = await readLibrary();
          await restoreBackupSnapshot(lib, req.id);
          await writeLibrary(lib);
        });
        await syncBackupAlarm();
        return ok(await listSnapshots());
      }

      case "settings:get": {
        await revisionBumpQueue;
        const revision = (await getRevisions()).settings;
        const settings = await readSettings();
        return { ok: true, data: settings, revision };
      }

      case "settings:set": {
        assertRecord(req.settings);
        const settings = await runInQueue(() => writeSettings(req.settings));
        applyLanguage(settings);
        languageReady = Promise.resolve();
        await createContextMenus();
        // Changing the interval (or any setting) is a lazy trigger for a due
        // interval backup, so enabling daily backups does not wait for a write.
        await checkInterval();
        await syncBackupAlarm();
        return ok(settings);
      }
    }
  } catch (error) {
    return fail(error);
  }
}

async function handle(req: Req): Promise<Res<unknown>> {
  const failuresBefore = snapshotFailures();
  const res = await dispatch(req);
  if (res.ok && snapshotFailures() > failuresBefore) {
    return { ...res, warning: "E_BACKUP_FAILED" };
  }
  return res;
}

let revisionBumpQueue: Promise<void> = Promise.resolve();

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  // Background writes persist data and their revision atomically; only count
  // external storage edits that did not include the revision key.
  if (changes[REVISIONS_KEY]) return;
  const libraryChanged = changes[STORAGE_KEY] !== undefined;
  const settingsChanged = changes[SETTINGS_KEY] !== undefined;
  if (!libraryChanged && !settingsChanged) return;
  revisionBumpQueue = revisionBumpQueue
    .then(async () => {
      await bumpRevisions({
        library: libraryChanged ? 1 : 0,
        settings: settingsChanged ? 1 : 0,
      });
    })
    .catch(() => undefined);
});

browser.runtime.onMessage.addListener((message: unknown, sender: { id?: string }) => {
  if (sender.id !== browser.runtime.id) return Promise.resolve(fail(new DataError("E_BAD_FILE")));
  if (
    typeof message !== "object" ||
    message === null ||
    typeof (message as { type?: unknown }).type !== "string"
  ) {
    return Promise.resolve(fail(new DataError("E_BAD_FILE")));
  }
  return handle(message as Req);
});

browser.action.onClicked.addListener(() => {
  void (async () => {
    const settings = await readSettings();
    await stashTabs(settings.leftClickAction);
  })().catch(() => flashBadge("!", t("badgeFailed"), 3000));
});

browser.runtime.onInstalled.addListener(async (details) => {
  try {
    await ensureLanguage();
    await createContextMenus();
  } catch {
    // Context menu is optional.
  }
  try {
    await checkInterval();
    await syncBackupAlarm();
  } catch {
    // Backup scheduling must not block installation.
  }
  if (details.reason === "install") await openLibrary();
});

browser.runtime.onStartup.addListener(() => {
  void ensureLanguage()
    .then(async () => {
      // Menus must be rebuilt even when the library read fails (corrupt data
      // must not leave a stale right-click entry from before a crash).
      await createContextMenus();
      // Lazy interval backups are also due at browser startup even when the
      // user never mutates the library.
      await checkInterval();
      await syncBackupAlarm();
    })
    .catch(() => undefined);
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== BACKUP_ALARM_NAME) return;
  void ensureLanguage()
    .then(async () => {
      await checkInterval();
      await syncBackupAlarm();
    })
    .catch(() => undefined);
});

browser.contextMenus.onClicked.addListener((info) => {
  void (async () => {
    await ensureLanguage();
    if (info.menuItemId === "open-library") {
      await openLibrary();
      return;
    }
    if (info.menuItemId === "stash-all") await stashTabs("all");
    if (info.menuItemId === "stash-current") await stashTabs("current");
  })().catch(() => flashBadge("!", t("badgeFailed"), 3000));
});

browser.commands.onCommand.addListener((command) => {
  if (command === "open-library") void openLibrary();
});

export { handle, stashTabs, openLink };
