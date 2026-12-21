export type Child = Node | string | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key === "class") node.className = String(value);
    else if (key === "text") node.textContent = String(value);
    else if (key === "draggable") node.draggable = Boolean(value);
    else node.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}

export const tree = document.querySelector<HTMLElement>("#tree")!;
export const content = document.querySelector<HTMLElement>("#content-body")!;
export const banner = document.querySelector<HTMLElement>("#banner")!;
export const notice = document.querySelector<HTMLElement>("#notice")!;
export const search = document.querySelector<HTMLInputElement>("#search")!;
export const fileInput = document.querySelector<HTMLInputElement>("#file")!;
export const importBtn = document.querySelector<HTMLButtonElement>("#import")!;
export const importPaste = document.querySelector<HTMLButtonElement>("#import-paste")!;
export const exportBtn = document.querySelector<HTMLButtonElement>("#export")!;
export const exportFlatBtn = document.querySelector<HTMLButtonElement>("#export-flat")!;
export const ioMenu = document.querySelector<HTMLButtonElement>("#io-menu")!;
export const ioMenuList = document.querySelector<HTMLElement>("#io-menu-list")!;
export const settingsLink = document.querySelector<HTMLAnchorElement>("#settings")!;
export const moveDialog = document.querySelector<HTMLDialogElement>("#move-dialog")!;
export const moveTitle = document.querySelector<HTMLElement>("#move-title")!;
export const moveLabel = document.querySelector<HTMLElement>("#move-label")!;
export const moveSelect = document.querySelector<HTMLSelectElement>("#move-select")!;
export const moveCancel = document.querySelector<HTMLButtonElement>("#move-cancel")!;
export const moveConfirm = document.querySelector<HTMLButtonElement>("#move-confirm")!;
export const confirmDialog = document.querySelector<HTMLDialogElement>("#confirm-dialog")!;
export const confirmTitle = document.querySelector<HTMLElement>("#confirm-title")!;
export const confirmText = document.querySelector<HTMLElement>("#confirm-text")!;
export const confirmCancel = document.querySelector<HTMLButtonElement>("#confirm-cancel")!;
export const confirmOk = document.querySelector<HTMLButtonElement>("#confirm-ok")!;
export const summaryDialog = document.querySelector<HTMLDialogElement>("#summary-dialog")!;
export const summaryTitle = document.querySelector<HTMLElement>("#summary-title")!;
export const summaryText = document.querySelector<HTMLElement>("#summary-text")!;
export const summaryClose = document.querySelector<HTMLButtonElement>("#summary-close")!;
export const promptDialog = document.querySelector<HTMLDialogElement>("#prompt-dialog")!;
export const promptForm = document.querySelector<HTMLFormElement>("#prompt-form")!;
export const promptTitle = document.querySelector<HTMLElement>("#prompt-title")!;
export const promptLabel = document.querySelector<HTMLElement>("#prompt-label")!;
export const promptInput = document.querySelector<HTMLInputElement>("#prompt-input")!;
export const promptCancel = document.querySelector<HTMLButtonElement>("#prompt-cancel")!;
export const promptOk = document.querySelector<HTMLButtonElement>("#prompt-ok")!;
export const pasteDialog = document.querySelector<HTMLDialogElement>("#paste-dialog")!;
export const pasteTitle = document.querySelector<HTMLElement>("#paste-title")!;
export const pasteHint = document.querySelector<HTMLElement>("#paste-hint")!;
export const pasteLabel = document.querySelector<HTMLElement>("#paste-label")!;
export const pasteInput = document.querySelector<HTMLTextAreaElement>("#paste-input")!;
export const pasteCancel = document.querySelector<HTMLButtonElement>("#paste-cancel")!;
export const pasteRun = document.querySelector<HTMLButtonElement>("#paste-run")!;
export const selectionBar = document.querySelector<HTMLElement>("#selection-bar")!;
export const selectionCount = document.querySelector<HTMLElement>("#selection-count")!;
export const selectAllLinks = document.querySelector<HTMLInputElement>("#select-all-links")!;
export const selectionMove = document.querySelector<HTMLButtonElement>("#selection-move")!;
export const selectionDelete = document.querySelector<HTMLButtonElement>("#selection-delete")!;
export const selectionClear = document.querySelector<HTMLButtonElement>("#selection-clear")!;
export const selectionStash = document.querySelector<HTMLButtonElement>("#selection-stash")!;
export const selectionEdit = document.querySelector<HTMLButtonElement>("#selection-edit")!;
export const selectionRefreshIcons = document.querySelector<HTMLButtonElement>(
  "#selection-refresh-icons",
)!;
export const contextMenu = document.querySelector<HTMLElement>("#context-menu")!;
export const editDialog = document.querySelector<HTMLDialogElement>("#edit-dialog")!;
export const editHeading = document.querySelector<HTMLElement>("#edit-heading")!;
export const editTitleLabel = document.querySelector<HTMLElement>("#edit-title-label")!;
export const editUrlLabel = document.querySelector<HTMLElement>("#edit-url-label")!;
export const editNotesLabel = document.querySelector<HTMLElement>("#edit-notes-label")!;
export const editIconLabel = document.querySelector<HTMLElement>("#edit-icon-label")!;
export const editTitleInput = document.querySelector<HTMLInputElement>("#edit-title-input")!;
export const editUrlInput = document.querySelector<HTMLInputElement>("#edit-url-input")!;
export const editNotesInput = document.querySelector<HTMLTextAreaElement>("#edit-notes-input")!;
export const editTime = document.querySelector<HTMLElement>("#edit-time")!;
export const editIconPreview = document.querySelector<HTMLElement>("#edit-icon-preview")!;
export const editPresetGrid = document.querySelector<HTMLElement>("#edit-preset-grid")!;
export const editIconLatest = document.querySelector<HTMLButtonElement>("#edit-icon-latest")!;
export const editIconClear = document.querySelector<HTMLButtonElement>("#edit-icon-clear")!;
export const editSave = document.querySelector<HTMLButtonElement>("#edit-save")!;
export const editCancel = document.querySelector<HTMLButtonElement>("#edit-cancel")!;
export const editStats = document.querySelector<HTMLElement>("#edit-stats")!;
export const brand = document.querySelector<HTMLElement>("#brand")!;
