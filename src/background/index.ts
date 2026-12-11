import {
  DataError,
  createCategory,
  createGroup,
  createPage,
  nowMs,
  type Library,
} from "../core/model";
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
import { browser } from "../platform/browser";
import { readSettings, writeSettings } from "../platform/settings";
import { mutateLibrary, readLibrary } from "../platform/storage";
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

function stamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function shortStamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1}-${date.getDate()} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

async function flashBadge(text: string, title: string, ms = 2000): Promise<void> {
  try {
    await browser.action.setBadgeBackgroundColor({ color: "#2563eb" });
    await browser.action.setBadgeText({ text });
    await browser.action.setTitle({ title });
  } catch {
    // Badge is visual feedback only.
  }
  setTimeout(() => {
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

  const stampValue = stamp(nowMs());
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

async function createContextMenus(): Promise<void> {
  await browser.contextMenus.removeAll();
  const settings = await readSettings();
  applyLanguage(settings);

  browser.contextMenus.create({
    id: "open-library",
    title: t("contextOpenLibrary"),
    contexts: ["action"],
  });
  if (settings.menuCaptureAll) {
    browser.contextMenus.create({
      id: "capture-all",
      title: t("contextCaptureAll"),
      contexts: ["action"],
    });
  }
  if (settings.menuCaptureCurrent) {
    browser.contextMenus.create({
      id: "capture-current",
      title: t("contextCaptureCurrent"),
      contexts: ["action"],
    });
  }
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
        const removed = await mutateLibrary((lib) => emptyTrash(lib));
        return ok({ removed });
      }

      case "page:delete":
        return ok(await mutateLibrary((lib) => deletePage(lib, req.id)));

      case "pages:delete": {
        const ids = Array.isArray(req.ids) ? req.ids : [];
        let removed = 0;
        await mutateLibrary((lib) => {
          for (const id of ids) {
            try {
              deletePage(lib, id);
              removed += 1;
            } catch {
              // Skip entries that disappeared since the page rendered.
            }
          }
        });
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
        return ok(await mutateLibrary((lib) => deleteGroup(lib, req.id)));

      case "category:delete":
        return ok(await mutateLibrary((lib) => deleteCategory(lib, req.id)));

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
        const suffix = t("importSuffix", [shortStamp(Date.now())]);
        const summary = await mutateLibrary((lib) => importLibrary(lib, req.text, nowMs(), suffix));
        return ok(summary);
      }

      case "import:onetab": {
        if (!Array.isArray(req.groups)) throw new DataError("E_BAD_FILE");
        const at = nowMs();
        const categoryName = t("oneTabCategoryName", [shortStamp(at)]);
        const summary = await mutateLibrary((lib) =>
          importOneTabGroups(lib, req.groups, at, categoryName),
        );
        return ok({ ...summary, skipped: summary.skipped + (req.skipped ?? 0) });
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
