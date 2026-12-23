import {
  DataError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_NODES,
  createCategory,
  createLink,
  createStash,
  nowMs,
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
import { importLibrary } from "../core/export";
import { importOneTabStashes, oneTabImportNodeCount } from "../core/onetab";
import { cleanupDuplicateLinks } from "../core/duplicates";
import {
  captureSnapshotSafely,
  deleteSnapshot,
  exportSnapshotText,
  listSnapshots,
  restoreBackupSnapshot,
  snapshotFailures,
} from "../platform/backup";
import { browser } from "../platform/browser";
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
    await closeTabs(stashed.windowId, stashed.tabIds);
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
      case "library:get":
        return ok(await loadLibrary());

      case "link:open": {
        const lib = await readLibrary();
        const hit = findLink(lib, req.id);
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
        const lib = await loadLibrary();
        return ok(lib.trash);
      }

      case "trash:restore": {
        const entry = await mutateLibrary((lib) => restoreTrashEntry(lib, req.id));
        return ok(entry);
      }

      case "trash:empty": {
        const removed = await mutateLibrary((lib) => emptyTrash(lib), {
          snapshot: "before-empty-trash",
        });
        return ok({ removed });
      }

      case "link:delete":
        return ok(
          await mutateLibrary((lib) => deleteLink(lib, req.id), { snapshot: "before-delete" }),
        );

      case "links:delete": {
        const ids = Array.isArray(req.ids) ? req.ids : [];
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
        const at = nowMs();
        let updated = 0;
        let skipped = 0;
        await mutateLibrary((lib) => {
          for (const id of new Set(req.ids)) {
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
        const ids = Array.isArray(req.ids) ? req.ids : [];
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
        await mutateLibrary((lib) => {
          for (const id of req.ids) {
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

      case "stash:delete":
        return ok(
          await mutateLibrary((lib) => deleteStash(lib, req.id), { snapshot: "before-delete" }),
        );

      case "category:delete":
        return ok(
          await mutateLibrary((lib) => deleteCategory(lib, req.id), {
            snapshot: "before-delete",
          }),
        );

      case "stash:open": {
        const lib = await readLibrary();
        const hit = findStash(lib, req.id);
        if (!hit) throw new DataError("E_TARGET_GONE");
        const links: Array<{ id: string; url: string; title: string }> = [];
        const walk = (list: Library["categories"]): void => {
          for (const category of list) {
            for (const link of category.links) {
              if (link.stash_id === req.id) {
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
        await mutateLibrary((lib) => moveLink(lib, req.id, req.target, req.index));
        return ok(null);
      }

      case "link:moveInStash": {
        await mutateLibrary((lib) =>
          moveLinkInStash(lib, req.id, req.categoryId, req.stashId, req.index),
        );
        return ok(null);
      }

      case "link:update": {
        await mutateLibrary((lib) => updateLink(lib, req.id, req.patch));
        return ok(null);
      }

      case "link:star": {
        await mutateLibrary((lib) => setLinkStar(lib, req.id, req.starred));
        return ok(null);
      }

      case "link:stash": {
        await mutateLibrary((lib) => assignStash(lib, req.id, req.stashId));
        return ok(null);
      }

      case "stash:move": {
        await mutateLibrary((lib) => moveStash(lib, req.id, req.targetCategoryId));
        return ok(null);
      }

      case "stash:unstash": {
        await mutateLibrary((lib) => unstash(lib, req.id));
        return ok(null);
      }

      case "category:move": {
        await mutateLibrary((lib) => moveCategory(lib, req.id, req.target, req.index));
        return ok(null);
      }

      case "category:create": {
        const created = await mutateLibrary((lib) => {
          const category = createCategory(req.name.trim() || t("libraryUntitled"));
          if (req.parentId) {
            const parent = findCategory(lib, req.parentId);
            if (!parent) throw new DataError("E_TARGET_GONE");
            parent.category.categories.push(category);
          } else {
            lib.categories.push(category);
          }
          return category;
        });
        return ok(created);
      }

      case "category:rename": {
        await mutateLibrary((lib) => {
          const hit = findCategory(lib, req.id);
          if (!hit) throw new DataError("E_TARGET_GONE");
          if (hit.category.is_system) throw new DataError("E_MOVE_INVALID");
          hit.category.name = req.name.trim() || hit.category.name;
        });
        return ok(null);
      }

      case "stash:rename": {
        await mutateLibrary((lib) => {
          const hit = findStash(lib, req.id);
          if (!hit) throw new DataError("E_TARGET_GONE");
          hit.stash.name = req.name.trim() || hit.stash.name;
        });
        return ok(null);
      }

      case "import:json": {
        // The UI checks this too, but the message itself is the trust boundary.
        if (typeof req.text !== "string" || req.text.length > MAX_IMPORT_BYTES) {
          throw new DataError("E_FILE_TOO_LARGE");
        }
        const suffix = t("importSuffix", [stampShort(Date.now())]);
        const summary = await mutateLibrary(
          (lib) => importLibrary(lib, req.text, nowMs(), suffix),
          {
            snapshot: "before-import",
          },
        );
        return ok(summary);
      }

      case "import:onetab": {
        if (!Array.isArray(req.stashes)) throw new DataError("E_BAD_FILE");
        if (oneTabImportNodeCount(req.stashes) > MAX_IMPORT_NODES) {
          throw new DataError("E_IMPORT_TOO_DEEP");
        }
        const at = nowMs();
        const categoryName = t("oneTabCategoryName", [stampShort(at)]);
        const summary = await mutateLibrary(
          (lib) => importOneTabStashes(lib, req.stashes, at, categoryName),
          { snapshot: "before-import" },
        );
        return ok({ ...summary, skipped: summary.skipped + (req.skipped ?? 0) });
      }

      case "backup:list":
        return ok(await listSnapshots());

      case "backup:create": {
        await runInQueue(async () => {
          const lib = await readLibrary();
          await captureSnapshotSafely(lib, "manual");
        });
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
        return ok(await listSnapshots());
      }

      case "settings:get":
        return ok(await readSettings());

      case "settings:set": {
        const settings = await runInQueue(() => writeSettings(req.settings));
        applyLanguage(settings);
        languageReady = Promise.resolve();
        await createContextMenus();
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

browser.runtime.onMessage.addListener((message: unknown) => handle(message as Req));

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
  if (details.reason === "install") await openLibrary();
});

browser.runtime.onStartup.addListener(() => {
  void ensureLanguage()
    .then(async () => {
      // Menus must be rebuilt even when the library read fails (corrupt data
      // must not leave a stale right-click entry from before a crash).
      await createContextMenus();
      await loadLibrary();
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
