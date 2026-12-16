import { t } from "../shared/i18n";
import {
  selectAllPages,
  selectionBar,
  selectionClear,
  selectionCount,
  selectionDelete,
  selectionMove,
} from "./dom";
import { state } from "./state";

let lastPageCheckId: string | null = null;

function visiblePageChecks(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>("[data-page-check]"));
}

export function visiblePageIds(): string[] {
  return visiblePageChecks()
    .map((element) => element.dataset.pageCheck)
    .filter((id): id is string => Boolean(id));
}

/** Selection in on-screen order; bulk actions must not follow click order. */
export function selectionInViewOrder(): string[] {
  return visiblePageIds().filter((id) => state.selectedPages.has(id));
}

export function syncPageCheckboxes(): void {
  for (const element of visiblePageChecks()) {
    const id = element.dataset.pageCheck;
    if (id) element.checked = state.selectedPages.has(id);
  }
}

function updateGroupChecks(): void {
  document.querySelectorAll<HTMLInputElement>("[data-group-check]").forEach((element) => {
    const group = element.closest(".group");
    if (!group) return;
    const pages = Array.from(group.querySelectorAll<HTMLInputElement>("[data-page-check]"));
    const selected = pages.filter(
      (page) => page.dataset.pageCheck && state.selectedPages.has(page.dataset.pageCheck),
    ).length;
    element.checked = pages.length > 0 && selected === pages.length;
    element.indeterminate = selected > 0 && selected < pages.length;
    element.disabled = state.readonly || pages.length === 0;
  });
}

export function updateSelectionBar(): void {
  const checks = visiblePageChecks();
  const visible = checks.length;
  const selectedVisible = checks.filter(
    (element) => element.dataset.pageCheck && state.selectedPages.has(element.dataset.pageCheck),
  ).length;

  selectionBar.hidden = visible === 0 && state.selectedPages.size === 0;
  if (selectionBar.hidden) return;
  selectionBar.classList.toggle("has-selection", selectedVisible > 0);

  selectAllPages.disabled = visible === 0 || state.readonly;
  selectAllPages.checked = visible > 0 && selectedVisible === visible;
  selectAllPages.indeterminate = selectedVisible > 0 && selectedVisible < visible;
  selectionCount.textContent =
    selectedVisible === 0
      ? t("selectionSelectAllCount", [String(visible)])
      : t("selectionCount", [String(selectedVisible), String(visible)]);

  selectionMove.disabled = state.readonly || selectedVisible === 0;
  selectionDelete.disabled = state.readonly || selectedVisible === 0;
  selectionClear.disabled = selectedVisible === 0;
  updateGroupChecks();
}

export function clearSelection(): void {
  state.selectedPages.clear();
  lastPageCheckId = null;
  syncPageCheckboxes();
  updateSelectionBar();
}

/** The master checkbox and select-all must not anchor a later Shift range. */
export function resetLastPageCheck(): void {
  lastPageCheckId = null;
}

export function pruneSelectionToVisible(): void {
  if (state.selectedPages.size === 0) {
    updateSelectionBar();
    return;
  }
  const visible = new Set(visiblePageIds());
  for (const id of [...state.selectedPages]) {
    if (!visible.has(id)) state.selectedPages.delete(id);
  }
  updateSelectionBar();
}

export function selectAllVisible(): void {
  for (const id of visiblePageIds()) state.selectedPages.add(id);
  lastPageCheckId = null;
  syncPageCheckboxes();
  updateSelectionBar();
}

export function applyPageSelection(target: HTMLInputElement, shift: boolean): void {
  const id = target.dataset.pageCheck;
  if (!id) return;
  const checked = target.checked;

  if (shift && lastPageCheckId && lastPageCheckId !== id) {
    const ids = visiblePageIds();
    const from = ids.indexOf(lastPageCheckId);
    const to = ids.indexOf(id);
    if (from >= 0 && to >= 0) {
      const start = Math.min(from, to);
      const end = Math.max(from, to);
      for (let index = start; index <= end; index += 1) {
        const pageId = ids[index]!;
        if (checked) state.selectedPages.add(pageId);
        else state.selectedPages.delete(pageId);
      }
      lastPageCheckId = id;
      syncPageCheckboxes();
      updateSelectionBar();
      return;
    }
  }

  if (checked) state.selectedPages.add(id);
  else state.selectedPages.delete(id);
  lastPageCheckId = id;
  updateSelectionBar();
}
