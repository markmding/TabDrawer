import { findCategory, countPages } from "../../core/library";
import type { Category, Group, Page, TrashEntry } from "../../core/model";
import { searchPages } from "../../core/search";
import { isRestorableUrl } from "../../core/url";
import { formatDateTime, formatTimestamp, t } from "../shared/i18n";
import { icon } from "../shared/icons";
import { content, h, selectionBar, tree } from "./dom";
import { state } from "./state";

export function categoryLabel(category: Category): string {
  // Data never carries a language: an empty name means "use the UI default".
  const name = category.name.trim();
  if (name) return name;
  return category.is_system ? t("categoryUncategorized") : t("libraryUntitled");
}

export function groupLabel(group: Group): string {
  return group.name.trim() || t("libraryUntitled");
}

export function pagesLabel(count: number): string {
  return t("commonPages", [String(count)]);
}

function categoryHasChildren(category: Category): boolean {
  return category.categories.length > 0 || category.groups.length > 0 || category.pages.length > 0;
}

export function collectOutlineIds(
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

export function collectDescendantIds(category: Category, out: Set<string>): void {
  for (const child of category.categories) {
    out.add(child.id);
    collectDescendantIds(child, out);
  }
}

function sectionTitle(text: string): HTMLHeadingElement {
  return h("h2", { class: "section-title" }, text);
}

export function rebuildCounts(): void {
  state.pageCounts = new Map();
  state.totalPageCount = 0;
  const lib = state.lib;
  if (!lib) return;

  const walk = (categories: Category[]): number => {
    let total = 0;
    for (const category of categories) {
      let count = category.pages.length;
      for (const group of category.groups) count += group.pages.length;
      count += walk(category.categories);
      state.pageCounts.set(category.id, count);
      total += count;
    }
    return total;
  };

  state.totalPageCount = walk(lib.categories);
}

export function categoryCount(category: Category): number {
  return state.pageCounts.get(category.id) ?? countPages(category);
}

function treeItem(category: Category, depth: number): HTMLElement {
  const hasChildren = category.categories.length > 0;
  const isCollapsed = state.collapsed.has(category.id);
  const attrs: Record<string, string | boolean> = {
    type: "button",
    class: `tree-item ${state.selected === category.id ? "is-active" : ""} ${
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

export function renderTree(): void {
  const lib = state.lib;
  if (!lib) return;
  const nodes: Array<Node | string> = [
    h(
      "div",
      { class: "side-head" },
      h("span", { class: "side-title" }, t("libraryCategories")),
      h(
        "button",
        {
          type: "button",
          class: "icon-btn",
          "data-new-category": "true",
          "data-write": "true",
          title: t("commonNewCategory"),
          "aria-label": t("commonNewCategory"),
        },
        "+",
      ),
    ),
  ];

  nodes.push(
    h(
      "button",
      {
        type: "button",
        class: `tree-item ${state.selected === "all" ? "is-active" : ""}`,
        "data-select": "all",
        "data-root-drop": "true",
      },
      h("span", {}, t("commonAll")),
      h("span", { class: "count" }, String(state.totalPageCount)),
    ),
  );

  const walk = (categories: Category[], depth: number): void => {
    for (const category of categories) {
      nodes.push(treeItem(category, depth));
      if (!state.collapsed.has(category.id)) walk(category.categories, depth + 1);
    }
  };
  walk(lib.categories, 0);

  nodes.push(
    h(
      "button",
      {
        type: "button",
        class: `tree-item trash-item ${state.selected === "trash" ? "is-active" : ""}`,
        "data-select": "trash",
      },
      h("span", { class: "type-icon type-trash" }, icon("trash")),
      h("span", { class: "tree-name" }, t("commonTrash")),
      h("span", { class: "count" }, String(lib.trash.length)),
    ),
  );

  tree.replaceChildren(...nodes);
}

export function renderContent(): void {
  const lib = state.lib;
  if (!lib) return;
  // The selection bar belongs to the second level of the content header; detach
  // it first so views without link selection do not keep a stale copy around.
  selectionBar.remove();
  if (state.query.trim()) {
    content.replaceChildren(renderSearch());
    return;
  }
  if (state.selected === "trash") {
    content.replaceChildren(renderTrash());
    return;
  }
  if (state.selected === "all") {
    content.replaceChildren(renderOverview());
    return;
  }

  const hit = findCategory(lib, state.selected);
  if (!hit) {
    state.selected = "all";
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
      { class: "content-top" },
      h(
        "div",
        { class: "content-head" },
        h("div", { class: "crumbs" }, hit.path.map(categoryLabel).join(" / ")),
        h(
          "div",
          { class: "head-row" },
          h("h1", { class: "content-title" }, categoryLabel(category)),
          h(
            "span",
            { class: "content-meta" },
            t("libraryCategoryMetaSubs", [
              String(categoryCount(category)),
              String(category.categories.length),
            ]),
          ),
          actions,
        ),
      ),
      selectionBar,
    ),
  ];

  if (!categoryHasChildren(category)) {
    content.replaceChildren(...nodes, h("div", { class: "empty" }, t("libraryEmptyCategory")));
    return;
  }

  nodes.push(renderOutlineChildren(category, true));
  content.replaceChildren(...nodes);
}

function renderCategoryBranch(category: Category): HTMLElement {
  const expanded = state.expandedCategories.has(category.id);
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

  const collapsed = state.collapsedGroups.has(group.id);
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
      h("strong", { title: groupLabel(group) }, groupLabel(group)),
      h("span", { class: "muted" }, pagesLabel(group.pages.length)),
    ),
    h(
      "div",
      { class: "group-actions" },
      h(
        "button",
        {
          ...restoreAttrs,
          class: "icon-action",
          title: t("commonRestore"),
          "aria-label": t("commonRestore"),
        },
        icon("external"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-move-group": group.id,
          "data-write": "true",
          title: t("commonMove"),
          "aria-label": t("commonMove"),
        },
        icon("move"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-rename-group": group.id,
          "data-write": "true",
          title: t("commonRename"),
          "aria-label": t("commonRename"),
        },
        icon("pencil"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action danger",
          "data-delete-group": group.id,
          "data-write": "true",
          title: t("commonDelete"),
          "aria-label": t("commonDelete"),
        },
        icon("trash"),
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
        checked: state.selectedPages.has(page.id),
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
        h(
          "time",
          {
            datetime: new Date(page.captured_at_ms).toISOString(),
            title: formatDateTime(page.captured_at_ms),
          },
          formatTimestamp(page.captured_at_ms),
        ),
      ),
    ),
    h(
      "div",
      { class: "page-actions" },
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-move-page": page.id,
          "data-write": "true",
          title: t("commonMove"),
          "aria-label": t("commonMove"),
        },
        icon("move"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action danger",
          "data-delete-page": page.id,
          "data-write": "true",
          title: t("commonDelete"),
          "aria-label": t("commonDelete"),
        },
        icon("trash"),
      ),
    ),
  );
}

function renderOverview(): HTMLElement {
  const fragment = document.createDocumentFragment();
  fragment.append(sectionTitle(t("libraryTopLevel")));
  const overview = h("div", { class: "overview" });
  const lib = state.lib;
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
  const lib = state.lib;
  if (!lib) return h("div", {});
  const hits = searchPages(lib, state.query);
  if (hits.length === 0) {
    return h("div", { class: "empty" }, t("librarySearchEmpty", [state.query]));
  }

  const results = h("div", { class: "search-results" });
  for (const hit of hits) {
    const path = [
      ...hit.categoryPath.map((node) => (node.is_system ? t("categoryUncategorized") : node.name)),
      hit.groupName ? hit.groupName.trim() || t("libraryUntitled") : t("libraryLoose"),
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
  const lib = state.lib;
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
      formatTimestamp(entry.deleted_at_ms),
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
  if (entry.kind === "group") return groupLabel(entry.item as Group);
  const category = entry.item as Category;
  return categoryLabel(category);
}

function trashPageCount(entry: TrashEntry): number {
  if (entry.kind === "page") return 1;
  if (entry.kind === "group") return (entry.item as Group).pages.length;
  return countPages(entry.item as Category);
}
