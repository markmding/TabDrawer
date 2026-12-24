import { stampFile } from "../../core/datetime";
import type { DuplicateCleanupResult } from "../../core/duplicates";
import { serializeCategory, serializeFlatLibrary, serializeLibrary } from "../../core/export";
import { findCategory, findStash, collectStashLinkIds } from "../../core/library";
import type { Category, Library } from "../../core/model";
import { isLinkSortField } from "../../core/sort";
import { isRestorableUrl } from "../../core/url";
import { browser } from "../../platform/browser";
import { errorText, t } from "../shared/i18n";
import { askText, closeMove, getMovePayload, openConfirm, openMove } from "./dialogs";
import { fileInput, moveConfirm, moveSelect, search } from "./dom";
import { downloadJson } from "./download";
import { closeIoMenu, openPasteImport } from "./io";
import { openEditLink } from "./edit";
import { cachedDuplicateGroups } from "./duplicates-cache";
import {
  categoryLabel,
  collectOutlineIds,
  linksWithoutStash,
  renderContent,
  renderTree,
} from "./render";
import {
  applyLinkSelection,
  clearSelection,
  rangeSelectLinks,
  resetLastLinkCheck,
  selectionInViewOrder,
  syncLinkCheckboxes,
  toggleLinkSelection,
  updateSelectionBar,
  visibleLinkIds,
} from "./selection";
import {
  saveCollapsed,
  saveCollapsedStashes,
  saveCollapsedNoStash,
  saveExpandedCategories,
  saveSortModes,
  sortStateFor,
  state,
} from "./state";
import {
  BANNER_AUTO_HIDE_MS,
  openLinkById,
  refresh,
  refreshContent,
  render,
  run,
  send,
  showBanner,
} from "./sync";

export function collectCategoryLinkIds(category: Category): string[] {
  const ids: string[] = [];
  const walk = (current: Category): void => {
    for (const link of current.links) ids.push(link.id);
    for (const child of current.categories) walk(child);
  };
  walk(category);
  return ids;
}

function collectAllLinkIds(lib: Library): string[] {
  const ids: string[] = [];
  for (const category of lib.categories) ids.push(...collectCategoryLinkIds(category));
  return ids;
}

export function confirmRefreshIcons(ids: string[]): void {
  const targets = [...new Set(ids)];
  if (targets.length === 0) {
    showBanner(t("libraryNoLinksToRefresh"), true);
    return;
  }
  openConfirm(
    {
      title: t("confirmRefreshIconsTitle"),
      body: t("confirmRefreshIconsBody", [String(targets.length)]),
      confirmText: t("libraryRefreshIcons"),
    },
    () => {
      void (async () => {
        const res = await send<{ updated: number; skipped: number }>({
          type: "links:refresh-icons",
          ids: targets,
        });
        if (!res.ok) {
          showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
          return;
        }
        await refresh();
        if (res.warning) {
          showBanner(t("libraryBackupWarning"));
          return;
        }
        showBanner(
          t("libraryIconsRefreshed", [String(res.data.updated), String(res.data.skipped)]),
          false,
          BANNER_AUTO_HIDE_MS,
        );
      })();
    },
  );
}

export function handleClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const lib = state.lib;
  if (!target.closest(".menu-wrap")) closeIoMenu();

  if (target.closest("#selection-refresh-icons")) {
    confirmRefreshIcons(selectionInViewOrder());
    return;
  }

  const refreshCategory = target.closest<HTMLElement>("[data-refresh-icons-category]");
  if (refreshCategory?.dataset.refreshIconsCategory) {
    const hit = lib ? findCategory(lib, refreshCategory.dataset.refreshIconsCategory) : null;
    if (hit) confirmRefreshIcons(collectCategoryLinkIds(hit.category));
    return;
  }

  if (target.closest("[data-refresh-icons-all]")) {
    if (lib) confirmRefreshIcons(collectAllLinkIds(lib));
    return;
  }

  if (target.closest("[data-cleanup-duplicates]")) {
    if (!lib || !state.settings.detectDuplicates) return;
    const groups = cachedDuplicateGroups(lib);
    const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
    if (groups.length === 0) return;
    openConfirm(
      {
        title: t("libraryDuplicatesCleanupTitle"),
        body: t("libraryDuplicatesCleanupBody", [
          String(total),
          String(groups.length),
          String(total - groups.length),
        ]),
        confirmText: t("libraryDuplicatesCleanupConfirm"),
      },
      () => {
        void (async () => {
          const res = await send<DuplicateCleanupResult>({ type: "duplicates:cleanup" });
          if (!res.ok) {
            showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
            return;
          }
          await refresh();
          if (res.warning) {
            showBanner(t("libraryBackupWarning"));
            return;
          }
          showBanner(
            t("libraryDuplicatesCleanupDone", [String(res.data.removed)]),
            false,
            BANNER_AUTO_HIDE_MS,
          );
        })();
      },
    );
    return;
  }

  const check = target.closest<HTMLInputElement>("[data-link-check]");
  if (check?.dataset.linkCheck) {
    applyLinkSelection(check, event.shiftKey);
    renderContent();
    return;
  }

  if (target.closest("[data-link-check-hit]")) return;

  const sortDirection = target.closest<HTMLElement>("[data-link-sort-direction]");
  if (sortDirection?.dataset.linkSortDirection) {
    const key = sortDirection.dataset.linkSortDirection;
    const sort = sortStateFor(key);
    if (sort.field !== "manual") {
      state.sortModes[key] = {
        ...sort,
        direction: sort.direction === "asc" ? "desc" : "asc",
      };
      saveSortModes();
      refreshContent();
    }
    return;
  }

  const master = target.closest<HTMLInputElement>("#select-all-links");
  if (master) {
    if (master.checked) {
      for (const id of visibleLinkIds()) state.selectedLinks.add(id);
    } else {
      for (const id of visibleLinkIds()) state.selectedLinks.delete(id);
    }
    resetLastLinkCheck();
    syncLinkCheckboxes();
    updateSelectionBar();
    renderContent();
    return;
  }

  const stashCheck = target.closest<HTMLInputElement>("[data-stash-check]");
  if (stashCheck?.dataset.stashCheck) {
    const stashId = stashCheck.dataset.stashCheck;
    const lib = state.lib;
    if (lib) {
      const checked = stashCheck.checked;
      // Collapsed stashes render no rows, so resolve the card's links from the
      // library instead of the DOM. The card only shows its own category.
      const categoryId = stashCheck.closest<HTMLElement>(".stash")?.dataset.categoryId;
      const hit = categoryId ? findCategory(lib, categoryId) : null;
      const ids = hit
        ? hit.category.links.filter((link) => link.stash_id === stashId).map((link) => link.id)
        : collectStashLinkIds(lib, stashId);
      for (const id of ids) {
        if (checked) state.selectedLinks.add(id);
        else state.selectedLinks.delete(id);
      }
      syncLinkCheckboxes();
      updateSelectionBar();
      renderContent();
    }
    return;
  }

  if (target.closest("#selection-move")) {
    if (state.selectedLinks.size > 0) {
      openMove(
        "links",
        "",
        t("selectionMoveTitle", [String(state.selectedLinks.size)]),
        "category",
      );
    }
    return;
  }

  if (target.closest("#selection-stash")) {
    if (state.selectedLinks.size > 0) {
      openMove("links", "", t("selectionMoveTitle", [String(state.selectedLinks.size)]), "stash");
    }
    return;
  }

  if (target.closest("#selection-edit")) {
    if (state.selectedLinks.size === 1) {
      openEditLink([...state.selectedLinks][0]!);
    }
    return;
  }

  if (target.closest("#selection-delete")) {
    const ids = selectionInViewOrder();
    if (ids.length === 0) return;
    openConfirm(
      {
        title: t("confirmDeleteLinksTitle"),
        body: t("confirmDeleteLinks", [String(ids.length)]),
        confirmText: t("commonDelete"),
      },
      () => {
        void (async () => {
          if (await run({ type: "links:delete", ids })) {
            clearSelection();
            renderContent();
          }
        })();
      },
    );
    return;
  }

  if (target.closest("#selection-clear")) {
    clearSelection();
    renderContent();
    return;
  }

  const select = target.closest<HTMLElement>("[data-select]");
  if (select?.dataset.select) {
    const next = select.dataset.select;
    state.selected = next;
    clearSelection();
    if (next !== "all" && next !== "trash" && next !== "stats" && lib) {
      const hit = findCategory(lib, next);
      if (hit) {
        for (const ancestor of hit.path.slice(0, -1)) state.collapsed.delete(ancestor.id);
        saveCollapsed();
      }
    }
    state.query = "";
    search.value = "";
    render();
    return;
  }

  const selectStash = target.closest<HTMLElement>("[data-select-stash]");
  if (selectStash?.dataset.selectStash) {
    const stashId = selectStash.dataset.selectStash;
    const categoryId = selectStash.dataset.categoryId;
    if (categoryId) {
      state.selected = categoryId;
      state.collapsedStashes.delete(stashId);
      saveCollapsedStashes();
      clearSelection();
      state.query = "";
      search.value = "";
      render();
      const node = document.querySelector<HTMLElement>(`.stash[data-stash-id="${stashId}"]`);
      node?.scrollIntoView({ block: "center" });
    }
    return;
  }

  const toggleNoStash = target.closest<HTMLElement>("[data-toggle-no-stash]");
  if (toggleNoStash?.dataset.toggleNoStash) {
    const id = toggleNoStash.dataset.toggleNoStash;
    if (state.collapsedNoStash.has(id)) state.collapsedNoStash.delete(id);
    else state.collapsedNoStash.add(id);
    saveCollapsedNoStash();
    render();
    return;
  }

  const deleteNoStash = target.closest<HTMLElement>("[data-delete-no-stash]");
  if (deleteNoStash?.dataset.deleteNoStash) {
    const id = deleteNoStash.dataset.deleteNoStash;
    const hit = lib ? findCategory(lib, id) : null;
    const ids = hit ? linksWithoutStash(hit.category).map((link) => link.id) : [];
    if (ids.length === 0) return;
    openConfirm(
      {
        title: t("confirmDeleteLinksTitle"),
        body: t("confirmDeleteLinks", [String(ids.length)]),
        confirmText: t("commonDelete"),
      },
      () => {
        void (async () => {
          if (await run({ type: "links:delete", ids })) {
            clearSelection();
            renderContent();
          }
        })();
      },
    );
    return;
  }

  const toggleCategory = target.closest<HTMLElement>("[data-toggle-category]");
  if (toggleCategory?.dataset.toggleCategory) {
    const id = toggleCategory.dataset.toggleCategory;
    if (state.collapsed.has(id)) state.collapsed.delete(id);
    else state.collapsed.add(id);
    saveCollapsed();
    renderTree();
    return;
  }

  const toggleOutline = target.closest<HTMLElement>("[data-toggle-outline]");
  if (toggleOutline?.dataset.toggleOutline) {
    const id = toggleOutline.dataset.toggleOutline;
    if (state.expandedCategories.has(id)) state.expandedCategories.delete(id);
    else state.expandedCategories.add(id);
    saveExpandedCategories();
    refreshContent();
    return;
  }

  const toggleStash = target.closest<HTMLElement>("[data-toggle-stash]");
  if (toggleStash?.dataset.toggleStash) {
    const id = toggleStash.dataset.toggleStash;
    if (state.collapsedStashes.has(id)) state.collapsedStashes.delete(id);
    else state.collapsedStashes.add(id);
    saveCollapsedStashes();
    refreshContent();
    return;
  }

  const expandAll = target.closest<HTMLElement>("[data-expand-all]");
  if (expandAll?.dataset.expandAll && lib) {
    const hit = findCategory(lib, expandAll.dataset.expandAll);
    if (hit) {
      const categories: string[] = [];
      const stashes: string[] = [];
      collectOutlineIds(hit.category, categories, stashes);
      for (const id of categories) state.expandedCategories.add(id);
      for (const id of stashes) state.collapsedStashes.delete(id);
      saveExpandedCategories();
      saveCollapsedStashes();
      refreshContent();
    }
    return;
  }

  const collapseAll = target.closest<HTMLElement>("[data-collapse-all]");
  if (collapseAll?.dataset.collapseAll && lib) {
    const hit = findCategory(lib, collapseAll.dataset.collapseAll);
    if (hit) {
      const categories: string[] = [];
      const stashes: string[] = [];
      collectOutlineIds(hit.category, categories, stashes);
      for (const id of categories) state.expandedCategories.delete(id);
      for (const id of stashes) state.collapsedStashes.add(id);
      saveExpandedCategories();
      saveCollapsedStashes();
      refreshContent();
    }
    return;
  }

  const newCategory = target.closest("[data-new-category]");
  if (newCategory) {
    void (async () => {
      const name = await askText(t("promptCategoryTitle"), t("promptCategoryName"));
      if (name) await run({ type: "category:create", name, parentId: null });
    })();
    return;
  }

  const newSub = target.closest<HTMLElement>("[data-new-subcategory]");
  if (newSub?.dataset.newSubcategory) {
    const parentId = newSub.dataset.newSubcategory;
    void (async () => {
      const name = await askText(t("promptSubcategoryTitle"), t("promptSubcategoryName"));
      if (name) await run({ type: "category:create", name, parentId });
    })();
    return;
  }

  const renameCategory = target.closest<HTMLElement>("[data-rename-category]");
  if (renameCategory?.dataset.renameCategory) {
    const id = renameCategory.dataset.renameCategory;
    const hit = lib ? findCategory(lib, id) : null;
    void (async () => {
      const name = await askText(
        t("promptRenameCategoryTitle"),
        t("promptRenameCategory"),
        hit ? hit.category.name : "",
      );
      if (name) await run({ type: "category:rename", id, name });
    })();
    return;
  }

  const renameStash = target.closest<HTMLElement>("[data-rename-stash]");
  if (renameStash?.dataset.renameStash) {
    const id = renameStash.dataset.renameStash;
    const hit = lib ? findStash(lib, id) : null;
    void (async () => {
      const name = await askText(
        t("promptRenameStashTitle"),
        t("promptRenameStash"),
        hit ? hit.stash.name : "",
      );
      if (name) await run({ type: "stash:rename", id, name });
    })();
    return;
  }

  const moveCategoryBtn = target.closest<HTMLElement>("[data-move-category]");
  if (moveCategoryBtn?.dataset.moveCategory && lib) {
    const hit = findCategory(lib, moveCategoryBtn.dataset.moveCategory);
    openMove(
      "category",
      moveCategoryBtn.dataset.moveCategory,
      hit ? categoryLabel(hit.category) : "",
    );
    return;
  }

  const moveLinkBtn = target.closest<HTMLElement>("[data-move-link]");
  if (moveLinkBtn?.dataset.moveLink) {
    const row = moveLinkBtn.closest(".link-row");
    const name = row?.querySelector(".link-title")?.textContent ?? "";
    openMove("link", moveLinkBtn.dataset.moveLink, name);
    return;
  }

  const editLinkBtn = target.closest<HTMLElement>("[data-edit-link]");
  if (editLinkBtn?.dataset.editLink) {
    openEditLink(editLinkBtn.dataset.editLink);
    return;
  }

  const starLinkBtn = target.closest<HTMLElement>("[data-star-link]");
  if (starLinkBtn?.dataset.starLink) {
    void run({
      type: "link:star",
      id: starLinkBtn.dataset.starLink,
      starred: starLinkBtn.getAttribute("aria-pressed") !== "true",
    });
    return;
  }

  const moveStashBtn = target.closest<HTMLElement>("[data-move-stash]");
  if (moveStashBtn?.dataset.moveStash) {
    const group = moveStashBtn.closest("[data-stash-id]");
    const name = group?.querySelector("strong")?.textContent ?? "";
    openMove("stash", moveStashBtn.dataset.moveStash, name);
    return;
  }

  const deleteLinkBtn = target.closest<HTMLElement>("[data-delete-link]");
  if (deleteLinkBtn?.dataset.deleteLink) {
    const id = deleteLinkBtn.dataset.deleteLink;
    openConfirm(
      {
        title: t("confirmDeleteLinkTitle"),
        body: t("confirmDeleteLink"),
        confirmText: t("commonDelete"),
      },
      () => void run({ type: "link:delete", id }),
    );
    return;
  }

  const deleteStashBtn = target.closest<HTMLElement>("[data-delete-stash]");
  if (deleteStashBtn?.dataset.deleteStash) {
    const id = deleteStashBtn.dataset.deleteStash;
    openConfirm(
      {
        title: t("confirmDeleteStashTitle"),
        body: t("confirmDeleteStash"),
        confirmText: t("commonDelete"),
      },
      () => void run({ type: "stash:delete", id }),
    );
    return;
  }

  const deleteCategoryBtn = target.closest<HTMLElement>("[data-delete-category]");
  if (deleteCategoryBtn?.dataset.deleteCategory) {
    const id = deleteCategoryBtn.dataset.deleteCategory;
    openConfirm(
      {
        title: t("confirmDeleteCategoryTitle"),
        body: t("confirmDeleteCategory"),
        confirmText: t("commonDelete"),
      },
      () => void run({ type: "category:delete", id }),
    );
    return;
  }

  const restoreStashBtn = target.closest<HTMLElement>("[data-open-stash]");
  if (restoreStashBtn?.dataset.openStash) {
    void run({ type: "stash:open", id: restoreStashBtn.dataset.openStash });
    return;
  }

  const unstashBtn = target.closest<HTMLElement>("[data-unstash]");
  if (unstashBtn?.dataset.unstash) {
    const id = unstashBtn.dataset.unstash;
    openConfirm(
      {
        title: t("stashUnstashTitle"),
        body: t("stashUnstashBody"),
        confirmText: t("commonUnstash"),
      },
      () => void run({ type: "stash:unstash", id }),
    );
    return;
  }

  const restoreTrash = target.closest<HTMLElement>("[data-restore-trash]");
  if (restoreTrash?.dataset.restoreTrash) {
    void run({ type: "trash:restore", id: restoreTrash.dataset.restoreTrash });
    return;
  }

  const emptyTrash = target.closest("[data-empty-trash]");
  if (emptyTrash) {
    openConfirm(
      {
        title: t("confirmEmptyTrashTitle"),
        body: t("confirmEmptyTrash"),
        confirmText: t("libraryTrashEmptyButton"),
      },
      () => void run({ type: "trash:empty" }),
    );
    return;
  }

  const open = target.closest<HTMLElement>("[data-open-url]");
  if (open?.dataset.openUrl && isRestorableUrl(open.dataset.openUrl)) {
    if (target.closest("input, label, button, .drag-handle")) return;
    const row = target.closest<HTMLElement>(".link-row");
    const linkId = row?.dataset.linkId || row?.dataset.dragLink;
    const selectable = Boolean(row) && !row?.classList.contains("virtual-row");
    if (selectable && linkId && event.shiftKey) {
      event.preventDefault();
      rangeSelectLinks(linkId);
      renderContent();
      return;
    }
    if (selectable && linkId && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      toggleLinkSelection(linkId);
      renderContent();
      return;
    }
    if (linkId) void openLinkById(linkId);
    else void browser.tabs.create({ url: open.dataset.openUrl, active: true });
    return;
  }

  if (target.closest("#import-paste")) {
    if (state.readonly) return;
    openPasteImport();
    return;
  }

  if (target.closest("#import")) {
    if (state.readonly) return;
    fileInput.click();
    return;
  }

  const exportCategoryBtn = target.closest<HTMLElement>("[data-export-category]");
  if (exportCategoryBtn?.dataset.exportCategory && lib) {
    const hit = findCategory(lib, exportCategoryBtn.dataset.exportCategory);
    if (hit) {
      const stamp = stampFile(Date.now());
      const safeName =
        categoryLabel(hit.category)
          .replace(/[\\/:*?"<>|]+/g, "-")
          .trim() || "category";
      downloadJson(
        serializeCategory(hit.category, lib.stashes),
        `tabdrawer-${safeName}-${stamp}.json`,
      );
    }
    return;
  }

  if (target.closest("#export") && lib) {
    const stamp = stampFile(Date.now());
    downloadJson(serializeLibrary(lib), `tabdrawer-${stamp}.json`);
    return;
  }

  if (target.closest("#export-flat") && lib) {
    const stamp = stampFile(Date.now());
    downloadJson(serializeFlatLibrary(lib), `tabdrawer-flat-${stamp}.json`);
    return;
  }
}

export function handleChange(event: Event): void {
  const target = event.target as HTMLElement | null;
  const select = target?.closest<HTMLSelectElement>("select[data-link-sort]");
  if (!select?.dataset.linkSort || !isLinkSortField(select.value)) return;
  const key = select.dataset.linkSort;
  state.sortModes[key] = { field: select.value, direction: sortStateFor(key).direction };
  saveSortModes();
  refreshContent();
}

moveConfirm.addEventListener("click", () => {
  const payload = getMovePayload();
  if (!payload) return;
  const value = moveSelect.value;

  if (payload.kind === "category") {
    closeMove();
    if (value === "root") {
      void run({ type: "category:move", id: payload.id, target: { kind: "root" } });
      return;
    }
    const targetId = value.split(":")[1];
    if (targetId) {
      void run({
        type: "category:move",
        id: payload.id,
        target: { kind: "category", id: targetId },
      });
    }
    return;
  }

  if (value === "none") {
    closeMove();
    if (payload.kind === "link") {
      void run({ type: "link:stash", id: payload.id, stashId: null });
    } else if (payload.kind === "links") {
      const ids = selectionInViewOrder();
      void (async () => {
        await run({ type: "links:stash", ids, stashId: null });
        clearSelection();
        renderContent();
      })();
    }
    return;
  }

  const [prefix, targetId] = value.split(":");
  if (!targetId) return;
  closeMove();

  if (prefix === "stash") {
    if (payload.kind === "link") {
      void run({ type: "link:stash", id: payload.id, stashId: targetId });
    } else if (payload.kind === "links") {
      const ids = selectionInViewOrder();
      void (async () => {
        await run({ type: "links:stash", ids, stashId: targetId });
        clearSelection();
        renderContent();
      })();
    }
    return;
  }

  if (payload.kind === "link") {
    void run({
      type: "link:move",
      id: payload.id,
      target: { kind: "category", id: targetId },
    });
  } else if (payload.kind === "links") {
    const ids = selectionInViewOrder();
    void (async () => {
      const moved = await run({
        type: "links:move",
        ids,
        target: { kind: "category", id: targetId },
      });
      if (moved) {
        clearSelection();
        renderContent();
      }
    })();
  } else {
    void run({ type: "stash:move", id: payload.id, targetCategoryId: targetId });
  }
});
