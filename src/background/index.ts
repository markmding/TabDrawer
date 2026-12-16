import {
  DataError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_NODES,
  createCategory,
  createGroup,
  createPage,
  nowMs,
  type Library,
} from "../core/model";
import { stampDateTime, stampShort } from "../core/datetime";
import {
  MoveError,
  deleteCategory,
  deleteGroup,
  deletePage,
  emptyTrash,
  findCategory,
  findGroup,
  moveCategory,
  moveGroup,
  movePage,
  purgeTrash,
  restoreTrashEntry,
  systemCategory,
} from "../core/library";
import { importLibrary } from "../core/export";
import { importOneTabGroups } from "../core/onetab";
import { captureSnapshotSafely, listSnapshots, restoreFromSnapshot } from "../platform/backup";
import { browser } from "../platform/browser";
import { readSettings, writeSettings } from "../platform/settings";
import { mutateLibrary, readLibrary, runInQueue, writeLibrary } from "../platform/storage";
import {
  captureActiveTab,
  captureWindowTabs,
  closeTabs,
  openLibrary,
  openPage,
  restoreGroup,
} from "../platform/tabs";
import { resolveLanguage, setLanguage, t } from "../shared/i18n";
import type { CaptureResult, CaptureScope, Req, Res, Settings } from "../shared/messages";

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

async function captureTabs(scope: CaptureScope = "all"): Promise<CaptureResult> {
  await ensureLanguage();
  const capture = scope === "current" ? await captureActiveTab() : await captureWindowTabs();
  if (capture.pages.length === 0) {
    await flashBadge("", t("badgeNoTabs"));
    return { captured: 0, skipped: capture.skipped };
  }

  const stampValue = stampDateTime(nowMs());
  const groupName = t("groupCaptureName", [stampValue]);
  const settings = await readSettings();
  applyLanguage(settings);

  const capturedPages = capture.pages.map((page) => createPage(page));
  await mutateLibrary((lib) => {
    const system = systemCategory(lib);
    if (settings.captureAsBatch) {
      system.groups.unshift(createGroup(groupName, capturedPages));
    } else {
      system.pages.unshift(...capturedPages);
    }
  });

  if (settings.closeAfterCapture) {
    await closeTabs(capture.windowId, capture.tabIds);
  }

  const n = capture.pages.length;
  const title = capture.skipped
    ? t("badgeCapturedSkipped", [String(n), String(capture.skipped)])
    : t("badgeCaptured", [String(n)]);
  await flashBadge(`+${n}`, title);
  return { captured: n, skipped: capture.skipped };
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
  if (settings.menuCaptureAll) items.push(["capture-all", t("contextCaptureAll")]);
  if (settings.menuCaptureCurrent) items.push(["capture-current", t("contextCaptureCurrent")]);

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

async function handle(req: Req): Promise<Res<unknown>> {
  try {
    await ensureLanguage();
    switch (req.type) {
      case "library:get":
        return ok(await loadLibrary());

      case "capture":
        return ok(await captureTabs("all"));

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

      case "page:delete":
        return ok(
          await mutateLibrary((lib) => deletePage(lib, req.id), { snapshot: "before-delete" }),
        );

      case "pages:delete": {
        const ids = Array.isArray(req.ids) ? req.ids : [];
        let removed = 0;
        await mutateLibrary(
          (lib) => {
            for (const id of ids) {
              try {
                deletePage(lib, id);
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

      case "pages:move": {
        const ids = Array.isArray(req.ids) ? req.ids : [];
        let moved = 0;
        await mutateLibrary((lib) => {
          for (const id of ids) {
            try {
              movePage(lib, id, req.target);
              moved += 1;
            } catch {
              // Skip entries that disappeared since the page rendered.
            }
          }
        });
        return ok({ moved });
      }

      case "group:delete":
        return ok(
          await mutateLibrary((lib) => deleteGroup(lib, req.id), { snapshot: "before-delete" }),
        );

      case "category:delete":
        return ok(
          await mutateLibrary((lib) => deleteCategory(lib, req.id), {
            snapshot: "before-delete",
          }),
        );

      case "group:restore": {
        const hit = findGroup(await readLibrary(), req.id);
        if (!hit) throw new DataError("E_TARGET_GONE");
        const opened = await restoreGroup(hit.group.pages);
        return ok({ opened });
      }

      case "page:move": {
        await mutateLibrary((lib) => movePage(lib, req.id, req.target, req.index));
        return ok(null);
      }

      case "group:move": {
        await mutateLibrary((lib) => moveGroup(lib, req.id, req.targetCategoryId, req.index));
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

      case "group:rename": {
        await mutateLibrary((lib) => {
          const hit = findGroup(lib, req.id);
          if (!hit) throw new DataError("E_TARGET_GONE");
          hit.group.name = req.name.trim() || hit.group.name;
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
        if (!Array.isArray(req.groups)) throw new DataError("E_BAD_FILE");
        if (req.groups.length > MAX_IMPORT_NODES) throw new DataError("E_IMPORT_TOO_DEEP");
        const at = nowMs();
        const categoryName = t("oneTabCategoryName", [stampShort(at)]);
        const summary = await mutateLibrary(
          (lib) => importOneTabGroups(lib, req.groups, at, categoryName),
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

      case "backup:restore": {
        if (typeof req.id !== "string" || !req.id) throw new DataError("E_BAD_FILE");
        await runInQueue(async () => {
          const lib = await readLibrary();
          // Restoring is itself destructive: keep the pre-restore state too.
          await captureSnapshotSafely(lib, "before-restore");
          await restoreFromSnapshot(lib, req.id);
          await writeLibrary(lib);
        });
        return ok(await listSnapshots());
      }

      case "settings:get":
        return ok(await readSettings());

      case "settings:set": {
        const settings = await writeSettings(req.settings);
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

browser.runtime.onMessage.addListener((message: unknown) => handle(message as Req));

browser.action.onClicked.addListener(() => {
  void (async () => {
    const settings = await readSettings();
    await captureTabs(settings.leftClickAction);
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
    .then(() => loadLibrary())
    .catch(() => undefined);
});

browser.contextMenus.onClicked.addListener((info) => {
  void (async () => {
    await ensureLanguage();
    if (info.menuItemId === "open-library") {
      await openLibrary();
      return;
    }
    if (info.menuItemId === "capture-all") await captureTabs("all");
    if (info.menuItemId === "capture-current") await captureTabs("current");
  })().catch(() => flashBadge("!", t("badgeFailed"), 3000));
});

browser.commands.onCommand.addListener((command) => {
  if (command === "open-library") void openLibrary();
});

export { handle, captureTabs, openPage };
