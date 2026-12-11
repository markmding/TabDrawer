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
  captureWindowTabs,
  closeTabs,
  openLibrary,
  openPage,
  restoreGroup,
} from "../platform/tabs";
import type { CaptureResult, Req, Res, Settings } from "../shared/messages";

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

async function captureCurrentWindow(): Promise<CaptureResult> {
  const capture = await captureWindowTabs();
  if (capture.pages.length === 0) {
    await flashBadge("", browser.i18n.getMessage("badgeNoTabs") || "No tabs to stash");
    return { captured: 0, skipped: capture.skipped };
  }

  const stampValue = stamp(nowMs());
  const groupName =
    browser.i18n.getMessage("groupCaptureName", [stampValue]) || `Stashed ${stampValue}`;
  await mutateLibrary((lib) => {
    const system = systemCategory(lib);
    system.groups.unshift(
      createGroup(
        groupName,
        capture.pages.map((page) => createPage(page)),
      ),
    );
  });

  const settings = await readSettings();
  if (settings.closeAfterCapture) {
    await closeTabs(capture.windowId, capture.tabIds);
  }

  const n = capture.pages.length;
  const title = capture.skipped
    ? browser.i18n.getMessage("badgeCapturedSkipped", [String(n), String(capture.skipped)]) ||
      `Stashed ${n}, skipped ${capture.skipped} internal pages`
    : browser.i18n.getMessage("badgeCaptured", [String(n)]) || `Stashed ${n} tabs`;
  await flashBadge(`+${n}`, title);
  return { captured: n, skipped: capture.skipped };
}

async function handle(req: Req): Promise<Res<unknown>> {
  try {
    switch (req.type) {
      case "library:get":
        return ok(await loadLibrary());

      case "capture":
        return ok(await captureCurrentWindow());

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
          const category = createCategory(req.name.trim() || "未命名");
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
        const suffix = browser.i18n.getMessage("importSuffix", [shortStamp(Date.now())]) || "";
        const summary = await mutateLibrary((lib) => importLibrary(lib, req.text, nowMs(), suffix));
        return ok(summary);
      }

      case "import:onetab": {
        if (!Array.isArray(req.groups)) throw new DataError("E_BAD_FILE");
        const at = nowMs();
        const categoryName =
          browser.i18n.getMessage("oneTabCategoryName", [shortStamp(at)]) ||
          `Imported ${shortStamp(at)}`;
        const summary = await mutateLibrary((lib) =>
          importOneTabGroups(lib, req.groups, at, categoryName),
        );
        return ok({ ...summary, skipped: summary.skipped + (req.skipped ?? 0) });
      }

      case "settings:get":
        return ok(await readSettings());

      case "settings:set": {
        const settings: Settings = { closeAfterCapture: req.settings.closeAfterCapture !== false };
        await writeSettings(settings);
        return ok(settings);
      }
    }
  } catch (error) {
    return fail(error);
  }
}

browser.runtime.onMessage.addListener((message: unknown) => handle(message as Req));

browser.action.onClicked.addListener(() => {
  void captureCurrentWindow().catch(() =>
    flashBadge("!", browser.i18n.getMessage("badgeFailed") || "Stash failed", 3000),
  );
});

browser.runtime.onInstalled.addListener(async (details) => {
  try {
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({
      id: "open-library",
      title: browser.i18n.getMessage("contextOpenLibrary") || "Open tab library",
      contexts: ["action"],
    });
  } catch {
    // Context menu is optional.
  }
  if (details.reason === "install") await openLibrary();
});

browser.runtime.onStartup.addListener(() => {
  void loadLibrary().catch(() => undefined);
});

browser.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "open-library") void openLibrary();
});

browser.commands.onCommand.addListener((command) => {
  if (command === "open-library") void openLibrary();
});

export { handle, captureCurrentWindow, openPage };
