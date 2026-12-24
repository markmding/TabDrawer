import type { ImportSummary } from "../../core/export";
import { DataError, MAX_IMPORT_BYTES, utf8ByteLength } from "../../core/model";
import type { OneTabImportSummary } from "../../core/onetab";
import { parseOneTabHtml } from "../../platform/onetab-html";
import { parseBookmarksHtml } from "../../platform/bookmarks-html";
import type { Res } from "../../shared/messages";
import { errorText, t } from "../shared/i18n";
import { openSummary } from "./dialogs";
import {
  fileInput,
  ioMenu,
  ioMenuList,
  pasteCancel,
  pasteDialog,
  pasteInput,
  pasteRun,
} from "./dom";
import { state } from "./state";
import { refresh, send, showBanner } from "./sync";

export function setIoMenu(open: boolean, focusFirst = false): void {
  ioMenuList.hidden = !open;
  ioMenu.setAttribute("aria-expanded", String(open));
  if (open && focusFirst) {
    ioMenuList.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }
}

export function closeIoMenu(): void {
  if (!ioMenuList.hidden) setIoMenu(false);
}

ioMenu.addEventListener("click", (event) => {
  event.stopPropagation();
  setIoMenu(ioMenuList.hasAttribute("hidden"));
});
ioMenuList.addEventListener("click", () => setIoMenu(false));

function importFailed(code: string): void {
  showBanner(t("libraryImportFailed", [errorText(code)]), true);
}

/**
 * Shared by the file picker and the paste dialog: one parsing pipeline, one
 * summary dialog, one set of limits.
 */
async function importText(text: string, fileName: string): Promise<void> {
  if (utf8ByteLength(text) > MAX_IMPORT_BYTES) {
    importFailed("E_FILE_TOO_LARGE");
    return;
  }

  const isJson = fileName.endsWith(".json") || text.trimStart().startsWith("{");
  const isBookmarks =
    !isJson && (/<!DOCTYPE NETSCAPE-Bookmark-file-1>/i.test(text) || /<dt[^>]*>\s*<h3/i.test(text));

  let response: Res<unknown>;
  let oneTab = false;

  try {
    if (isJson) {
      response = await send({ type: "import:json", text });
    } else if (isBookmarks) {
      const parsed = parseBookmarksHtml(text);
      if (parsed.links === 0) {
        await refresh(false);
        importFailed("E_IMPORT_EMPTY");
        return;
      }
      response = await send({
        type: "import:bookmarks",
        categories: parsed.categories,
        skipped: parsed.skipped,
      });
    } else {
      const nameFor = (index: number) => t("oneTabStashName", [String(index)]);
      // Do not trust the file extension: plain-text OneTab lists are often
      // saved as .html and need the line-based parser instead.
      const looksHtml =
        /<a\b/i.test(text) ||
        /<(?:!doctype|html|body|div|table|ul|ol|section|article)\b/i.test(text);
      oneTab = true;
      if (looksHtml) {
        const parsed = parseOneTabHtml(text, nameFor);
        if (parsed.total === 0) {
          await refresh(false);
          importFailed("E_IMPORT_EMPTY");
          return;
        }
        response = await send({
          type: "import:onetab",
          stashes: parsed.stashes,
          skipped: parsed.skipped,
        });
      } else {
        // Parse OneTab text in the background: large pastes never block the UI
        // thread and the request stays a single string across the boundary.
        response = await send({ type: "import:onetab-text", text });
      }
    }
  } catch (error) {
    await refresh(false);
    importFailed(error instanceof DataError ? error.code : "E_BAD_FILE");
    return;
  }

  await refresh(false);
  if (!response.ok) {
    importFailed(response.code);
    return;
  }

  if (!oneTab) {
    const summary = response.data as ImportSummary;
    openSummary(
      t("importSummaryTitle"),
      t("libraryImportSummary", [
        String(summary.categories),
        String(summary.stashes),
        String(summary.links),
        String(summary.skipped),
      ]),
    );
    return;
  }

  const summary = response.data as OneTabImportSummary;
  openSummary(
    t("importSummaryTitle"),
    summary.skipped > 0
      ? t("libraryOneTabSkipped", [
          String(summary.stashes),
          String(summary.links),
          String(summary.skipped),
        ])
      : t("libraryOneTabDone", [String(summary.stashes), String(summary.links)]),
  );
}

fileInput.addEventListener("change", () => {
  if (state.readonly) return;
  const file = fileInput.files?.[0];
  if (!file) return;
  void (async () => {
    fileInput.value = "";
    if (file.size > MAX_IMPORT_BYTES) {
      importFailed("E_FILE_TOO_LARGE");
      return;
    }
    await importText(await file.text(), file.name.toLowerCase());
  })();
});

/**
 * Clipboard import without the `clipboardRead` permission: the user pastes into
 * the textarea themselves, so no clipboard access is ever requested.
 */
export function openPasteImport(): void {
  pasteInput.value = "";
  pasteDialog.showModal();
  pasteInput.focus();
}

pasteCancel.addEventListener("click", () => pasteDialog.close());

pasteRun.addEventListener("click", () => {
  const text = pasteInput.value;
  if (!text.trim()) {
    pasteInput.focus();
    return;
  }
  pasteDialog.close();
  void importText(text, "");
});

pasteDialog.addEventListener("close", () => {
  pasteInput.value = "";
});
