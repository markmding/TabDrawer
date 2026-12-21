import { t } from "../shared/i18n";
import { collectStashLinkIds, findCategory } from "../../core/library";
import {
  selectAllLinks,
  selectionBar,
  selectionClear,
  selectionCount,
  selectionDelete,
  selectionEdit,
  selectionMove,
  selectionRefreshIcons,
  selectionStash,
} from "./dom";
import { state } from "./state";

let lastLinkCheckId: string | null = null;

function visibleLinkChecks(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>("[data-link-check]"));
}

function stashChecks(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>("[data-stash-check]"));
}

/** Links belonging to the stash card that owns this checkbox (category-local). */
function stashCardLinkIds(element: HTMLInputElement): string[] {
  const lib = state.lib;
  const stashId = element.dataset.stashCheck;
  if (!lib || !stashId) return [];
  const categoryId = element.closest<HTMLElement>(".stash")?.dataset.categoryId;
  const hit = categoryId ? findCategory(lib, categoryId) : null;
  if (hit) {
    return hit.category.links.filter((link) => link.stash_id === stashId).map((link) => link.id);
  }
  return collectStashLinkIds(lib, stashId);
}

/**
 * Every link the current view exposes: the rendered rows plus the links of
 * rendered stash cards, whose rows may be hidden by collapsing the card.
 */
function viewLinkIds(): string[] {
  const ids = new Set(visibleLinkIds());
  for (const check of stashChecks()) {
    for (const id of stashCardLinkIds(check)) ids.add(id);
  }
  return [...ids];
}

export function visibleLinkIds(): string[] {
  return visibleLinkChecks()
    .map((element) => element.dataset.linkCheck)
    .filter((id): id is string => Boolean(id));
}

/** Selection in on-screen order; bulk actions must not follow click order. */
export function selectionInViewOrder(): string[] {
  return viewLinkIds().filter((id) => state.selectedLinks.has(id));
}

export function syncLinkCheckboxes(): void {
  for (const element of visibleLinkChecks()) {
    const id = element.dataset.linkCheck;
    if (id) element.checked = state.selectedLinks.has(id);
  }
}

function updateStashChecks(): void {
  for (const element of stashChecks()) {
    // A collapsed stash renders no rows, so resolve its links from the library
    // instead of the DOM.
    const all = stashCardLinkIds(element);
    const selected = all.filter((id) => state.selectedLinks.has(id)).length;
    const total = all.length;
    element.checked = total > 0 && selected === total;
    element.indeterminate = selected > 0 && selected < total;
    element.disabled = state.readonly || total === 0;
  }
}

/**
 * The bar lives inside the sticky content header and replaces the normal
 * header while anything is selected, so the header never grows.
 */
export function updateSelectionBar(): void {
  const view = new Set(viewLinkIds());
  const visible = view.size;
  const selectedVisible = [...state.selectedLinks].filter((id) => view.has(id)).length;
  const hasSelection = state.selectedLinks.size > 0;

  selectionBar.hidden = !hasSelection;
  selectionBar.classList.toggle("has-selection", hasSelection);
  if (!hasSelection) {
    updateStashChecks();
    return;
  }

  selectAllLinks.disabled = visible === 0 || state.readonly;
  selectAllLinks.checked = visible > 0 && selectedVisible === visible;
  selectAllLinks.indeterminate = selectedVisible > 0 && selectedVisible < visible;
  selectionCount.textContent = t("selectionCount", [String(selectedVisible), String(visible)]);

  selectionMove.disabled = state.readonly || selectedVisible === 0;
  selectionDelete.disabled = state.readonly || selectedVisible === 0;
  selectionStash.disabled = state.readonly || selectedVisible === 0;
  selectionEdit.disabled = state.readonly || state.selectedLinks.size !== 1;
  selectionRefreshIcons.disabled = state.readonly || selectedVisible === 0;
  selectionClear.disabled = selectedVisible === 0;
  updateStashChecks();
}

export function clearSelection(): void {
  state.selectedLinks.clear();
  lastLinkCheckId = null;
  syncLinkCheckboxes();
  updateSelectionBar();
}

/** The master checkbox and select-all must not anchor a later Shift range. */
export function resetLastLinkCheck(): void {
  lastLinkCheckId = null;
}

export function pruneSelectionToVisible(): void {
  if (state.selectedLinks.size === 0) {
    updateSelectionBar();
    return;
  }
  const visible = new Set(viewLinkIds());
  for (const id of [...state.selectedLinks]) {
    if (!visible.has(id)) state.selectedLinks.delete(id);
  }
  updateSelectionBar();
}

export function selectAllVisible(): void {
  for (const id of viewLinkIds()) state.selectedLinks.add(id);
  lastLinkCheckId = null;
  syncLinkCheckboxes();
  updateSelectionBar();
}

/** Ctrl/Cmd+click on a row toggles it without opening the link. */
export function toggleLinkSelection(id: string): void {
  if (state.selectedLinks.has(id)) state.selectedLinks.delete(id);
  else state.selectedLinks.add(id);
  lastLinkCheckId = id;
  syncLinkCheckboxes();
  updateSelectionBar();
}

/** Shift+click on a row selects/deselects the visible range from the anchor. */
export function rangeSelectLinks(id: string): void {
  const ids = visibleLinkIds();
  const from = lastLinkCheckId ? ids.indexOf(lastLinkCheckId) : -1;
  const to = ids.indexOf(id);
  if (from < 0 || to < 0) {
    toggleLinkSelection(id);
    return;
  }
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const select = !state.selectedLinks.has(id);
  for (let index = start; index <= end; index += 1) {
    const linkId = ids[index]!;
    if (select) state.selectedLinks.add(linkId);
    else state.selectedLinks.delete(linkId);
  }
  lastLinkCheckId = id;
  syncLinkCheckboxes();
  updateSelectionBar();
}

export function applyLinkSelection(target: HTMLInputElement, shift: boolean): void {
  const id = target.dataset.linkCheck;
  if (!id) return;
  const checked = target.checked;

  if (shift && lastLinkCheckId && lastLinkCheckId !== id) {
    const ids = visibleLinkIds();
    const from = ids.indexOf(lastLinkCheckId);
    const to = ids.indexOf(id);
    if (from >= 0 && to >= 0) {
      const start = Math.min(from, to);
      const end = Math.max(from, to);
      for (let index = start; index <= end; index += 1) {
        const linkId = ids[index]!;
        if (checked) state.selectedLinks.add(linkId);
        else state.selectedLinks.delete(linkId);
      }
      lastLinkCheckId = id;
      syncLinkCheckboxes();
      updateSelectionBar();
      return;
    }
  }

  if (checked) state.selectedLinks.add(id);
  else state.selectedLinks.delete(id);
  lastLinkCheckId = id;
  updateSelectionBar();
}
