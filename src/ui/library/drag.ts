import { findCategory } from "../../core/library";
import { t } from "../shared/i18n";
import { h } from "./dom";
import { collectDescendantIds, renderContent } from "./render";
import { clearSelection, selectionInViewOrder } from "./selection";
import { state } from "./state";
import { run } from "./sync";

type DragPayload =
  | { kind: "link"; ids: string[] }
  | { kind: "stash"; id: string }
  | { kind: "category"; id: string };

let dragPayload: DragPayload | null = null;
let dropLine: HTMLElement | null = null;
let categoryBlocked = new Set<string>();
let sourceList: HTMLElement | null = null;

function indexFrom(list: HTMLElement, y: number, selector: string): number {
  const items = Array.from(list.children).filter((element) => element.matches(selector));
  for (let index = 0; index < items.length; index += 1) {
    const element = items[index]!;
    const rect = element.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) return index;
  }
  return items.length;
}

/**
 * The no-stash list is a filtered (and possibly display-sorted) view of
 * category.links, so its drop slot is not an index in the stored array.
 * Resolve the visible drop slot against its neighbouring row instead.
 */
function categoryDropIndex(
  linkList: HTMLElement,
  categoryId: string,
  y: number,
): number | undefined {
  const lib = state.lib;
  const hit = lib ? findCategory(lib, categoryId) : null;
  if (!hit) return undefined;
  const rows = Array.from(linkList.children).filter((element): element is HTMLElement =>
    element.matches(".link-row"),
  );
  const visibleIndex = indexFrom(linkList, y, ".link-row");
  const anchor = visibleIndex < rows.length ? rows[visibleIndex] : rows[rows.length - 1];
  if (!anchor) return hit.category.links.length;
  const rawIndex = hit.category.links.findIndex((link) => link.id === anchor.dataset.linkId);
  if (rawIndex < 0) return undefined;
  return visibleIndex < rows.length ? rawIndex : rawIndex + 1;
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
  document.body.classList.remove("is-dragging");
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

function showGhost(event: DragEvent, count: number): void {
  const ghost = h("div", { class: "drag-ghost" }, t("dragMoveLinks", [String(count)]));
  document.body.append(ghost);
  event.dataTransfer?.setDragImage(ghost, 12, 12);
  window.setTimeout(() => ghost.remove(), 0);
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

  const pageRow = target.closest<HTMLElement>("[data-drag-link]");
  const stashHeader = target.closest<HTMLElement>("[data-drag-stash]");

  if (pageRow?.dataset.dragLink) {
    const id = pageRow.dataset.dragLink;
    const ids =
      state.selectedLinks.has(id) && state.selectedLinks.size > 1 ? selectionInViewOrder() : [id];
    dragPayload = { kind: "link", ids };
    sourceList = pageRow.closest<HTMLElement>("[data-link-list]");
    showGhost(event, ids.length);
  } else if (stashHeader?.dataset.dragStash) {
    dragPayload = { kind: "stash", id: stashHeader.dataset.dragStash };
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
  document.body.classList.add("is-dragging");
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
});

document.addEventListener("dragend", () => {
  dragPayload = null;
  sourceList = null;
  categoryBlocked = new Set();
  clearDragUI();
});

document.addEventListener("dragover", (event) => {
  if (!dragPayload || state.readonly) return;
  if (event.clientY < 70) window.scrollBy(0, -16);
  else if (event.clientY > window.innerHeight - 70) window.scrollBy(0, 16);

  const target = event.target as HTMLElement | null;
  if (!target) return;
  const lib = state.lib;

  const linkList = target.closest<HTMLElement>("[data-link-list]");
  const stashList = target.closest<HTMLElement>("[data-stash-list]");
  const stashDrop = target.closest<HTMLElement>("[data-drop-stash]");
  const noStashDrop = target.closest<HTMLElement>("[data-drop-nostash]");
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

  if (linkList && dragPayload.kind === "link") {
    // A display sort has no drop order to save; dragging inside the same list
    // would silently appear to do nothing. Cross-list moves are still allowed.
    if (linkList === sourceList && linkList.dataset.sortMode !== "manual") return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(linkList);
    setDropLine(linkList, indexFrom(linkList, event.clientY, ".link-row"), "li", ".link-row");
  } else if (stashList && dragPayload.kind === "stash") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(stashList);
    setDropLine(
      stashList,
      indexFrom(stashList, event.clientY, "[data-stash-id]"),
      "div",
      "[data-stash-id]",
    );
  } else if (stashDrop && dragPayload.kind === "link") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(stashDrop);
  } else if (noStashDrop && dragPayload.kind === "link") {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    highlight(noStashDrop);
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

  const linkList = target.closest<HTMLElement>("[data-link-list]");
  const stashList = target.closest<HTMLElement>("[data-stash-list]");
  const stashDrop = target.closest<HTMLElement>("[data-drop-stash]");
  const noStashDrop = target.closest<HTMLElement>("[data-drop-nostash]");
  const categoryDrop = target.closest<HTMLElement>("[data-drop-cat]");
  const categoryRootDrop =
    dragPayload.kind === "category" && target.closest("[data-root-drop]") !== null;
  if (
    !linkList &&
    !stashList &&
    !categoryDrop &&
    !categoryRootDrop &&
    !(stashDrop && dragPayload.kind === "link") &&
    !(noStashDrop && dragPayload.kind === "link")
  ) {
    return;
  }

  event.preventDefault();
  const payload = dragPayload;
  dragPayload = null;
  const originList = sourceList;
  sourceList = null;

  if (
    payload.kind === "link" &&
    linkList &&
    linkList === originList &&
    linkList.dataset.sortMode !== "manual"
  ) {
    clearDragUI();
    return;
  }

  if (payload.kind === "link" && stashDrop?.dataset.dropStash) {
    clearDragUI();
    const stashId = stashDrop.dataset.dropStash;
    const categoryId = stashDrop.dataset.categoryId;
    void (async () => {
      await run({
        type: "links:stash",
        ids: payload.ids,
        stashId,
        ...(categoryId ? { categoryId } : {}),
      });
      clearSelection();
      renderContent();
    })();
    return;
  }

  if (payload.kind === "link" && noStashDrop) {
    const categoryId = noStashDrop.dataset.categoryId;
    clearDragUI();
    void (async () => {
      await run({
        type: "links:stash",
        ids: payload.ids,
        stashId: null,
        ...(categoryId ? { categoryId } : {}),
      });
      clearSelection();
      renderContent();
    })();
    return;
  }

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

  if (linkList && payload.kind === "link") {
    if (
      originList === linkList &&
      linkList.dataset.linkList === "stash" &&
      linkList.dataset.sortMode === "manual" &&
      payload.ids.length === 1
    ) {
      const stashId = linkList.dataset.stashId;
      const categoryId = linkList.closest<HTMLElement>("[data-category-id]")?.dataset.categoryId;
      if (stashId && categoryId) {
        const index = indexFrom(linkList, event.clientY, ".link-row");
        clearDragUI();
        void (async () => {
          await run({
            type: "link:moveInStash",
            id: payload.ids[0]!,
            categoryId,
            stashId,
            index,
          });
          clearSelection();
          renderContent();
        })();
        return;
      }
    }
    const stashId =
      linkList.dataset.linkList === "stash"
        ? linkList.dataset.stashId
        : linkList.dataset.linkList === "loose"
          ? null
          : undefined;
    const categoryId = stashId
      ? linkList.closest<HTMLElement>("[data-category-id]")?.dataset.categoryId
      : linkList.dataset.categoryId;
    // The index inside a stash list is not an index in the category's links,
    // and a loose-list slot must likewise be mapped back to the full array.
    const index =
      payload.ids.length === 1 && stashId === undefined && categoryId
        ? categoryDropIndex(linkList, categoryId, event.clientY)
        : undefined;
    clearDragUI();
    if (categoryId) {
      void (async () => {
        if (stashId !== undefined) {
          // Assign the stash and move the category (when it differs) in one
          // mutation so a crash cannot leave half the selection assigned.
          await run({
            type: "links:stash",
            ids: payload.ids,
            stashId,
            categoryId,
          });
        } else if (payload.ids.length > 1) {
          await run({
            type: "links:move",
            ids: payload.ids,
            target: { kind: "category", id: categoryId },
          });
        } else {
          const id = payload.ids[0]!;
          await run({
            type: "link:move",
            id,
            target: { kind: "category", id: categoryId },
            index,
          });
        }
        clearSelection();
        renderContent();
      })();
    }
    return;
  }

  if (categoryDrop?.dataset.dropCat) {
    const id = categoryDrop.dataset.dropCat;
    clearDragUI();
    if (payload.kind === "link") {
      void (async () => {
        if (payload.ids.length > 1) {
          await run({ type: "links:move", ids: payload.ids, target: { kind: "category", id } });
        } else {
          await run({
            type: "link:move",
            id: payload.ids[0]!,
            target: { kind: "category", id },
          });
        }
        clearSelection();
        renderContent();
      })();
    } else if (payload.kind === "stash") {
      void run({ type: "stash:move", id: payload.id, targetCategoryId: id });
    }
  }
});
