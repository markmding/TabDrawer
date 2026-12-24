import "./style.css";
import { browser, SETTINGS_KEY, STORAGE_KEY } from "../../platform/browser";
import { searchLinks } from "../../core/search";
import { getLanguage, htmlLanguageTag, resolveLanguage, setLanguage } from "../../shared/i18n";
import type { Res, Settings } from "../../shared/messages";
import { mountBrand } from "../shared/brand";
import { t } from "../shared/i18n";
import { applyTheme } from "../shared/theme";
import { handleChange, handleClick } from "./actions";
import { anyDialogOpen } from "./dialogs";
// Side-effect import: drag.ts registers the document-level drag listeners.
import "./drag";
import {
  brand,
  confirmCancel,
  exportBtn,
  exportFlatBtn,
  importBtn,
  importPaste,
  ioMenu,
  ioMenuList,
  pasteCancel,
  pasteHint,
  pasteInput,
  pasteLabel,
  pasteRun,
  pasteTitle,
  promptCancel,
  promptOk,
  search,
  selectAllLinks,
  selectionClear,
  selectionDelete,
  selectionEdit,
  selectionMove,
  selectionRefreshIcons,
  selectionStash,
  settingsLink,
  summaryClose,
  tree,
} from "./dom";
import { handleContextMenu, closeContextMenu } from "./context";
import { openEditLink } from "./edit";
import { icon, type IconName } from "../shared/icons";
import { setIoMenu } from "./io";
import { renderContent } from "./render";
import { clearSelection, selectAllVisible, updateSelectionBar } from "./selection";
import { state } from "./state";
import { openLinkById, refresh, render, send } from "./sync";
import { resetTop10Stats } from "./top10";

let searchTimer: number | undefined;

function applyStaticText(): void {
  document.documentElement.lang = htmlLanguageTag(getLanguage());
  document.title = t("libraryTitle");
  search.placeholder = t("commonSearchPlaceholder");
  search.setAttribute("aria-label", t("commonSearchPlaceholder"));
  tree.setAttribute("aria-label", t("libraryCategories"));
  ioMenu.textContent = t("commonImportExport");
  importBtn.textContent = t("commonImport");
  importBtn.title = t("libraryImportHint");
  importPaste.textContent = t("commonImportPaste");
  importPaste.title = t("commonImportPasteHint");
  exportBtn.textContent = t("commonExport");
  exportBtn.title = t("libraryExportHint");
  exportFlatBtn.textContent = t("commonExportFlat");
  exportFlatBtn.title = t("commonExportFlatHint");
  exportFlatBtn.setAttribute("aria-label", t("commonExportFlatHint"));
  settingsLink.textContent = t("commonSettings");
  confirmCancel.textContent = t("commonCancel");
  summaryClose.textContent = t("commonClose");
  promptCancel.textContent = t("commonCancel");
  promptOk.textContent = t("commonConfirm");
  pasteTitle.textContent = t("pasteDialogTitle");
  pasteHint.textContent = t("pasteDialogHint");
  pasteLabel.textContent = t("pasteDialogLabel");
  pasteInput.placeholder = t("pasteDialogPlaceholder");
  pasteCancel.textContent = t("commonCancel");
  pasteRun.textContent = t("commonImportNow");
  selectAllLinks.setAttribute("aria-label", t("selectionSelectAll"));
  brand.setAttribute("aria-label", "TabDrawer");
  setIconButton(selectionStash, t("commonAddToStash"), "stack");
  setIconButton(selectionEdit, t("commonEdit"), "pencil");
  setIconButton(selectionRefreshIcons, t("libraryRefreshIcons"), "rotate");
  setIconButton(selectionMove, t("commonMove"), "move");
  setIconButton(selectionDelete, t("commonDelete"), "trash");
  setIconButton(selectionClear, t("selectionClear"), "x");
}

function setIconButton(button: HTMLButtonElement, label: string, name: IconName): void {
  button.replaceChildren(icon(name));
  button.title = label;
  button.setAttribute("aria-label", label);
}

document.addEventListener("click", handleClick);
document.addEventListener("change", handleChange);
document.addEventListener("contextmenu", handleContextMenu);

search.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    state.query = search.value;
    clearSelection();
    renderContent();
  }, 150);
});

search.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    const lib = state.lib;
    if (!lib) return;
    const hit = searchLinks(lib, search.value)[0];
    if (hit) void openLinkById(hit.link.id);
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    clearSearch();
  }
});

function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.tagName === "SELECT" ||
    element.isContentEditable
  );
}

function clearSearch(blur = true): void {
  window.clearTimeout(searchTimer);
  searchTimer = undefined;
  state.query = "";
  search.value = "";
  if (blur) search.blur();
  clearSelection();
  renderContent();
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !ioMenuList.hidden) {
    event.preventDefault();
    setIoMenu(false);
    ioMenu.focus();
    return;
  }
  const targetElement = event.target as HTMLElement | null;
  const textEditing = isEditable(event.target) && !targetElement?.matches('input[type="checkbox"]');
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === "a" &&
    !textEditing &&
    !anyDialogOpen()
  ) {
    event.preventDefault();
    selectAllVisible();
    renderContent();
    return;
  }
  if (event.key === "/" && !isEditable(event.target) && !anyDialogOpen()) {
    event.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (event.key === "Escape" && !anyDialogOpen()) {
    closeContextMenu();
    if (state.selectedLinks.size > 0) {
      event.preventDefault();
      clearSelection();
      renderContent();
      return;
    }
    if (document.activeElement === search) {
      event.preventDefault();
      clearSearch();
    }
  }
  if (event.key === "F2" && !isEditable(event.target) && !anyDialogOpen()) {
    if (state.selectedLinks.size === 1) {
      event.preventDefault();
      openEditLink([...state.selectedLinks][0]!);
    }
  }
});

let settingsRequest = 0;
let booted = false;

async function reloadSettings(): Promise<void> {
  const request = ++settingsRequest;
  const res: Res<Settings> = await send<Settings>({ type: "settings:get" });
  // A slow reply must never overwrite the state from a newer read.
  if (request !== settingsRequest || !res.ok) return;
  const next = res.data;
  if (typeof res.revision === "number") state.seenSettingsRevision = res.revision;
  const languageChanged = next.language !== state.settings.language;
  const top10Changed = next.showTop10 !== state.settings.showTop10;
  state.settings = next;
  applyTheme(next.theme);
  if (languageChanged) location.reload();
  if (top10Changed) resetTop10Stats();
  // Render even when the diff says nothing changed: the cached state may
  // already match storage while an old TOP block is still on screen.
  render();
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[STORAGE_KEY]) void refresh(false);
  if (changes[SETTINGS_KEY]) void reloadSettings();
});

async function reloadActivePage(): Promise<void> {
  if (!booted) return;
  // Compare persisted revision counters instead of re-reading and re-rendering
  // the whole library on every focus/visibility change.
  const res = await send<{ library: number; settings: number }>({ type: "state:version" });
  if (!res.ok) return;
  const libraryStale =
    state.seenLibraryRevision === null || state.seenLibraryRevision !== res.data.library;
  const settingsStale =
    state.seenSettingsRevision === null || state.seenSettingsRevision !== res.data.settings;
  if (!libraryStale && !settingsStale) return;
  if (settingsStale) await reloadSettings();
  if (libraryStale) await refresh(false);
}

// A page restored from the back-forward cache (or resumed after being frozen)
// may have missed storage events sent while it was away. Re-read settings and
// the library when it becomes active again so a disabled TOP category and old
// content cannot remain on screen. The normal storage listener still handles
// every live change.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void reloadActivePage();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void reloadActivePage();
});
// Regaining focus also resumes a page that may have missed storage events
// (for example after back-forward cache restore).
window.addEventListener("focus", () => void reloadActivePage());

async function boot(): Promise<void> {
  mountBrand(brand);
  try {
    const res = await send<Settings>({ type: "settings:get" });
    if (res.ok) state.settings = res.data;
  } catch {
    // Keep defaults; the library itself can still load.
  }
  setLanguage(resolveLanguage(state.settings.language, browser.i18n.getUILanguage()));
  applyTheme(state.settings.theme);
  applyStaticText();
  syncTopHeight();
  updateSelectionBar();
  await refresh();
  booted = true;
  if (!window.matchMedia("(pointer: coarse)").matches) search.focus();
}

function syncTopHeight(): void {
  const top = document.querySelector<HTMLElement>(".top");
  if (!top) return;
  const apply = (): void => {
    document.documentElement.style.setProperty("--top-height", `${top.offsetHeight}px`);
  };
  apply();
  new ResizeObserver(apply).observe(top);
}

void boot();
