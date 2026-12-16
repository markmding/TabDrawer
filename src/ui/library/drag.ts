import { findCategory } from "../../core/library";
import { h } from "./dom";
import { collectDescendantIds } from "./render";
import { state } from "./state";
import { run } from "./sync";

let dragPayload: { kind: "page" | "group" | "category"; id: string } | null = null;
let dropLine: HTMLElement | null = null;
let categoryBlocked = new Set<string>();

function indexFrom(list: HTMLElement, y: number, selector: string): number {
  const items = Array.from(list.children).filter((element) => element.matches(selector));
  for (let index = 0; index < items.length; index += 1) {
    const element = items[index]!;
    const rect = element.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) return index;
  }
  return items.length;
}

function clearDragUI(): void {
  if (dropLine) {
    dropLine.remove();
    dropLine = null;
  }
  document.querySelectorAll(".drop-target").forEach((element) => {
    element.classList.remove("drop-target");
  });
  document.body.classList.remove("category-drag");
}

function highlight(element: HTMLElement): void {
  if (dropLine) {
    dropLine.remove();
    dropLine = null;
  }
  document.querySelectorAll(".drop-target").forEach((item) => {
    item.classList.remove("drop-target");
  });
  element.classList.add("drop-target");
}

function setTreeLine(item: HTMLElement, position: "before" | "after"): void {
  if (dropLine) dropLine.remove();
  document.querySelectorAll(".drop-target").forEach((element) => {
    element.classList.remove("drop-target");
  });
  const line = h("div", { class: "drop-line tree-line" });
  const row = item.closest(".tree-row") ?? item;
  row.parentElement?.insertBefore(line, position === "before" ? row : row.nextSibling);
  dropLine = line;
}

function setDropLine(list: HTMLElement, index: number, tag: "li" | "div", selector: string): void {
  if (dropLine) dropLine.remove();
  const line = h(tag, { class: "drop-line" });
  line.setAttribute("aria-hidden", "true");
  const items = Array.from(list.children).filter((element) => element.matches(selector));
  list.insertBefore(line, items[index] ?? null);
  dropLine = line;
}

document.addEventListener("dragstart", (event) => {
  if (state.readonly) {
    event.preventDefault();
    return;
  }
  const target = event.target as HTMLElement | null;
  if (!target) {
    event.preventDefault();
    return;
  }

  const categoryItem = target.closest<HTMLElement>("[data-drag-category]");
  if (target.closest("button") && !categoryItem) {
    event.preventDefault();
    return;
  }

  const pageRow = target.closest<HTMLElement>("[data-drag-page]");
  const groupHeader = target.closest<HTMLElement>("[data-drag-group]");

  if (pageRow?.dataset.dragPage) {
    dragPayload = { kind: "page", id: pageRow.dataset.dragPage };
  } else if (groupHeader?.dataset.dragGroup) {
    dragPayload = { kind: "group", id: groupHeader.dataset.dragGroup };
  } else if (categoryItem?.dataset.dragCategory) {
    const id = categoryItem.dataset.dragCategory;
    dragPayload = { kind: "category", id };
    categoryBlocked = new Set([id]);
    const lib = state.lib;
    if (lib) {
      const hit = findCategory(lib, id);
      if (hit) collectDescendantIds(hit.category, categoryBlocked);
    }
    document.body.classList.add("category-drag");
  } else {
    return;
  }

  event.dataTransfer?.setData("text/plain", JSON.stringify(dragPayload));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
});

document.addEventListener("dragend", () => {
  dragPayload = null;
  categoryBlocked = new Set();
  clearDragUI();
});

document.addEventListener("dragover", (event) => {
  if (!dragPayload || state.readonly) return;

  const target = event.target as HTMLElement | null;
  if (!target) return;
  const lib = state.lib;

  const pageList = target.closest<HTMLElement>("[data-page-list]");
  const groupList = target.closest<HTMLElement>("[data-group-list]");
  const groupHead = target.closest<HTMLElement>("[data-drag-group]");
  const categoryDrop = target.closest<HTMLElement>("[data-drop-cat]");

  if (dragPayload.kind === "category") {
    const rootZone = target.closest<HTMLElement>("[data-root-drop]");
    if (rootZone) {
      event.preventDefault();
      highlight(rootZone);
      return;
    }

    const catItem = target.closest<HTMLElement>("[data-drop-cat]");
    const targetId = catItem?.dataset.dropCat;
    if (
      !catItem ||
      !targetId ||
      targetId === dragPayload.id ||
      categoryBlocked.has(targetId) ||
      !lib
    ) {
      return;
    }

    const targetCategory = findCategory(lib, targetId)?.category;
    const rect = catItem.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    event.preventDefault();

    if (!targetCategory?.is_system && ratio < 0.25) {
      setTreeLine(catItem, "before");
    } else if (!targetCategory?.is_system && ratio > 0.75) {
      setTreeLine(catItem, "after");
    } else {
      highlight(catItem);
    }
    return;
  }

  if (pageList && dragPayload.kind === "page") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(pageList);
    setDropLine(pageList, indexFrom(pageList, event.clientY, ".page-row"), "li", ".page-row");
  } else if (groupList && dragPayload.kind === "group") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(groupList);
    setDropLine(
      groupList,
      indexFrom(groupList, event.clientY, "[data-group-id]"),
      "div",
      "[data-group-id]",
    );
  } else if (groupHead && dragPayload.kind === "page") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(groupHead);
  } else if (categoryDrop) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(categoryDrop);
  }
});

document.addEventListener("drop", (event) => {
  if (!dragPayload) return;

  const target = event.target as HTMLElement | null;
  if (!target) return;
  const lib = state.lib;

  const pageList = target.closest<HTMLElement>("[data-page-list]");
  const groupList = target.closest<HTMLElement>("[data-group-list]");
  const groupHead = target.closest<HTMLElement>("[data-drag-group]");
  const categoryDrop = target.closest<HTMLElement>("[data-drop-cat]");
  const categoryRootDrop =
    dragPayload.kind === "category" && target.closest("[data-root-drop]") !== null;
  if (
    !pageList &&
    !groupList &&
    !categoryDrop &&
    !categoryRootDrop &&
    !(groupHead && dragPayload.kind === "page")
  ) {
    return;
  }

  event.preventDefault();
  const payload = dragPayload;
  dragPayload = null;

  if (payload.kind === "category") {
    const rootZone = target.closest<HTMLElement>("[data-root-drop]");
    if (rootZone) {
      clearDragUI();
      categoryBlocked = new Set();
      void run({ type: "category:move", id: payload.id, target: { kind: "root" } });
      return;
    }

    const catItem = target.closest<HTMLElement>("[data-drop-cat]");
    const targetId = catItem?.dataset.dropCat;
    if (!catItem || !targetId || !lib || targetId === payload.id || categoryBlocked.has(targetId)) {
      clearDragUI();
      categoryBlocked = new Set();
      return;
    }

    const targetCategory = findCategory(lib, targetId)?.category;
    const rect = catItem.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    clearDragUI();
    categoryBlocked = new Set();

    if (targetCategory?.is_system || (ratio >= 0.25 && ratio <= 0.75)) {
      void run({
        type: "category:move",
        id: payload.id,
        target: { kind: "category", id: targetId },
      });
      return;
    }

    const hit = findCategory(lib, targetId);
    if (!hit) return;
    const parentId = hit.parent?.id ?? null;
    const index = hit.index + (ratio > 0.75 ? 1 : 0);
    void run({
      type: "category:move",
      id: payload.id,
      target: parentId ? { kind: "category", id: parentId } : { kind: "root" },
      index,
    });
    return;
  }

  if (pageList && payload.kind === "page") {
    const index = indexFrom(pageList, event.clientY, ".page-row");
    const kind = pageList.dataset.pageList === "group" ? "group" : "category";
    const id = kind === "group" ? pageList.dataset.groupId : pageList.dataset.categoryId;
    clearDragUI();
    if (id) {
      void run({ type: "page:move", id: payload.id, target: { kind, id }, index });
    }
    return;
  }

  if (groupHead && payload.kind === "page") {
    const id = groupHead.dataset.dragGroup;
    clearDragUI();
    if (id) {
      void run({ type: "page:move", id: payload.id, target: { kind: "group", id } });
    }
    return;
  }

  if (groupList && payload.kind === "group") {
    const index = indexFrom(groupList, event.clientY, "[data-group-id]");
    const id = groupList.dataset.groupList;
    clearDragUI();
    if (id) {
      void run({ type: "group:move", id: payload.id, targetCategoryId: id, index });
    }
    return;
  }

  if (categoryDrop?.dataset.dropCat) {
    const id = categoryDrop.dataset.dropCat;
    clearDragUI();
    if (payload.kind === "page") {
      void run({ type: "page:move", id: payload.id, target: { kind: "category", id } });
    } else if (payload.kind === "group") {
      void run({ type: "group:move", id: payload.id, targetCategoryId: id });
    }
  }
});
