import { stampFile } from "../../core/datetime";
import { serializeCategory, serializeFlatLibrary, serializeLibrary } from "../../core/export";
import { findCategory, findGroup } from "../../core/library";
import { isRestorableUrl } from "../../core/url";
import { browser } from "../../platform/browser";
import { t } from "../shared/i18n";
import { askText, closeMove, getMovePayload, openConfirm, openMove } from "./dialogs";
import { fileInput, moveConfirm, moveSelect, search } from "./dom";
import { downloadJson } from "./download";
import { closeIoMenu, openPasteImport } from "./io";
import { categoryLabel, collectOutlineIds, renderTree } from "./render";
import {
  applyPageSelection,
  clearSelection,
  resetLastPageCheck,
  selectionInViewOrder,
  syncPageCheckboxes,
  updateSelectionBar,
  visiblePageIds,
} from "./selection";
import { saveCollapsed, saveCollapsedGroups, saveExpandedCategories, state } from "./state";
import { refreshContent, render, run } from "./sync";

export function handleClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const lib = state.lib;
  if (!target.closest(".menu-wrap")) closeIoMenu();

  const check = target.closest<HTMLInputElement>("[data-page-check]");
  if (check?.dataset.pageCheck) {
    applyPageSelection(check, event.shiftKey);
    return;
  }

  if (target.closest("[data-page-check-hit]")) return;

  const master = target.closest<HTMLInputElement>("#select-all-pages");
  if (master) {
    if (master.checked) {
      for (const id of visiblePageIds()) state.selectedPages.add(id);
    } else {
      for (const id of visiblePageIds()) state.selectedPages.delete(id);
    }
    resetLastPageCheck();
    syncPageCheckboxes();
    updateSelectionBar();
    return;
  }

  const groupCheck = target.closest<HTMLInputElement>("[data-group-check]");
  if (groupCheck?.dataset.groupCheck) {
    const group = groupCheck.closest(".group");
    if (group) {
      const checked = groupCheck.checked;
      for (const page of group.querySelectorAll<HTMLInputElement>("[data-page-check]")) {
        const id = page.dataset.pageCheck;
        if (!id) continue;
        if (checked) state.selectedPages.add(id);
        else state.selectedPages.delete(id);
      }
      syncPageCheckboxes();
      updateSelectionBar();
    }
    return;
  }

  if (target.closest("#selection-move")) {
    if (state.selectedPages.size > 0) {
      openMove("pages", "", t("selectionMoveTitle", [String(state.selectedPages.size)]));
    }
    return;
  }

  if (target.closest("#selection-delete")) {
    const ids = selectionInViewOrder();
    if (ids.length === 0) return;
    openConfirm(
      {
        title: t("confirmDeletePagesTitle"),
        body: t("confirmDeletePages", [String(ids.length)]),
      },
      () => {
        void (async () => {
          if (await run({ type: "pages:delete", ids })) clearSelection();
        })();
      },
    );
    return;
  }

  if (target.closest("#selection-clear")) {
    clearSelection();
    return;
  }

  const select = target.closest<HTMLElement>("[data-select]");
  if (select?.dataset.select) {
    const next = select.dataset.select;
    state.selected = next;
    clearSelection();
    if (next !== "all" && next !== "trash" && lib) {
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

  const toggleGroup = target.closest<HTMLElement>("[data-toggle-group]");
  if (toggleGroup?.dataset.toggleGroup) {
    const id = toggleGroup.dataset.toggleGroup;
    if (state.collapsedGroups.has(id)) state.collapsedGroups.delete(id);
    else state.collapsedGroups.add(id);
    saveCollapsedGroups();
    refreshContent();
    return;
  }

  const expandAll = target.closest<HTMLElement>("[data-expand-all]");
  if (expandAll?.dataset.expandAll && lib) {
    const hit = findCategory(lib, expandAll.dataset.expandAll);
    if (hit) {
      const categories: string[] = [];
      const groups: string[] = [];
      collectOutlineIds(hit.category, categories, groups);
      for (const id of categories) state.expandedCategories.add(id);
      for (const id of groups) state.collapsedGroups.delete(id);
      saveExpandedCategories();
      saveCollapsedGroups();
      refreshContent();
    }
    return;
  }

  const collapseAll = target.closest<HTMLElement>("[data-collapse-all]");
  if (collapseAll?.dataset.collapseAll && lib) {
    const hit = findCategory(lib, collapseAll.dataset.collapseAll);
    if (hit) {
      const categories: string[] = [];
      const groups: string[] = [];
      collectOutlineIds(hit.category, categories, groups);
      for (const id of categories) state.expandedCategories.delete(id);
      for (const id of groups) state.collapsedGroups.add(id);
      saveExpandedCategories();
      saveCollapsedGroups();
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

  const renameGroup = target.closest<HTMLElement>("[data-rename-group]");
  if (renameGroup?.dataset.renameGroup) {
    const id = renameGroup.dataset.renameGroup;
    const hit = lib ? findGroup(lib, id) : null;
    void (async () => {
      const name = await askText(
        t("promptRenameGroupTitle"),
        t("promptRenameGroup"),
        hit ? hit.group.name : "",
      );
      if (name) await run({ type: "group:rename", id, name });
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

  const movePageBtn = target.closest<HTMLElement>("[data-move-page]");
  if (movePageBtn?.dataset.movePage) {
    const row = movePageBtn.closest(".page-row");
    const name = row?.querySelector(".page-title")?.textContent ?? "";
    openMove("page", movePageBtn.dataset.movePage, name);
    return;
  }

  const moveGroupBtn = target.closest<HTMLElement>("[data-move-group]");
  if (moveGroupBtn?.dataset.moveGroup) {
    const group = moveGroupBtn.closest("[data-group-id]");
    const name = group?.querySelector("strong")?.textContent ?? "";
    openMove("group", moveGroupBtn.dataset.moveGroup, name);
    return;
  }

  const deletePageBtn = target.closest<HTMLElement>("[data-delete-page]");
  if (deletePageBtn?.dataset.deletePage) {
    const id = deletePageBtn.dataset.deletePage;
    openConfirm(
      { title: t("confirmDeletePageTitle"), body: t("confirmDeletePage") },
      () => void run({ type: "page:delete", id }),
    );
    return;
  }

  const deleteGroupBtn = target.closest<HTMLElement>("[data-delete-group]");
  if (deleteGroupBtn?.dataset.deleteGroup) {
    const id = deleteGroupBtn.dataset.deleteGroup;
    openConfirm(
      { title: t("confirmDeleteGroupTitle"), body: t("confirmDeleteGroup") },
      () => void run({ type: "group:delete", id }),
    );
    return;
  }

  const deleteCategoryBtn = target.closest<HTMLElement>("[data-delete-category]");
  if (deleteCategoryBtn?.dataset.deleteCategory) {
    const id = deleteCategoryBtn.dataset.deleteCategory;
    openConfirm(
      { title: t("confirmDeleteCategoryTitle"), body: t("confirmDeleteCategory") },
      () => void run({ type: "category:delete", id }),
    );
    return;
  }

  const restoreGroupBtn = target.closest<HTMLElement>("[data-restore-group]");
  if (restoreGroupBtn?.dataset.restoreGroup) {
    void run({ type: "group:restore", id: restoreGroupBtn.dataset.restoreGroup });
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
    void browser.tabs.create({ url: open.dataset.openUrl, active: true });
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
      downloadJson(serializeCategory(hit.category), `tabdrawer-${safeName}-${stamp}.json`);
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

  const [prefix, targetId] = value.split(":");
  if (!targetId) return;
  closeMove();

  if (payload.kind === "page") {
    void run({
      type: "page:move",
      id: payload.id,
      target: { kind: prefix === "grp" ? "group" : "category", id: targetId },
    });
  } else if (payload.kind === "pages") {
    const ids = selectionInViewOrder();
    void (async () => {
      const moved = await run({
        type: "pages:move",
        ids,
        target: { kind: prefix === "grp" ? "group" : "category", id: targetId },
      });
      if (moved) clearSelection();
    })();
  } else {
    void run({ type: "group:move", id: payload.id, targetCategoryId: targetId });
  }
});
