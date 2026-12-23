import { stampFile } from "../../core/datetime";
import { serializeCategory } from "../../core/export";
import { findCategory, findLink, findStash } from "../../core/library";
import { t } from "../shared/i18n";
import { collectCategoryLinkIds, confirmRefreshIcons } from "./actions";
import { askText, openConfirm, openMove } from "./dialogs";
import { contextMenu, h } from "./dom";
import { downloadJson } from "./download";
import { openEditLink } from "./edit";
import { categoryLabel, renderContent } from "./render";
import { clearSelection, selectionInViewOrder } from "./selection";
import { state } from "./state";
import { openLinkById, run } from "./sync";

interface MenuItem {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  action: () => void;
}

export function closeContextMenu(): void {
  contextMenu.hidden = true;
  contextMenu.replaceChildren();
}

function showMenu(x: number, y: number, items: MenuItem[]): void {
  contextMenu.replaceChildren(
    ...items.map((item) => {
      const button = h(
        "button",
        { type: "button", class: item.danger ? "danger" : "" },
        item.label,
      );
      button.disabled = Boolean(item.disabled);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        closeContextMenu();
        if (!item.disabled) item.action();
      });
      return button;
    }),
  );
  contextMenu.hidden = false;
  const rect = contextMenu.getBoundingClientRect();
  contextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  contextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
}

function linkMenu(linkId: string, event: MouseEvent): void {
  const lib = state.lib;
  if (!lib) return;
  const link = findLink(lib, linkId)?.link;
  if (!link) return;
  if (!state.selectedLinks.has(linkId)) {
    clearSelection();
    state.selectedLinks.add(linkId);
    renderContent();
  }
  const ids = selectionInViewOrder();
  showMenu(event.clientX, event.clientY, [
    {
      label: t("commonOpen"),
      action: () => {
        openLinkById(linkId);
      },
    },
    {
      label: t("commonEdit"),
      disabled: ids.length !== 1,
      action: () => openEditLink(linkId),
    },
    {
      label: t("libraryRefreshIcons"),
      action: () => confirmRefreshIcons(ids),
    },
    {
      label: t("commonCopyLink"),
      action: () => void navigator.clipboard?.writeText(link.url),
    },
    {
      label: t("commonMoveToCategory"),
      action: () =>
        openMove("links", "", t("selectionMoveTitle", [String(ids.length)]), "category"),
    },
    {
      label: t("commonAddToStash"),
      action: () => openMove("links", "", t("selectionMoveTitle", [String(ids.length)]), "stash"),
    },
    {
      label: t("commonRemoveFromStash"),
      action: () => {
        void (async () => {
          await run({ type: "links:stash", ids, stashId: null });
          clearSelection();
          renderContent();
        })();
      },
    },
    {
      label: t("commonDelete"),
      danger: true,
      action: () =>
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
        ),
    },
  ]);
}

/** Virtual blocks expose only the link's own open and star actions. */
function virtualLinkMenu(linkId: string, event: MouseEvent): void {
  const lib = state.lib;
  if (!lib) return;
  const link = findLink(lib, linkId)?.link;
  if (!link) return;
  const starred = (link.starred_at_ms ?? 0) > 0;
  showMenu(event.clientX, event.clientY, [
    { label: t("commonOpen"), action: () => void openLinkById(linkId) },
    {
      label: t(starred ? "linkUnstar" : "linkStar"),
      action: () => void run({ type: "link:star", id: linkId, starred: !starred }),
    },
  ]);
}

/** Duplicate rows edit one real link: the view itself never takes a selection. */
function duplicateLinkMenu(linkId: string, event: MouseEvent): void {
  const lib = state.lib;
  if (!lib) return;
  const link = findLink(lib, linkId)?.link;
  if (!link) return;
  const starred = (link.starred_at_ms ?? 0) > 0;
  showMenu(event.clientX, event.clientY, [
    { label: t("commonOpen"), action: () => void openLinkById(linkId) },
    { label: t("commonEdit"), action: () => openEditLink(linkId) },
    {
      label: t(starred ? "linkUnstar" : "linkStar"),
      action: () => void run({ type: "link:star", id: linkId, starred: !starred }),
    },
    {
      label: t("commonCopyLink"),
      action: () => void navigator.clipboard?.writeText(link.url),
    },
    {
      label: t("commonMoveToCategory"),
      action: () => openMove("link", linkId, link.title, "category"),
    },
    {
      label: t("commonAddToStash"),
      action: () => openMove("link", linkId, link.title, "stash"),
    },
    {
      label: t("commonRemoveFromStash"),
      action: () => void run({ type: "link:stash", id: linkId, stashId: null }),
    },
    {
      label: t("commonDelete"),
      danger: true,
      action: () =>
        openConfirm(
          {
            title: t("confirmDeleteLinkTitle"),
            body: t("confirmDeleteLink"),
            confirmText: t("commonDelete"),
          },
          () => void run({ type: "link:delete", id: linkId }),
        ),
    },
  ]);
}

function stashMenu(stashId: string, event: MouseEvent): void {
  const lib = state.lib;
  if (!lib) return;
  const hit = findStash(lib, stashId);
  if (!hit) return;
  const name = hit.stash.name;
  showMenu(event.clientX, event.clientY, [
    { label: t("commonOpenAll"), action: () => void run({ type: "stash:open", id: stashId }) },
    {
      label: t("stashRename"),
      action: () => {
        void (async () => {
          const next = await askText(t("promptRenameStashTitle"), t("promptRenameStash"), name);
          if (next) await run({ type: "stash:rename", id: stashId, name: next });
        })();
      },
    },
    {
      label: t("stashMove"),
      action: () => openMove("stash", stashId, name),
    },
    {
      label: t("stashUnstash"),
      action: () =>
        openConfirm(
          {
            title: t("stashUnstashTitle"),
            body: t("stashUnstashBody"),
            confirmText: t("commonUnstash"),
          },
          () => void run({ type: "stash:unstash", id: stashId }),
        ),
    },
    {
      label: t("stashDelete"),
      danger: true,
      action: () =>
        openConfirm(
          {
            title: t("confirmDeleteStashTitle"),
            body: t("confirmDeleteStash"),
            confirmText: t("commonDelete"),
          },
          () => void run({ type: "stash:delete", id: stashId }),
        ),
    },
  ]);
}

function categoryMenu(categoryId: string, event: MouseEvent): void {
  const lib = state.lib;
  if (!lib) return;
  const hit = findCategory(lib, categoryId);
  if (!hit) return;
  const name = categoryLabel(hit.category);
  showMenu(event.clientX, event.clientY, [
    {
      label: t("commonNewSubcategory"),
      action: () => {
        void (async () => {
          const next = await askText(t("promptSubcategoryTitle"), t("promptSubcategoryName"));
          if (next) await run({ type: "category:create", name: next, parentId: categoryId });
        })();
      },
    },
    {
      label: t("libraryExportCategory"),
      action: () => {
        const stamp = stampFile(Date.now());
        const safeName = name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "category";
        downloadJson(
          serializeCategory(hit.category, lib.stashes),
          `tabdrawer-${safeName}-${stamp}.json`,
        );
      },
    },
    {
      label: t("libraryRefreshIcons"),
      action: () => confirmRefreshIcons(collectCategoryLinkIds(hit.category)),
    },
    ...(hit.category.is_system
      ? []
      : [
          {
            label: t("commonRename"),
            action: () => {
              void (async () => {
                const next = await askText(
                  t("promptRenameCategoryTitle"),
                  t("promptRenameCategory"),
                  hit.category.name,
                );
                if (next) await run({ type: "category:rename", id: categoryId, name: next });
              })();
            },
          },
          {
            label: t("commonMove"),
            action: () => openMove("category", categoryId, name),
          },
          {
            label: t("commonDelete"),
            danger: true,
            action: () =>
              openConfirm(
                {
                  title: t("confirmDeleteCategoryTitle"),
                  body: t("confirmDeleteCategory"),
                  confirmText: t("commonDelete"),
                },
                () => void run({ type: "category:delete", id: categoryId }),
              ),
          },
        ]),
  ]);
}

export function handleContextMenu(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const row = target.closest<HTMLElement>(".link-row");
  if (row) {
    const id = row.dataset.linkId || row.dataset.dragLink;
    if (!id) return;
    event.preventDefault();
    if (row.classList.contains("virtual-row")) {
      if (row.dataset.editableVirtual === "true") duplicateLinkMenu(id, event);
      else virtualLinkMenu(id, event);
    } else linkMenu(id, event);
    return;
  }
  const stashHead = target.closest<HTMLElement>(".stash-head");
  if (stashHead?.dataset.dropStash) {
    event.preventDefault();
    stashMenu(stashHead.dataset.dropStash, event);
    return;
  }
  const stashLeaf = target.closest<HTMLElement>("[data-select-stash]");
  if (stashLeaf?.dataset.selectStash) {
    event.preventDefault();
    stashMenu(stashLeaf.dataset.selectStash, event);
    return;
  }
  const treeItem = target.closest<HTMLElement>("[data-select]");
  if (
    treeItem?.dataset.select &&
    treeItem.dataset.select !== "all" &&
    treeItem.dataset.select !== "trash"
  ) {
    event.preventDefault();
    categoryMenu(treeItem.dataset.select, event);
  }
}

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element) || !event.target.closest("#context-menu")) {
    closeContextMenu();
  }
});
window.addEventListener("resize", closeContextMenu);
document.addEventListener("scroll", closeContextMenu, true);
