import { findCategory } from "../../core/library";
import type { Category } from "../../core/model";
import { t } from "../shared/i18n";
import {
  confirmCancel,
  confirmDialog,
  confirmOk,
  confirmText,
  confirmTitle,
  h,
  moveCancel,
  moveConfirm,
  moveDialog,
  moveLabel,
  moveSelect,
  moveTitle,
  promptCancel,
  promptDialog,
  promptForm,
  promptInput,
  promptLabel,
  promptTitle,
  summaryClose,
  summaryDialog,
  summaryText,
  summaryTitle,
} from "./dom";
import { categoryLabel, collectDescendantIds, groupLabel } from "./render";
import { state } from "./state";

export type MoveKind = "page" | "group" | "category" | "pages";

let pendingConfirm: (() => void) | null = null;
let pendingPrompt: ((value: string | null) => void) | null = null;
let movePayload: { kind: MoveKind; id: string } | null = null;

export function openConfirm(
  options: { title: string; body: string; confirmText?: string },
  action: () => void,
): void {
  confirmTitle.textContent = options.title;
  confirmText.textContent = options.body;
  confirmOk.textContent = options.confirmText ?? t("commonDelete");
  pendingConfirm = action;
  confirmDialog.showModal();
}

export function openSummary(title: string, body: string): void {
  summaryTitle.textContent = title;
  summaryText.textContent = body;
  summaryDialog.showModal();
}

function finishPrompt(value: string | null): void {
  const resolve = pendingPrompt;
  pendingPrompt = null;
  promptDialog.close();
  resolve?.(value);
}

export function askText(title: string, label: string, initial = ""): Promise<string | null> {
  promptTitle.textContent = title;
  promptLabel.textContent = label;
  promptInput.value = initial;
  promptDialog.showModal();
  promptInput.focus();
  promptInput.select();
  return new Promise((resolve) => {
    pendingPrompt = resolve;
  });
}

confirmCancel.addEventListener("click", () => confirmDialog.close());
confirmOk.addEventListener("click", () => {
  const action = pendingConfirm;
  pendingConfirm = null;
  confirmDialog.close();
  action?.();
});
confirmDialog.addEventListener("close", () => {
  pendingConfirm = null;
});
summaryClose.addEventListener("click", () => summaryDialog.close());
promptCancel.addEventListener("click", () => finishPrompt(null));
promptForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = promptInput.value.trim();
  if (!value) {
    promptInput.focus();
    return;
  }
  finishPrompt(value);
});
promptDialog.addEventListener("close", () => {
  if (pendingPrompt) {
    const resolve = pendingPrompt;
    pendingPrompt = null;
    resolve(null);
  }
});

export function anyDialogOpen(): boolean {
  return [moveDialog, confirmDialog, summaryDialog, promptDialog].some((dialog) => dialog.open);
}

export function getMovePayload(): { kind: MoveKind; id: string } | null {
  return movePayload;
}

export function closeMove(): void {
  moveDialog.close();
  movePayload = null;
}

interface CategoryOption {
  category: Category;
  path: string[];
}

function flattenCategories(list: Category[], path: string[], out: CategoryOption[]): void {
  for (const category of list) {
    const next = [...path, categoryLabel(category)];
    out.push({ category, path: next });
    flattenCategories(category.categories, next, out);
  }
}

export function openMove(kind: MoveKind, id: string, name: string): void {
  const lib = state.lib;
  if (!lib) return;
  movePayload = { kind, id };
  moveTitle.textContent = t("moveDialogTitle", [name]);
  moveLabel.textContent = t("moveDialogTarget");
  moveSelect.replaceChildren();

  const blocked = new Set<string>();
  if (kind === "category") {
    const hit = findCategory(lib, id);
    if (hit) {
      blocked.add(id);
      collectDescendantIds(hit.category, blocked);
    }
    moveSelect.append(h("option", { value: "root" }, t("moveRoot")));
  }

  const categories: CategoryOption[] = [];
  flattenCategories(lib.categories, [], categories);

  for (const item of categories) {
    if (kind === "category" && blocked.has(item.category.id)) continue;

    moveSelect.append(h("option", { value: `cat:${item.category.id}` }, item.path.join(" / ")));

    if (kind === "page" || kind === "pages") {
      for (const group of item.category.groups) {
        moveSelect.append(
          h(
            "option",
            { value: `grp:${group.id}` },
            `${item.path.join(" / ")} / ${groupLabel(group)}`,
          ),
        );
      }
    }
  }

  moveConfirm.textContent = t("moveDialogConfirm");
  moveCancel.textContent = t("commonCancel");
  moveConfirm.disabled = moveSelect.options.length === 0;
  moveDialog.showModal();
}

moveCancel.addEventListener("click", () => {
  moveDialog.close();
  movePayload = null;
});
