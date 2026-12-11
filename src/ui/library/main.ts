import "./style.css";
import { browser, SETTINGS_KEY, STORAGE_KEY } from "../../platform/browser";
import { DEFAULT_SETTINGS } from "../../platform/settings";
import { SYSTEM_CATEGORY_NAME } from "../../core/model";
import { countPages, findCategory, findGroup } from "../../core/library";
import { isRestorableUrl } from "../../core/url";
import { searchPages } from "../../core/search";
import {
  serializeCategory,
  serializeFlatLibrary,
  serializeLibrary,
  type ImportSummary,
} from "../../core/export";
import { parseOneTabText, type OneTabImportSummary } from "../../core/onetab";
import { parseOneTabHtml } from "../../platform/onetab-html";
import type { Category, Group, Library, Page, TrashEntry } from "../../core/model";
import type { Req, Res, Settings } from "../../shared/messages";
import { getLanguage, resolveLanguage, setLanguage } from "../../shared/i18n";
import { errorText, formatDate, t } from "../shared/i18n";
import { mountBrand } from "../shared/brand";
import { icon } from "../shared/icons";
import { applyTheme } from "../shared/theme";

let lib: Library | null = null;
let settings: Settings = { ...DEFAULT_SETTINGS };
let selected = "all";
let query = "";
let readonly = false;
const selectedPages = new Set<string>();
const COLLAPSED_KEY = "tabdrawer.collapsed";
const EXPANDED_KEY = "tabdrawer.outline-expanded";
const GROUP_COLLAPSED_KEY = "tabdrawer.outline-groups-collapsed";
const collapsed = loadSavedSet(COLLAPSED_KEY);
const expandedCategories = loadSavedSet(EXPANDED_KEY);
const collapsedGroups = loadSavedSet(GROUP_COLLAPSED_KEY);
let searchTimer: number | undefined;
let pageCounts = new Map<string, number>();
let totalPageCount = 0;
let refreshGeneration = 0;

const tree = document.querySelector<HTMLElement>("#tree")!;
const content = document.querySelector<HTMLElement>("#content-body")!;
const banner = document.querySelector<HTMLElement>("#banner")!;
const search = document.querySelector<HTMLInputElement>("#search")!;
const fileInput = document.querySelector<HTMLInputElement>("#file")!;
const importBtn = document.querySelector<HTMLButtonElement>("#import")!;
const exportBtn = document.querySelector<HTMLButtonElement>("#export")!;
const exportFlatBtn = document.querySelector<HTMLButtonElement>("#export-flat")!;
const ioMenu = document.querySelector<HTMLButtonElement>("#io-menu")!;
const ioMenuList = document.querySelector<HTMLElement>("#io-menu-list")!;
const settingsLink = document.querySelector<HTMLAnchorElement>("#settings")!;
const moveDialog = document.querySelector<HTMLDialogElement>("#move-dialog")!;
const moveTitle = document.querySelector<HTMLElement>("#move-title")!;
const moveLabel = document.querySelector<HTMLElement>("#move-label")!;
const moveSelect = document.querySelector<HTMLSelectElement>("#move-select")!;
const moveCancel = document.querySelector<HTMLButtonElement>("#move-cancel")!;
const moveConfirm = document.querySelector<HTMLButtonElement>("#move-confirm")!;
const confirmDialog = document.querySelector<HTMLDialogElement>("#confirm-dialog")!;
const confirmTitle = document.querySelector<HTMLElement>("#confirm-title")!;
const confirmText = document.querySelector<HTMLElement>("#confirm-text")!;
const confirmCancel = document.querySelector<HTMLButtonElement>("#confirm-cancel")!;
const confirmOk = document.querySelector<HTMLButtonElement>("#confirm-ok")!;
const summaryDialog = document.querySelector<HTMLDialogElement>("#summary-dialog")!;
const summaryTitle = document.querySelector<HTMLElement>("#summary-title")!;
const summaryText = document.querySelector<HTMLElement>("#summary-text")!;
const summaryClose = document.querySelector<HTMLButtonElement>("#summary-close")!;
const promptDialog = document.querySelector<HTMLDialogElement>("#prompt-dialog")!;
const promptForm = document.querySelector<HTMLFormElement>("#prompt-form")!;
const promptTitle = document.querySelector<HTMLElement>("#prompt-title")!;
const promptLabel = document.querySelector<HTMLElement>("#prompt-label")!;
const promptInput = document.querySelector<HTMLInputElement>("#prompt-input")!;
const promptCancel = document.querySelector<HTMLButtonElement>("#prompt-cancel")!;
const promptOk = document.querySelector<HTMLButtonElement>("#prompt-ok")!;
const selectionBar = document.querySelector<HTMLElement>("#selection-bar")!;
const selectionCount = document.querySelector<HTMLElement>("#selection-count")!;
const selectAllPages = document.querySelector<HTMLInputElement>("#select-all-pages")!;
const selectionMove = document.querySelector<HTMLButtonElement>("#selection-move")!;
const selectionDelete = document.querySelector<HTMLButtonElement>("#selection-delete")!;
const selectionClear = document.querySelector<HTMLButtonElement>("#selection-clear")!;
const brand = document.querySelector<HTMLElement>("#brand")!;

let pendingConfirm: (() => void) | null = null;
let pendingPrompt: ((value: string | null) => void) | null = null;
let lastPageCheckId: string | null = null;

type MoveKind = "page" | "group" | "category" | "pages";
let movePayload: { kind: MoveKind; id: string } | null = null;
let dragPayload: { kind: "page" | "group" | "category"; id: string } | null = null;
let dropLine: HTMLElement | null = null;
let categoryBlocked = new Set<string>();

type Child = Node | string | null | undefined;

function h<K extends keyof HTMLElementTagNameMap>(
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

function loadSavedSet(key: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

function saveSet(key: string, values: Set<string>): void {
  try {
    sessionStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // Session storage is optional.
  }
}

function saveCollapsed(): void {
  saveSet(COLLAPSED_KEY, collapsed);
}

function saveExpandedCategories(): void {
  saveSet(EXPANDED_KEY, expandedCategories);
}

function saveCollapsedGroups(): void {
  saveSet(GROUP_COLLAPSED_KEY, collapsedGroups);
}

async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

function applyStaticText(): void {
  document.documentElement.lang = getLanguage() === "zh_CN" ? "zh-CN" : "en";
  document.title = t("libraryTitle");
  search.placeholder = t("commonSearchPlaceholder");
  search.setAttribute("aria-label", t("commonSearchPlaceholder"));
  tree.setAttribute("aria-label", t("libraryCategories"));
  ioMenu.textContent = t("commonImportExport");
  importBtn.textContent = t("commonImport");
  importBtn.title = t("libraryImportHint");
  exportBtn.textContent = t("commonExport");
  exportFlatBtn.textContent = t("commonExportFlat");
  exportFlatBtn.title = t("commonExportFlatHint");
  exportFlatBtn.setAttribute("aria-label", t("commonExportFlatHint"));
  settingsLink.textContent = t("commonSettings");
  confirmCancel.textContent = t("commonCancel");
  summaryClose.textContent = t("commonClose");
  promptCancel.textContent = t("commonCancel");
  promptOk.textContent = t("commonConfirm");
  selectionMove.textContent = t("commonMove");
  selectionDelete.textContent = t("commonDelete");
  selectionClear.textContent = t("selectionClear");
  selectAllPages.setAttribute("aria-label", t("selectionSelectAll"));
  brand.setAttribute("aria-label", "TabDrawer");
}

function showBanner(text: string, danger = false): void {
  banner.textContent = text;
  banner.hidden = false;
  banner.classList.toggle("danger", danger);
}

function showReadonlyBanner(code: string): void {
  const retry = h("button", { type: "button" }, t("commonRetry"));
  retry.addEventListener("click", () => void refresh());
  const raw = h("button", { type: "button" }, t("libraryExportRaw"));
  raw.addEventListener("click", () => void exportRaw());

  banner.replaceChildren(
    h("span", {}, t("libraryReadonly", [code])),
    h("div", { class: "banner-actions" }, retry, raw),
  );
  banner.hidden = false;
  banner.classList.add("danger");
}

async function exportRaw(): Promise<void> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const text = JSON.stringify(stored[STORAGE_KEY] ?? null, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  anchor.href = url;
  anchor.download = `tabdrawer-raw-${stamp}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function hideBanner(): void {
  banner.hidden = true;
}

function downloadJson(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function setIoMenu(open: boolean, focusFirst = false): void {
  ioMenuList.hidden = !open;
  ioMenu.setAttribute("aria-expanded", String(open));
  if (open && focusFirst) {
    ioMenuList.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }
}

function closeIoMenu(): void {
  if (!ioMenuList.hidden) setIoMenu(false);
}

ioMenu.addEventListener("click", (event) => {
  event.stopPropagation();
  setIoMenu(ioMenuList.hasAttribute("hidden"));
});
ioMenuList.addEventListener("click", () => setIoMenu(false));

function visiblePageChecks(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>("[data-page-check]"));
}

function visiblePageIds(): string[] {
  return visiblePageChecks()
    .map((element) => element.dataset.pageCheck)
    .filter((id): id is string => Boolean(id));
}

function syncPageCheckboxes(): void {
  for (const element of visiblePageChecks()) {
    const id = element.dataset.pageCheck;
    if (id) element.checked = selectedPages.has(id);
  }
}

function updateGroupChecks(): void {
  document.querySelectorAll<HTMLInputElement>("[data-group-check]").forEach((element) => {
    const group = element.closest(".group");
    if (!group) return;
    const pages = Array.from(group.querySelectorAll<HTMLInputElement>("[data-page-check]"));
    const selected = pages.filter(
      (page) => page.dataset.pageCheck && selectedPages.has(page.dataset.pageCheck),
    ).length;
    element.checked = pages.length > 0 && selected === pages.length;
    element.indeterminate = selected > 0 && selected < pages.length;
    element.disabled = readonly || pages.length === 0;
  });
}

function updateSelectionBar(): void {
  const checks = visiblePageChecks();
  const visible = checks.length;
  const selectedVisible = checks.filter(
    (element) => element.dataset.pageCheck && selectedPages.has(element.dataset.pageCheck),
  ).length;

  selectionBar.hidden = visible === 0 && selectedPages.size === 0;
  if (selectionBar.hidden) return;
  selectionBar.classList.toggle("has-selection", selectedVisible > 0);

  selectAllPages.disabled = visible === 0 || readonly;
  selectAllPages.checked = visible > 0 && selectedVisible === visible;
  selectAllPages.indeterminate = selectedVisible > 0 && selectedVisible < visible;
  selectionCount.textContent =
    selectedVisible === 0
      ? t("selectionSelectAllCount", [String(visible)])
      : t("selectionCount", [String(selectedVisible), String(visible)]);

  selectionMove.disabled = readonly || selectedVisible === 0;
  selectionDelete.disabled = readonly || selectedVisible === 0;
  selectionClear.disabled = selectedVisible === 0;
  updateGroupChecks();
}

function clearSelection(): void {
  selectedPages.clear();
  lastPageCheckId = null;
  syncPageCheckboxes();
  updateSelectionBar();
}

function pruneSelectionToVisible(): void {
  if (selectedPages.size === 0) {
    updateSelectionBar();
    return;
  }
  const visible = new Set(visiblePageIds());
  for (const id of [...selectedPages]) {
    if (!visible.has(id)) selectedPages.delete(id);
  }
  updateSelectionBar();
}

function categoryLabel(category: Category): string {
  return category.is_system ? t("categoryUncategorized") : category.name;
}

function pagesLabel(count: number): string {
  return t("commonPages", [String(count)]);
}

async function refresh(clearBanner = true): Promise<void> {
  const generation = ++refreshGeneration;
  let res: Res<Library>;
  try {
    res = await send<Library>({ type: "library:get" });
  } catch {
    if (generation !== refreshGeneration) return;
    readonly = true;
    showReadonlyBanner("E_STORAGE_READ");
    applyReadonly();
    return;
  }
  if (generation !== refreshGeneration) return;

  if (!res.ok) {
    readonly = true;
    showReadonlyBanner(res.code);
    applyReadonly();
    return;
  }
  readonly = false;
  lib = res.data;
  if (clearBanner) hideBanner();
  render();
}

function render(): void {
  if (!lib) return;
  rebuildCounts();
  renderTree();
  renderContent();
  pruneSelectionToVisible();
  applyReadonly();
}

function refreshContent(): void {
  renderContent();
  pruneSelectionToVisible();
  applyReadonly();
}

function rebuildCounts(): void {
  pageCounts = new Map();
  totalPageCount = 0;
  if (!lib) return;

  const walk = (categories: Category[]): number => {
    let total = 0;
    for (const category of categories) {
      let count = category.pages.length;
      for (const group of category.groups) count += group.pages.length;
      count += walk(category.categories);
      pageCounts.set(category.id, count);
      total += count;
    }
    return total;
  };

  totalPageCount = walk(lib.categories);
}

function categoryCount(category: Category): number {
  return pageCounts.get(category.id) ?? countPages(category);
}

function applyReadonly(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-write]").forEach((element) => {
    element.disabled = readonly || element.dataset.emptyRestore === "true";
  });
}

function treeItem(category: Category, depth: number): HTMLElement {
  const hasChildren = category.categories.length > 0;
  const isCollapsed = collapsed.has(category.id);
  const attrs: Record<string, string | boolean> = {
    type: "button",
    class: `tree-item ${selected === category.id ? "is-active" : ""} ${
      category.is_system ? "is-system" : ""
    }`,
    "data-select": category.id,
    "data-drop-cat": category.id,
    "data-depth": String(depth),
  };
  if (!category.is_system) {
    attrs.draggable = "true";
    attrs["data-drag-category"] = category.id;
  }

  const main = h(
    "button",
    attrs,
    h("span", { class: "type-icon type-category" }, icon("folder")),
    h("span", { class: "tree-name" }, categoryLabel(category)),
    h("span", { class: "count" }, String(categoryCount(category))),
  );

  const toggle = hasChildren
    ? h(
        "button",
        {
          type: "button",
          class: "twisty",
          "data-toggle-category": category.id,
          "aria-expanded": String(!isCollapsed),
          "aria-label": t("treeToggle"),
        },
        isCollapsed ? "▸" : "▾",
      )
    : h("span", { class: "twisty", "aria-hidden": "true" });

  return h("div", { class: "tree-row", style: `--depth:${depth}` }, toggle, main);
}

function renderTree(): void {
  if (!lib) return;
  const nodes: Array<Node | string> = [];

  nodes.push(
    h(
      "button",
      {
        type: "button",
        class: `tree-item ${selected === "all" ? "is-active" : ""}`,
        "data-select": "all",
      },
      h("span", {}, t("commonAll")),
      h("span", { class: "count" }, String(totalPageCount)),
    ),
  );

  const walk = (categories: Category[], depth: number): void => {
    for (const category of categories) {
      nodes.push(treeItem(category, depth));
      if (!collapsed.has(category.id)) walk(category.categories, depth + 1);
    }
  };
  walk(lib.categories, 0);

  nodes.push(
    h("div", { class: "tree-root-zone", "data-root-drop": "true" }, t("treeRootZone")),
    h(
      "button",
      {
        type: "button",
        class: `tree-item trash-item ${selected === "trash" ? "is-active" : ""}`,
        "data-select": "trash",
      },
      h("span", { class: "type-icon type-trash" }, icon("trash")),
      h("span", { class: "tree-name" }, t("commonTrash")),
      h("span", { class: "count" }, String(lib.trash.length)),
    ),
    h(
      "button",
      {
        type: "button",
        class: "tree-new",
        "data-new-category": "true",
        "data-write": "true",
      },
      t("commonNewCategory"),
    ),
  );

  tree.replaceChildren(...nodes);
}

function sectionTitle(text: string): HTMLHeadingElement {
  return h("h2", { class: "section-title" }, text);
}

function renderContent(): void {
  if (!lib) return;
  if (query.trim()) {
    content.replaceChildren(renderSearch());
    return;
  }
  if (selected === "trash") {
    content.replaceChildren(renderTrash());
    return;
  }
  if (selected === "all") {
    content.replaceChildren(renderOverview());
    return;
  }

  const hit = findCategory(lib, selected);
  if (!hit) {
    selected = "all";
    content.replaceChildren(renderOverview());
    return;
  }

  const category = hit.category;
  const actions = h("div", { class: "actions" });
  if (categoryHasChildren(category)) {
    actions.append(
      h("button", { type: "button", "data-expand-all": category.id }, t("libraryExpandAll")),
      h("button", { type: "button", "data-collapse-all": category.id }, t("libraryCollapseAll")),
    );
  }
  actions.append(
    h(
      "button",
      { type: "button", "data-new-subcategory": category.id, "data-write": "true" },
      t("commonNewSubcategory"),
    ),
    h(
      "button",
      { type: "button", "data-export-category": category.id },
      t("libraryExportCategory"),
    ),
  );
  if (!category.is_system) {
    actions.append(
      h(
        "button",
        { type: "button", "data-move-category": category.id, "data-write": "true" },
        t("commonMove"),
      ),
      h(
        "button",
        { type: "button", "data-rename-category": category.id, "data-write": "true" },
        t("commonRename"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "danger",
          "data-delete-category": category.id,
          "data-write": "true",
        },
        t("commonDelete"),
      ),
    );
  }

  const nodes: Array<Node | string> = [
    h(
      "div",
      { class: "content-head" },
      h("div", { class: "crumbs" }, hit.path.map(categoryLabel).join(" / ")),
      actions,
    ),
  ];

  if (!categoryHasChildren(category)) {
    content.replaceChildren(...nodes, h("div", { class: "empty" }, t("libraryEmptyCategory")));
    return;
  }

  nodes.push(renderOutlineChildren(category, true));
  content.replaceChildren(...nodes);
}

function categoryHasChildren(category: Category): boolean {
  return category.categories.length > 0 || category.groups.length > 0 || category.pages.length > 0;
}

function collectOutlineIds(
  category: Category,
  categories: string[],
  groups: string[],
  includeSelf = false,
): void {
  if (includeSelf) categories.push(category.id);
  for (const child of category.categories) {
    categories.push(child.id);
    collectOutlineIds(child, categories, groups);
  }
  for (const group of category.groups) groups.push(group.id);
}

function renderCategoryBranch(category: Category): HTMLElement {
  const expanded = expandedCategories.has(category.id);
  const expandable = categoryHasChildren(category);
  const row = h(
    "div",
    {
      class: "outline-row",
      draggable: "true",
      "data-drag-category": category.id,
      "data-drop-cat": category.id,
    },
    h("span", { class: "drag-handle", "aria-hidden": "true" }, "⠿"),
    expandable
      ? h(
          "button",
          {
            type: "button",
            class: "twisty",
            "data-toggle-outline": category.id,
            "aria-expanded": String(expanded),
            "aria-label": t("treeToggle"),
          },
          expanded ? "▾" : "▸",
        )
      : h("span", { class: "twisty", "aria-hidden": "true" }),
    h("span", { class: "type-icon type-category" }, icon("folder")),
    h(
      "button",
      { type: "button", class: "outline-name", "data-select": category.id },
      categoryLabel(category),
    ),
    h("span", { class: "muted" }, pagesLabel(categoryCount(category))),
  );

  const block = h("div", { class: "outline-cat" }, row);
  if (expandable && expanded) block.append(renderOutlineChildren(category, false));
  return block;
}

function renderOutlineChildren(category: Category, withHeadings: boolean): HTMLElement {
  const body = h("div", { class: "outline-children" });
  const heading = (text: string): HTMLHeadingElement => {
    const element = sectionTitle(text);
    if (!withHeadings) element.classList.add("compact");
    return element;
  };

  if (category.categories.length > 0) {
    body.append(heading(t("librarySubcategories")));
    for (const child of category.categories) body.append(renderCategoryBranch(child));
  }

  if (category.groups.length > 0) {
    body.append(heading(t("libraryGroups")));
    const groups = h("div", { class: "group-list", "data-group-list": category.id });
    for (const group of category.groups) groups.append(renderGroup(group));
    body.append(groups);
  }

  body.append(heading(t("libraryLoose")));
  const loose = h("ul", {
    class: "pages",
    "data-page-list": "category",
    "data-category-id": category.id,
  });
  if (category.pages.length > 0) {
    for (const page of category.pages) loose.append(renderPage(page));
  } else {
    loose.append(h("li", { class: "muted empty-row" }, t("commonNoLoose")));
  }
  body.append(loose);

  return body;
}

function renderGroup(group: Group): HTMLElement {
  const restoreAttrs: Record<string, string | boolean> = {
    type: "button",
    "data-restore-group": group.id,
    "data-write": "true",
  };
  if (group.pages.length === 0) {
    restoreAttrs.disabled = "true";
    restoreAttrs["data-empty-restore"] = "true";
  }

  const collapsed = collapsedGroups.has(group.id);
  const header = h(
    "header",
    { class: "group-head", draggable: "true", "data-drag-group": group.id },
    h("span", { class: "drag-handle", "aria-hidden": "true" }, "⠿"),
    h(
      "div",
      { class: "group-title" },
      group.pages.length > 0
        ? h(
            "button",
            {
              type: "button",
              class: "twisty",
              "data-toggle-group": group.id,
              "aria-expanded": String(!collapsed),
              "aria-label": t("treeToggle"),
            },
            collapsed ? "▸" : "▾",
          )
        : h("span", { class: "twisty", "aria-hidden": "true" }),
      group.pages.length > 0 && !collapsed
        ? h("input", {
            type: "checkbox",
            class: "group-check",
            "data-group-check": group.id,
            "aria-label": t("selectionSelectGroup"),
          })
        : null,
      h("span", { class: "type-icon type-group" }, icon("stack")),
      h("strong", { title: group.name }, group.name),
      h("span", { class: "muted" }, pagesLabel(group.pages.length)),
    ),
    h(
      "div",
      { class: "group-actions" },
      h("button", restoreAttrs, t("commonRestore")),
      h(
        "button",
        { type: "button", "data-move-group": group.id, "data-write": "true" },
        t("commonMove"),
      ),
      h(
        "button",
        { type: "button", "data-rename-group": group.id, "data-write": "true" },
        t("commonRename"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "danger",
          "data-delete-group": group.id,
          "data-write": "true",
        },
        t("commonDelete"),
      ),
    ),
  );

  const pages = h("ul", {
    class: "pages",
    "data-page-list": "group",
    "data-group-id": group.id,
  });
  if (group.pages.length === 0) {
    pages.append(h("li", { class: "muted empty-row" }, t("commonEmptyGroup")));
  } else if (!collapsed) {
    for (const page of group.pages) pages.append(renderPage(page));
  }

  return h("section", { class: "group", "data-group-id": group.id }, header, pages);
}

function renderPage(page: Page): HTMLLIElement {
  let host = page.url;
  try {
    host = new URL(page.url).host;
  } catch {
    // keep raw url
  }

  const attrs: Record<string, string | boolean> = {
    class: "page-row",
    draggable: "true",
    "data-drag-page": page.id,
  };
  if (isRestorableUrl(page.url)) attrs["data-open-url"] = page.url;

  return h(
    "li",
    attrs,
    h("span", { class: "drag-handle", "aria-hidden": "true" }, "⠿"),
    h(
      "label",
      { class: "page-check-hit", "data-page-check-hit": "true" },
      h("input", {
        type: "checkbox",
        class: "page-check",
        "data-page-check": page.id,
        "data-write": "true",
        "aria-label": page.title,
        checked: selectedPages.has(page.id),
      }),
    ),
    h("span", { class: "type-icon type-page" }, icon("globe")),
    h(
      "div",
      { class: "page-main" },
      h("span", { class: "page-title", title: page.title }, page.title),
      h(
        "div",
        { class: "page-meta" },
        h("span", { class: "page-host" }, host),
        h("time", {}, formatDate(page.captured_at_ms)),
      ),
    ),
    h(
      "div",
      { class: "page-actions" },
      h(
        "button",
        { type: "button", "data-move-page": page.id, "data-write": "true" },
        t("commonMove"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "danger",
          "data-delete-page": page.id,
          "data-write": "true",
        },
        t("commonDelete"),
      ),
    ),
  );
}

function renderOverview(): HTMLElement {
  const fragment = document.createDocumentFragment();
  fragment.append(sectionTitle(t("libraryTopLevel")));
  const overview = h("div", { class: "overview" });
  if (lib) {
    for (const category of lib.categories) {
      const count = categoryCount(category);
      const meta =
        category.categories.length > 0
          ? t("libraryCategoryMetaSubs", [String(count), String(category.categories.length)])
          : t("libraryCategoryMeta", [String(count)]);
      overview.append(
        h(
          "button",
          { type: "button", class: "card", "data-select": category.id },
          h(
            "span",
            { class: "card-head" },
            h("span", { class: "type-icon type-category" }, icon("folder")),
            h("strong", {}, categoryLabel(category)),
          ),
          h("span", { class: "muted" }, meta),
        ),
      );
    }
  }
  fragment.append(overview);
  return fragment as unknown as HTMLElement;
}

function renderSearch(): HTMLElement {
  if (!lib) return h("div", {});
  const hits = searchPages(lib, query);
  if (hits.length === 0) {
    return h("div", { class: "empty" }, t("librarySearchEmpty", [query]));
  }

  const results = h("div", { class: "search-results" });
  for (const hit of hits) {
    const path = [
      ...hit.categoryPath.map((name) =>
        name === SYSTEM_CATEGORY_NAME ? t("categoryUncategorized") : name,
      ),
      hit.groupName ?? t("libraryLoose"),
    ].join(" / ");

    results.append(
      h(
        "div",
        { class: "search-row" },
        h("span", { class: "type-icon type-page" }, icon("globe")),
        h(
          "div",
          { class: "search-main" },
          h("strong", {}, hit.page.title),
          h("span", { class: "muted" }, path),
        ),
        isRestorableUrl(hit.page.url)
          ? h("button", { type: "button", "data-open-url": hit.page.url }, t("commonOpen"))
          : null,
      ),
    );
  }
  return results;
}

function renderTrash(): HTMLElement {
  if (!lib) return h("div", {});
  if (lib.trash.length === 0) {
    return h(
      "div",
      { class: "empty" },
      t("libraryTrashEmpty"),
      h("br"),
      h("span", { class: "muted" }, t("libraryTrashRetention")),
    );
  }

  const fragment = document.createDocumentFragment();
  fragment.append(
    h(
      "div",
      { class: "content-head" },
      h("div", { class: "crumbs" }, t("commonTrash")),
      h(
        "div",
        { class: "actions" },
        h(
          "button",
          {
            type: "button",
            class: "danger",
            "data-empty-trash": "true",
            "data-write": "true",
          },
          t("libraryTrashEmptyButton"),
        ),
      ),
    ),
    h("p", { class: "muted" }, t("libraryTrashRetention")),
  );

  const list = h("div", { class: "trash-list" });
  for (const entry of lib.trash) {
    const meta = t("libraryTrashMeta", [
      formatDate(entry.deleted_at_ms),
      String(trashPageCount(entry)),
    ]);
    list.append(
      h(
        "div",
        { class: "trash-row" },
        h(
          "span",
          {
            class: `type-icon ${
              entry.kind === "page"
                ? "type-page"
                : entry.kind === "group"
                  ? "type-group"
                  : "type-category"
            }`,
          },
          icon(entry.kind === "page" ? "globe" : entry.kind === "group" ? "stack" : "folder"),
        ),
        h("span", { class: "kind" }, trashKind(entry)),
        h(
          "div",
          { class: "search-main" },
          h("strong", {}, trashName(entry)),
          h("span", { class: "muted" }, meta),
        ),
        h(
          "button",
          {
            type: "button",
            "data-restore-trash": entry.id,
            "data-write": "true",
          },
          t("commonRestore"),
        ),
      ),
    );
  }
  fragment.append(list);
  return fragment as unknown as HTMLElement;
}

function trashKind(entry: TrashEntry): string {
  if (entry.kind === "page") return t("libraryTrashKindPage");
  if (entry.kind === "group") return t("libraryTrashKindGroup");
  return t("libraryTrashKindCategory");
}

function trashName(entry: TrashEntry): string {
  if (entry.kind === "page") return (entry.item as Page).title;
  if (entry.kind === "group") return (entry.item as Group).name;
  const category = entry.item as Category;
  return category.is_system ? categoryLabel(category) : category.name;
}

function trashPageCount(entry: TrashEntry): number {
  if (entry.kind === "page") return 1;
  if (entry.kind === "group") return (entry.item as Group).pages.length;
  return countPages(entry.item as Category);
}

function openConfirm(
  options: { title: string; body: string; confirmText?: string },
  action: () => void,
): void {
  confirmTitle.textContent = options.title;
  confirmText.textContent = options.body;
  confirmOk.textContent = options.confirmText ?? t("commonDelete");
  pendingConfirm = action;
  confirmDialog.showModal();
}

function openSummary(title: string, body: string): void {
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

function askText(title: string, label: string, initial = ""): Promise<string | null> {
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

function collectDescendantIds(category: Category, out: Set<string>): void {
  for (const child of category.categories) {
    out.add(child.id);
    collectDescendantIds(child, out);
  }
}

function openMove(kind: MoveKind, id: string, name: string): void {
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
          h("option", { value: `grp:${group.id}` }, `${item.path.join(" / ")} / ${group.name}`),
        );
      }
    }
  }

  moveConfirm.textContent = t("moveDialogConfirm");
  moveCancel.textContent = t("commonCancel");
  moveConfirm.disabled = moveSelect.options.length === 0;
  moveDialog.showModal();
}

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

async function run(req: Req): Promise<boolean> {
  if (readonly) return false;
  const res = await send(req);
  if (!res.ok) {
    showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
    return false;
  }
  await refresh();
  return true;
}

function selectAllVisible(): void {
  for (const id of visiblePageIds()) selectedPages.add(id);
  lastPageCheckId = null;
  syncPageCheckboxes();
  updateSelectionBar();
}

function applyPageSelection(target: HTMLInputElement, shift: boolean): void {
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
        if (checked) selectedPages.add(pageId);
        else selectedPages.delete(pageId);
      }
      lastPageCheckId = id;
      syncPageCheckboxes();
      updateSelectionBar();
      return;
    }
  }

  if (checked) selectedPages.add(id);
  else selectedPages.delete(id);
  lastPageCheckId = id;
  updateSelectionBar();
}

function anyDialogOpen(): boolean {
  return [moveDialog, confirmDialog, summaryDialog, promptDialog].some((dialog) => dialog.open);
}

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  if (!target) return;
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
      for (const id of visiblePageIds()) selectedPages.add(id);
    } else {
      for (const id of visiblePageIds()) selectedPages.delete(id);
    }
    lastPageCheckId = null;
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
        if (checked) selectedPages.add(id);
        else selectedPages.delete(id);
      }
      syncPageCheckboxes();
      updateSelectionBar();
    }
    return;
  }

  if (target.closest("#selection-move")) {
    if (selectedPages.size > 0) {
      openMove("pages", "", t("selectionMoveTitle", [String(selectedPages.size)]));
    }
    return;
  }

  if (target.closest("#selection-delete")) {
    const ids = [...selectedPages];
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
    selected = next;
    clearSelection();
    if (next !== "all" && next !== "trash" && lib) {
      const hit = findCategory(lib, next);
      if (hit) {
        for (const ancestor of hit.path.slice(0, -1)) collapsed.delete(ancestor.id);
        saveCollapsed();
      }
    }
    query = "";
    search.value = "";
    render();
    return;
  }

  const toggleCategory = target.closest<HTMLElement>("[data-toggle-category]");
  if (toggleCategory?.dataset.toggleCategory) {
    const id = toggleCategory.dataset.toggleCategory;
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    saveCollapsed();
    renderTree();
    return;
  }

  const toggleOutline = target.closest<HTMLElement>("[data-toggle-outline]");
  if (toggleOutline?.dataset.toggleOutline) {
    const id = toggleOutline.dataset.toggleOutline;
    if (expandedCategories.has(id)) expandedCategories.delete(id);
    else expandedCategories.add(id);
    saveExpandedCategories();
    refreshContent();
    return;
  }

  const toggleGroup = target.closest<HTMLElement>("[data-toggle-group]");
  if (toggleGroup?.dataset.toggleGroup) {
    const id = toggleGroup.dataset.toggleGroup;
    if (collapsedGroups.has(id)) collapsedGroups.delete(id);
    else collapsedGroups.add(id);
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
      for (const id of categories) expandedCategories.add(id);
      for (const id of groups) collapsedGroups.delete(id);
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
      for (const id of categories) expandedCategories.delete(id);
      for (const id of groups) collapsedGroups.add(id);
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

  if (target.closest("#import")) {
    if (readonly) return;
    fileInput.click();
    return;
  }

  const exportCategoryBtn = target.closest<HTMLElement>("[data-export-category]");
  if (exportCategoryBtn?.dataset.exportCategory && lib) {
    const hit = findCategory(lib, exportCategoryBtn.dataset.exportCategory);
    if (hit) {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
      const safeName =
        categoryLabel(hit.category)
          .replace(/[\\/:*?"<>|]+/g, "-")
          .trim() || "category";
      downloadJson(serializeCategory(hit.category), `tabdrawer-${safeName}-${stamp}.json`);
    }
    return;
  }

  if (target.closest("#export") && lib) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    downloadJson(serializeLibrary(lib), `tabdrawer-${stamp}.json`);
    return;
  }

  if (target.closest("#export-flat") && lib) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    downloadJson(serializeFlatLibrary(lib), `tabdrawer-flat-${stamp}.json`);
    return;
  }
});

search.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    query = search.value;
    clearSelection();
    renderContent();
  }, 150);
});

search.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    if (!lib) return;
    const hit = searchPages(lib, search.value)[0];
    if (hit && isRestorableUrl(hit.page.url)) {
      void browser.tabs.create({ url: hit.page.url, active: true });
    }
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
  query = "";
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
    return;
  }
  if (event.key === "/" && !isEditable(event.target) && !anyDialogOpen()) {
    event.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (event.key === "Escape" && !anyDialogOpen()) {
    if (selectedPages.size > 0) {
      event.preventDefault();
      clearSelection();
      return;
    }
    if (document.activeElement === search) {
      event.preventDefault();
      clearSearch();
    }
  }
});

fileInput.addEventListener("change", () => {
  if (readonly) return;
  const file = fileInput.files?.[0];
  if (!file) return;
  void (async () => {
    fileInput.value = "";
    if (file.size > 20 * 1024 * 1024) {
      showBanner(t("libraryImportFailed", [errorText("E_FILE_TOO_LARGE")]), true);
      return;
    }

    const text = await file.text();
    const fileName = file.name.toLowerCase();
    const isJson = fileName.endsWith(".json") || text.trimStart().startsWith("{");

    let response: Res<unknown>;
    let oneTab = false;

    if (isJson) {
      response = await send({ type: "import:json", text });
    } else {
      const nameFor = (index: number) => t("oneTabGroupName", [String(index)]);
      const looksHtml =
        /<a\b/i.test(text) || fileName.endsWith(".html") || fileName.endsWith(".htm");
      const parsed = looksHtml ? parseOneTabHtml(text, nameFor) : parseOneTabText(text, nameFor);

      if (parsed.total === 0) {
        await refresh(false);
        showBanner(t("libraryImportFailed", [errorText("E_IMPORT_EMPTY")]), true);
        return;
      }

      oneTab = true;
      response = await send({
        type: "import:onetab",
        groups: parsed.groups,
        skipped: parsed.skipped,
      });
    }

    await refresh(false);
    if (!response.ok) {
      showBanner(t("libraryImportFailed", [errorText(response.code)]), true);
      return;
    }

    if (!oneTab) {
      const summary = response.data as ImportSummary;
      openSummary(
        t("importSummaryTitle"),
        t("libraryImportSummary", [
          String(summary.categories),
          String(summary.groups),
          String(summary.pages),
          String(summary.skipped),
        ]),
      );
      return;
    }

    const summary = response.data as OneTabImportSummary;
    openSummary(
      t("importSummaryTitle"),
      summary.skipped > 0
        ? t("libraryOneTabSkipped", [
            String(summary.groups),
            String(summary.pages),
            String(summary.skipped),
          ])
        : t("libraryOneTabDone", [String(summary.groups), String(summary.pages)]),
    );
  })();
});

moveCancel.addEventListener("click", () => {
  moveDialog.close();
  movePayload = null;
});

moveConfirm.addEventListener("click", () => {
  if (!movePayload) return;
  const payload = movePayload;
  const value = moveSelect.value;

  if (payload.kind === "category") {
    moveDialog.close();
    movePayload = null;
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
  moveDialog.close();
  movePayload = null;

  if (payload.kind === "page") {
    void run({
      type: "page:move",
      id: payload.id,
      target: { kind: prefix === "grp" ? "group" : "category", id: targetId },
    });
  } else if (payload.kind === "pages") {
    const ids = [...selectedPages];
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

document.addEventListener("dragstart", (event) => {
  if (readonly) {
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
  if (!dragPayload || readonly) return;

  const target = event.target as HTMLElement | null;
  if (!target) return;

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

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[STORAGE_KEY]) void refresh(false);
  if (changes[SETTINGS_KEY]) {
    void (async () => {
      const res = await send<Settings>({ type: "settings:get" });
      if (!res.ok) return;
      const next = res.data;
      const languageChanged = next.language !== settings.language;
      settings = next;
      applyTheme(next.theme);
      if (languageChanged) location.reload();
    })();
  }
});

async function boot(): Promise<void> {
  mountBrand(brand);
  try {
    const res = await send<Settings>({ type: "settings:get" });
    if (res.ok) settings = res.data;
  } catch {
    // Keep defaults; the library itself can still load.
  }
  setLanguage(resolveLanguage(settings.language, browser.i18n.getUILanguage()));
  applyTheme(settings.theme);
  applyStaticText();
  updateSelectionBar();
  await refresh();
  if (!window.matchMedia("(pointer: coarse)").matches) search.focus();
}

void boot();
