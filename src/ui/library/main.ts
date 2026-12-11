import "./style.css";
import { browser, STORAGE_KEY } from "../../platform/browser";
import { SYSTEM_CATEGORY_NAME } from "../../core/model";
import { countPages, findCategory } from "../../core/library";
import { isRestorableUrl } from "../../core/url";
import { searchPages } from "../../core/search";
import { serializeLibrary, type ImportSummary } from "../../core/export";
import { parseOneTabText, type OneTabImportSummary } from "../../core/onetab";
import { parseOneTabHtml } from "../../platform/onetab-html";
import type { Category, Group, Library, Page, TrashEntry } from "../../core/model";
import type { CaptureResult, Req, Res } from "../../shared/messages";
import { errorText, formatDate, t } from "../shared/i18n";

let lib: Library | null = null;
let selected = "all";
let query = "";
let readonly = false;
const COLLAPSED_KEY = "tabdrawer.collapsed";
const collapsed = loadCollapsed();
let searchTimer: number | undefined;
let pageCounts = new Map<string, number>();
let totalPageCount = 0;
let refreshGeneration = 0;

const tree = document.querySelector<HTMLElement>("#tree")!;
const content = document.querySelector<HTMLElement>("#content")!;
const banner = document.querySelector<HTMLElement>("#banner")!;
const search = document.querySelector<HTMLInputElement>("#search")!;
const fileInput = document.querySelector<HTMLInputElement>("#file")!;
const captureBtn = document.querySelector<HTMLButtonElement>("#capture")!;
const importBtn = document.querySelector<HTMLButtonElement>("#import")!;
const exportBtn = document.querySelector<HTMLButtonElement>("#export")!;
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

let pendingConfirm: (() => void) | null = null;

let movePayload: { kind: "page" | "group" | "category"; id: string } | null = null;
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

function loadCollapsed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

function saveCollapsed(): void {
  try {
    sessionStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
  } catch {
    // Session storage is optional.
  }
}

async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

function applyStaticText(): void {
  document.documentElement.lang = browser.i18n.getUILanguage();
  document.title = t("libraryTitle");
  search.placeholder = t("commonSearchPlaceholder");
  search.setAttribute("aria-label", t("commonSearchPlaceholder"));
  tree.setAttribute("aria-label", t("libraryCategories"));
  captureBtn.textContent = t("libraryStash");
  importBtn.textContent = t("commonImport");
  importBtn.title = t("libraryImportHint");
  exportBtn.textContent = t("commonExport");
  settingsLink.textContent = t("commonSettings");
  confirmCancel.textContent = t("commonCancel");
  summaryClose.textContent = t("commonClose");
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

function categoryLabel(category: Category): string {
  return category.is_system ? t("categoryUncategorized") : category.name;
}

function pagesLabel(count: number): string {
  return t("commonPages", [String(count)]);
}

async function refresh(clearBanner = true): Promise<void> {
  const generation = ++refreshGeneration;
  const res = await send<Library>({ type: "library:get" });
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
    h("span", {}, categoryLabel(category)),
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
      h("span", {}, t("commonTrash")),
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
  actions.append(
    h(
      "button",
      { type: "button", "data-new-subcategory": category.id, "data-write": "true" },
      t("commonNewSubcategory"),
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

  if (
    category.categories.length === 0 &&
    category.groups.length === 0 &&
    category.pages.length === 0
  ) {
    content.replaceChildren(...nodes, h("div", { class: "empty" }, t("libraryEmptyCategory")));
    return;
  }

  if (category.categories.length > 0) {
    const subcats = h("div", { class: "subcats" });
    for (const child of category.categories) {
      subcats.append(
        h(
          "button",
          {
            type: "button",
            class: "subcat",
            "data-select": child.id,
            "data-drop-cat": child.id,
          },
          h("span", {}, categoryLabel(child)),
          h("span", { class: "muted" }, pagesLabel(categoryCount(child))),
        ),
      );
    }
    nodes.push(sectionTitle(t("librarySubcategories")), subcats);
  }

  if (category.groups.length > 0) {
    const groups = h("div", { class: "group-list", "data-group-list": category.id });
    for (const group of category.groups) groups.append(renderGroup(group));
    nodes.push(sectionTitle(t("libraryGroups")), groups);
  }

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
  nodes.push(sectionTitle(t("libraryLoose")), loose);

  content.replaceChildren(...nodes);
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

  const header = h(
    "header",
    { class: "group-head", draggable: "true", "data-drag-group": group.id },
    h("span", { class: "drag-handle", "aria-hidden": "true" }, "⠿"),
    h("strong", {}, group.name),
    h("span", { class: "muted" }, pagesLabel(group.pages.length)),
    h("span", { class: "spacer" }),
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
  );

  const pages = h("ul", {
    class: "pages",
    "data-page-list": "group",
    "data-group-id": group.id,
  });
  if (group.pages.length > 0) {
    for (const page of group.pages) pages.append(renderPage(page));
  } else {
    pages.append(h("li", { class: "muted empty-row" }, t("commonEmptyGroup")));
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
    h("span", { class: "page-title" }, page.title),
    h("span", { class: "page-host" }, host),
    h("time", {}, formatDate(page.captured_at_ms)),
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
          h("strong", {}, categoryLabel(category)),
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

function openMove(kind: "page" | "group" | "category", id: string, name: string): void {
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

    if (kind === "page") {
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

async function run(req: Req): Promise<void> {
  if (readonly) return;
  const res = await send(req);
  if (!res.ok) {
    showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
    return;
  }
  await refresh();
}

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  if (!target) return;

  const select = target.closest<HTMLElement>("[data-select]");
  if (select?.dataset.select) {
    const next = select.dataset.select;
    selected = next;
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

  const newCategory = target.closest("[data-new-category]");
  if (newCategory) {
    const name = window.prompt(t("promptCategoryName"));
    if (name?.trim()) {
      void run({ type: "category:create", name, parentId: null });
    }
    return;
  }

  const newSub = target.closest<HTMLElement>("[data-new-subcategory]");
  if (newSub?.dataset.newSubcategory) {
    const name = window.prompt(t("promptSubcategoryName"));
    if (name?.trim()) {
      void run({ type: "category:create", name, parentId: newSub.dataset.newSubcategory });
    }
    return;
  }

  const renameCategory = target.closest<HTMLElement>("[data-rename-category]");
  if (renameCategory?.dataset.renameCategory) {
    const name = window.prompt(t("promptRenameCategory"));
    if (name?.trim()) {
      void run({ type: "category:rename", id: renameCategory.dataset.renameCategory, name });
    }
    return;
  }

  const renameGroup = target.closest<HTMLElement>("[data-rename-group]");
  if (renameGroup?.dataset.renameGroup) {
    const name = window.prompt(t("promptRenameGroup"));
    if (name?.trim()) {
      void run({ type: "group:rename", id: renameGroup.dataset.renameGroup, name });
    }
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
    void browser.tabs.create({ url: open.dataset.openUrl, active: true });
    return;
  }

  if (target.closest("#import")) {
    if (readonly) return;
    fileInput.click();
    return;
  }

  if (target.closest("#export") && lib) {
    const text = serializeLibrary(lib);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    anchor.href = url;
    anchor.download = `tabdrawer-${stamp}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }

  if (target.closest("#capture")) {
    if (readonly) return;
    void (async () => {
      const res = await send<CaptureResult>({ type: "capture" });
      await refresh(false);
      if (!res.ok) showBanner(t("libraryCaptureFailed", [errorText(res.code)]), true);
      else showBanner(t("libraryCaptured", [String(res.data.captured)]));
    })();
  }
});

search.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    query = search.value;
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
  renderContent();
}

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !isEditable(event.target) && !moveDialog.open) {
    event.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (event.key === "Escape" && document.activeElement === search && !moveDialog.open) {
    event.preventDefault();
    clearSearch();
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
  const categoryDrop = target.closest<HTMLElement>("[data-drop-cat]");
  const categoryRootDrop =
    dragPayload.kind === "category" && target.closest("[data-root-drop]") !== null;
  if (!pageList && !groupList && !categoryDrop && !categoryRootDrop) return;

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
  if (area === "local" && changes[STORAGE_KEY]) void refresh(false);
});

applyStaticText();
void refresh();
