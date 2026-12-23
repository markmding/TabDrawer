import { findCategory, countLinks, totalLinks } from "../../core/library";
import { findDuplicateGroups, type DuplicateLinkEntry } from "../../core/duplicates";
import type { Category, Library, Link, Stash, TrashEntry } from "../../core/model";
import { searchLinks } from "../../core/search";
import { LINK_SORT_FIELDS, sortLinks, type LinkSortState } from "../../core/sort";
import { rankOpenCounts } from "../../core/stats";
import { isRestorableUrl, sanitizeFaviconUrl } from "../../core/url";
import { formatTimestamp, t } from "../shared/i18n";
import { icon, PRESET_ICON_NAMES, type IconName } from "../shared/icons";
import { contentHeader } from "./content-header";
import { content, h, selectionBar, tree } from "./dom";
import { updateSelectionBar } from "./selection";
import {
  categorySortKey,
  DUPLICATES_VIEW,
  sortStateFor,
  STARRED_VIEW,
  stashSortKey,
  state,
  TOP_VIEW,
} from "./state";
import { renderStatsPage } from "./stats-view";
import { loadTop10Stats } from "./top10";

export function categoryLabel(category: Category): string {
  // Data never carries a language: an empty name means "use the UI default".
  const name = category.name.trim();
  if (name) return name;
  return category.is_system ? t("categoryUncategorized") : t("libraryUntitled");
}

export function stashLabel(stash: Stash): string {
  return stash.name.trim() || t("libraryUntitled");
}

export function linksLabel(count: number): string {
  return t("commonLinks", [String(count)]);
}

function categoryHasChildren(category: Category): boolean {
  return category.categories.length > 0 || category.links.length > 0;
}

/** Stash ids referenced by links directly inside this category, newest first. */
function stashesIn(category: Category): Stash[] {
  const lib = state.lib;
  if (!lib) return [];
  const used = new Set<string>();
  for (const link of category.links) if (link.stash_id) used.add(link.stash_id);
  return lib.stashes.filter((stash) => used.has(stash.id)).sort((a, b) => b.at_ms - a.at_ms);
}

function linksOfStash(category: Category, stashId: string): Link[] {
  return category.links.filter((link) => link.stash_id === stashId);
}

export function linksWithoutStash(category: Category): Link[] {
  const lib = state.lib;
  const known = new Set(lib ? lib.stashes.map((stash) => stash.id) : []);
  return category.links.filter((link) => !link.stash_id || !known.has(link.stash_id));
}

export function collectOutlineIds(
  category: Category,
  categories: string[],
  stashes: string[],
  includeSelf = false,
): void {
  if (includeSelf) categories.push(category.id);
  for (const child of category.categories) {
    categories.push(child.id);
    collectOutlineIds(child, categories, stashes);
  }
  for (const link of category.links) {
    if (link.stash_id) stashes.push(link.stash_id);
  }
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
  state.linkCounts = new Map();
  state.totalLinkCount = 0;
  const lib = state.lib;
  if (!lib) return;

  const walk = (categories: Category[]): number => {
    let total = 0;
    for (const category of categories) {
      const count = category.links.length + walk(category.categories);
      state.linkCounts.set(category.id, count);
      total += count;
    }
    return total;
  };

  state.totalLinkCount = walk(lib.categories);
}

export function categoryCount(category: Category): number {
  return state.linkCounts.get(category.id) ?? countLinks(category);
}

function treeItem(category: Category, depth: number): HTMLElement {
  const hasChildren = categoryHasChildren(category);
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
    h(
      "span",
      { class: `type-icon type-category${category.is_system ? " type-virtual" : ""}` },
      icon(category.is_system ? "help" : "folder"),
    ),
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

  const add = h(
    "button",
    {
      type: "button",
      class: "tree-add",
      "data-new-subcategory": category.id,
      "data-write": "true",
      title: t("commonNewSubcategory"),
      "aria-label": t("commonNewSubcategory"),
    },
    "+",
  );

  return h("div", { class: "tree-row", style: `--depth:${depth}` }, toggle, main, add);
}

function treeVirtualItem(
  view: string,
  label: string,
  iconName: IconName,
  iconClass: string,
  count: number,
): HTMLElement {
  return h(
    "div",
    { class: "tree-row", style: "--depth:0" },
    h("span", { class: "twisty", "aria-hidden": "true" }),
    h(
      "button",
      {
        type: "button",
        class: `tree-item${state.selected === view ? " is-active" : ""}`,
        "data-select": view,
      },
      h("span", { class: `type-icon ${iconClass}` }, icon(iconName)),
      h("span", { class: "tree-name" }, label),
      h("span", { class: "count" }, String(count)),
    ),
  );
}

/** A stash is a leaf in the sidebar: selecting it opens its category. */
function treeStashItem(
  category: Category,
  stash: Stash,
  depth: number,
  count: number,
): HTMLElement {
  const item = h(
    "button",
    {
      type: "button",
      class: "tree-item stash-item",
      "data-select-stash": stash.id,
      "data-category-id": category.id,
    },
    h("span", { class: "type-icon type-stash" }, icon("stack")),
    h("span", { class: "tree-name" }, stashLabel(stash)),
    h("span", { class: "count" }, String(count)),
  );

  return h(
    "div",
    { class: "tree-row", style: `--depth:${depth}` },
    h("span", { class: "twisty", "aria-hidden": "true" }),
    item,
  );
}

export function renderTree(): void {
  const lib = state.lib;
  if (!lib) return;
  const nodes: Array<Node | string> = [];

  nodes.push(
    h(
      "div",
      { class: "tree-row", style: "--depth:0" },
      h("span", { class: "twisty", "aria-hidden": "true" }),
      h(
        "button",
        {
          type: "button",
          class: `tree-item ${state.selected === "all" ? "is-active" : ""}`,
          "data-select": "all",
          "data-root-drop": "true",
        },
        h("span", { class: "tree-name" }, t("libraryAllCategories")),
        h("span", { class: "count" }, String(state.totalLinkCount)),
      ),
      h(
        "button",
        {
          type: "button",
          class: "tree-add",
          "data-new-category": "true",
          "data-write": "true",
          title: t("commonNewCategory"),
          "aria-label": t("commonNewCategory"),
        },
        "+",
      ),
    ),
  );

  if (state.settings.showStarred) {
    const starred = starredEntries(collectLibraryLinkEntries(lib));
    if (starred.length > 0) {
      nodes.push(
        treeVirtualItem(STARRED_VIEW, t("libraryStarred"), "star", "type-starred", starred.length),
      );
    }
  }

  if (state.settings.showTop10) {
    const ranked = rankedTopEntries(collectLibraryLinkEntries(lib));
    if (ranked.length > 0) {
      nodes.push(
        treeVirtualItem(TOP_VIEW, t("libraryTop10Title"), "star", "type-virtual", ranked.length),
      );
    }
  }

  const walk = (categories: Category[], depth: number, skip?: Category): void => {
    for (const category of categories) {
      if (category !== skip) nodes.push(treeItem(category, depth));
      if (!state.collapsed.has(category.id)) {
        walk(category.categories, depth + 1);
        for (const stash of stashesIn(category)) {
          nodes.push(
            treeStashItem(category, stash, depth + 1, linksOfStash(category, stash.id).length),
          );
        }
      }
    }
  };

  if (state.settings.detectDuplicates) {
    const duplicateGroups = findDuplicateGroups(lib);
    if (duplicateGroups.length > 0) {
      const duplicateLinks = duplicateGroups.reduce(
        (total, group) => total + group.entries.length,
        0,
      );
      nodes.push(
        treeVirtualItem(
          DUPLICATES_VIEW,
          t("libraryDuplicatesTitle"),
          "copy",
          "type-duplicates",
          duplicateLinks,
        ),
      );
    }
  }

  const system = lib.categories.find((category) => category.is_system);
  const showSystem = system !== undefined && categoryCount(system) > 0;
  if (system && showSystem) {
    nodes.push(treeItem(system, 0));
    // The system row moves to the top of the virtual block, but its children
    // and stashes must stay underneath it in the sidebar tree.
    walk([system], 0, system);
  }

  walk(
    lib.categories.filter((category) => !category.is_system),
    0,
  );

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
  nodes.push(
    h(
      "button",
      {
        type: "button",
        class: `tree-item stats-item ${state.selected === "stats" ? "is-active" : ""}`,
        "data-select": "stats",
      },
      h("span", { class: "type-icon type-stats" }, icon("chart")),
      h("span", { class: "tree-name" }, t("statsTitle")),
    ),
  );

  tree.replaceChildren(...nodes);
}

const PRESET_ICONS = new Set<string>(PRESET_ICON_NAMES);

function iconButton(
  attrs: Record<string, string | boolean>,
  label: string,
  name: IconName,
): HTMLButtonElement {
  return h(
    "button",
    { type: "button", class: "icon-action", title: label, "aria-label": label, ...attrs },
    icon(name),
  );
}

function contentTop(header: HTMLElement): HTMLElement {
  const top = h("div", { class: "content-top" });
  if (state.selectedLinks.size > 0) {
    selectionBar.hidden = false;
    top.append(selectionBar);
    updateSelectionBar();
  } else {
    top.append(header);
  }
  return top;
}

function linkIconElement(link: Link): HTMLElement {
  const wrap = h("span", { class: "link-icon type-link" });
  if (link.icon && PRESET_ICONS.has(link.icon)) {
    wrap.append(icon(link.icon as IconName));
    return wrap;
  }
  const faviconUrl = sanitizeFaviconUrl(link.favicon_url);
  if (faviconUrl) {
    const img = document.createElement("img");
    img.className = "link-favicon";
    img.alt = "";
    img.loading = "lazy";
    img.src = faviconUrl;
    img.addEventListener("error", () => img.replaceWith(icon("globe")));
    wrap.append(img);
    return wrap;
  }
  wrap.append(icon("globe"));
  return wrap;
}

function starButton(link: Link): HTMLButtonElement {
  const on = (link.starred_at_ms ?? 0) > 0;
  const label = on ? t("linkUnstar") : t("linkStar");
  return h(
    "button",
    {
      type: "button",
      class: `icon-action star-btn${on ? " is-on" : ""}`,
      "data-star-link": link.id,
      "data-write": "true",
      "aria-pressed": String(on),
      "aria-label": label,
      title: label,
    },
    icon("star"),
  );
}

function linkHost(link: Link): string {
  try {
    return new URL(link.url).host;
  } catch {
    return link.url;
  }
}

interface LibraryLinkEntry {
  link: Link;
  /** Localized category path, e.g. "Work / Frontend". */
  path: string;
}

/** All live links with their category path, in tree order. */
function collectLibraryLinkEntries(lib: Library): LibraryLinkEntry[] {
  const entries: LibraryLinkEntry[] = [];
  const walk = (category: Category, parents: string[]): void => {
    const path = [...parents, categoryLabel(category)].join(" / ");
    for (const link of category.links) entries.push({ link, path });
    const childParents = [...parents, categoryLabel(category)];
    for (const child of category.categories) walk(child, childParents);
  };
  for (const category of lib.categories) walk(category, []);
  return entries;
}

function rankedTopEntries(entries: LibraryLinkEntry[]) {
  if (
    !state.settings.showTop10 ||
    !state.top10StatsLoaded ||
    state.top10StatsError ||
    !state.top10Stats
  ) {
    return [];
  }
  const byId = new Map(entries.map((entry) => [entry.link.id, entry] as const));
  const ranked = rankOpenCounts(state.top10Stats).flatMap((row) => {
    const entry = byId.get(row.id);
    return entry ? [{ entry, row }] : [];
  });
  ranked.sort(
    (a, b) =>
      b.row.count - a.row.count ||
      b.row.lastOpenedAt - a.row.lastOpenedAt ||
      a.entry.link.title.localeCompare(b.entry.link.title),
  );
  return ranked.slice(0, 10);
}

/** True only when the TOP virtual category has something to show. */
export function hasVisibleTop(lib: Library): boolean {
  return state.settings.showTop10 && rankedTopEntries(collectLibraryLinkEntries(lib)).length > 0;
}

/** True only when starred links are enabled and at least one link is starred. */
export function hasVisibleStarred(lib: Library): boolean {
  return state.settings.showStarred && starredEntries(collectLibraryLinkEntries(lib)).length > 0;
}

/** True only when duplicate detection is on and there is at least one duplicate group. */
export function hasVisibleDuplicates(lib: Library): boolean {
  return state.settings.detectDuplicates && findDuplicateGroups(lib).length > 0;
}

function linkSortControl(key: string, sort: LinkSortState): HTMLElement {
  const labelKeys: Record<(typeof LINK_SORT_FIELDS)[number], string> = {
    manual: "librarySortManual",
    title: "librarySortTitle",
    url: "librarySortUrl",
    captured: "librarySortCaptured",
  };
  const select = h(
    "select",
    {
      class: "sort-select",
      "data-link-sort": key,
      "aria-label": t("libraryLinkSortLabel"),
      title: t("libraryLinkSortLabel"),
    },
    ...LINK_SORT_FIELDS.map((field) =>
      h("option", { value: field, selected: sort.field === field }, t(labelKeys[field])),
    ),
  );
  select.value = sort.field;
  const direction = h(
    "button",
    {
      type: "button",
      class: "icon-action sort-direction",
      "data-link-sort-direction": key,
      "aria-label": t("librarySortDirection"),
      title: t("librarySortDirection"),
      disabled: sort.field === "manual",
    },
    sort.direction === "asc" ? "↑" : "↓",
  );
  return h("span", { class: "list-sort" }, select, direction);
}

function categoryActions(category: Category): HTMLElement {
  const actions = h("div", { class: "actions" });
  if (categoryHasChildren(category)) {
    actions.append(
      iconButton({ "data-expand-all": category.id }, t("libraryExpandAll"), "expand"),
      iconButton({ "data-collapse-all": category.id }, t("libraryCollapseAll"), "collapse"),
    );
  }
  actions.append(
    iconButton(
      { "data-new-subcategory": category.id, "data-write": "true" },
      t("commonNewSubcategory"),
      "plus",
    ),
    iconButton({ "data-export-category": category.id }, t("libraryExportCategory"), "download"),
  );
  if (categoryCount(category) > 0) {
    actions.append(
      iconButton(
        { "data-refresh-icons-category": category.id, "data-write": "true" },
        t("libraryRefreshIcons"),
        "rotate",
      ),
    );
  }
  if (!category.is_system) {
    actions.append(
      iconButton(
        { "data-move-category": category.id, "data-write": "true" },
        t("commonMove"),
        "move",
      ),
      iconButton(
        { "data-rename-category": category.id, "data-write": "true" },
        t("commonRename"),
        "pencil",
      ),
      iconButton(
        { "data-delete-category": category.id, "data-write": "true", class: "danger" },
        t("commonDelete"),
        "trash",
      ),
    );
  }
  return actions;
}

export function renderContent(): void {
  const lib = state.lib;
  if (!lib) return;
  if (
    state.settings.showTop10 &&
    !state.top10StatsLoaded &&
    !state.top10StatsLoading &&
    !state.top10StatsError
  ) {
    void loadTop10Stats().then((changed) => {
      if (!changed) return;
      renderTree();
      renderContent();
    });
  }
  selectionBar.remove();
  if (state.query.trim()) {
    content.replaceChildren(...renderSearchView());
    updateSelectionBar();
    return;
  }
  if (state.selected === STARRED_VIEW) {
    if (!hasVisibleStarred(lib)) {
      state.selected = "all";
      content.replaceChildren(renderOverview());
    } else {
      content.replaceChildren(renderStarredView());
    }
    updateSelectionBar();
    return;
  }
  if (state.selected === TOP_VIEW) {
    if (rankedTopEntries(collectLibraryLinkEntries(lib)).length === 0) {
      state.selected = "all";
      content.replaceChildren(renderOverview());
    } else {
      content.replaceChildren(renderTopView());
    }
    updateSelectionBar();
    return;
  }
  if (state.selected === DUPLICATES_VIEW) {
    if (!state.settings.detectDuplicates || findDuplicateGroups(lib).length === 0) {
      state.selected = "all";
      content.replaceChildren(renderOverview());
    } else {
      content.replaceChildren(renderDuplicatesView());
    }
    updateSelectionBar();
    return;
  }
  if (state.selected === "trash") {
    content.replaceChildren(renderTrash());
    updateSelectionBar();
    return;
  }
  if (state.selected === "all") {
    content.replaceChildren(renderOverview());
    updateSelectionBar();
    return;
  }
  if (state.selected === "stats") {
    content.replaceChildren(renderStatsPage());
    updateSelectionBar();
    return;
  }

  const hit = findCategory(lib, state.selected);
  if (!hit) {
    state.selected = "all";
    content.replaceChildren(renderOverview());
    updateSelectionBar();
    return;
  }

  const category = hit.category;
  if (category.is_system && categoryCount(category) === 0) {
    state.selected = "all";
    content.replaceChildren(renderOverview());
    updateSelectionBar();
    return;
  }
  const actions = categoryActions(category);

  const header = contentHeader(categoryLabel(category), {
    crumbs: hit.path.map(categoryLabel),
    meta: t("libraryCategoryMetaSubs", [
      String(categoryCount(category)),
      String(category.categories.length),
    ]),
    actions,
  });

  const nodes: Array<Node | string> = [contentTop(header)];
  if (!categoryHasChildren(category)) {
    content.replaceChildren(...nodes, h("div", { class: "empty" }, t("libraryEmptyCategory")));
    updateSelectionBar();
    return;
  }
  nodes.push(renderOutlineChildren(category, true));
  content.replaceChildren(...nodes);
  updateSelectionBar();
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
    h("span", { class: "hint" }, linksLabel(categoryCount(category))),
    h(
      "span",
      { class: "outline-actions" },
      iconButton(
        { "data-new-subcategory": category.id, "data-write": "true" },
        t("commonNewSubcategory"),
        "plus",
      ),
      ...(category.is_system
        ? []
        : [
            iconButton(
              { "data-rename-category": category.id, "data-write": "true" },
              t("commonRename"),
              "pencil",
            ),
            iconButton(
              { "data-move-category": category.id, "data-write": "true" },
              t("commonMove"),
              "move",
            ),
            iconButton(
              { "data-delete-category": category.id, "data-write": "true", class: "danger" },
              t("commonDelete"),
              "trash",
            ),
          ]),
    ),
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

  const stashes = stashesIn(category);
  if (stashes.length > 0) {
    body.append(heading(t("libraryStashes")));
    const list = h("div", { class: "stash-list", "data-stash-list": category.id });
    for (const stash of stashes) {
      list.append(renderStash(stash, linksOfStash(category, stash.id), category));
    }
    body.append(list);
  }

  const loose = linksWithoutStash(category);
  const looseSortKey = categorySortKey(category.id);
  const looseSort = sortStateFor(looseSortKey);
  const sortedLoose = sortLinks(loose, looseSort);
  const looseCollapsed = state.collapsedNoStash.has(category.id);
  const looseHead = h(
    "div",
    { class: "section-head", "data-drop-nostash": "true" },
    loose.length > 0
      ? h(
          "button",
          {
            type: "button",
            class: "twisty",
            "data-toggle-no-stash": category.id,
            "aria-expanded": String(!looseCollapsed),
            "aria-label": t("treeToggle"),
          },
          looseCollapsed ? "▸" : "▾",
        )
      : h("span", { class: "twisty", "aria-hidden": "true" }),
    h("span", { class: "section-label" }, t("libraryNoStash")),
    h("span", { class: "hint" }, linksLabel(loose.length)),
    loose.length > 1 ? linkSortControl(looseSortKey, looseSort) : null,
    loose.length > 0
      ? h(
          "button",
          {
            type: "button",
            class: "icon-action danger",
            "data-delete-no-stash": category.id,
            "data-write": "true",
            title: t("commonDelete"),
            "aria-label": t("commonDelete"),
          },
          icon("trash"),
        )
      : null,
  );

  // "No stash" is a derived view: hide it entirely when there is nothing to show.
  if (loose.length > 0) {
    body.append(looseHead);
    if (!looseCollapsed) {
      const list = h("ul", {
        class: "links",
        "data-link-list": "category",
        "data-category-id": category.id,
        "data-sort-mode": looseSort.field,
      });
      for (const link of sortedLoose) list.append(renderLink(link));
      body.append(list);
    }
  }

  return body;
}

function renderStash(stash: Stash, links: Link[], category: Category): HTMLElement {
  const restoreAttrs: Record<string, string | boolean> = {
    type: "button",
    "data-open-stash": stash.id,
    "data-write": "true",
  };
  if (links.length === 0) {
    restoreAttrs.disabled = "true";
    restoreAttrs["data-empty-restore"] = "true";
  }

  const collapsed = state.collapsedStashes.has(stash.id);
  const sortKey = stashSortKey(category.id, stash.id);
  const sort = sortStateFor(sortKey);
  const sortedLinks = sortLinks(links, sort);
  // The checkbox lives in the header even when the list is collapsed, because
  // the header is the only selectable surface while its rows are hidden.
  const checkbox =
    links.length > 0
      ? h("input", {
          type: "checkbox",
          class: "stash-check",
          "data-stash-check": stash.id,
          "aria-label": t("selectionSelectStash"),
        })
      : null;
  const header = h(
    "header",
    {
      class: "stash-head",
      "data-drop-stash": stash.id,
      "data-category-id": category.id,
    },
    h(
      "div",
      { class: "stash-title" },
      links.length > 0
        ? h(
            "button",
            {
              type: "button",
              class: "twisty",
              "data-toggle-stash": stash.id,
              "aria-expanded": String(!collapsed),
              "aria-label": t("treeToggle"),
            },
            collapsed ? "▸" : "▾",
          )
        : h("span", { class: "twisty", "aria-hidden": "true" }),
      checkbox,
      h("span", { class: "type-icon type-stash" }, icon("stack")),
      h("strong", { title: stashLabel(stash) }, stashLabel(stash)),
      h("span", { class: "hint" }, linksLabel(links.length)),
    ),
    links.length > 1 ? linkSortControl(sortKey, sort) : null,
    h(
      "div",
      { class: "stash-actions" },
      h(
        "button",
        {
          ...restoreAttrs,
          class: "icon-action",
          title: t("commonOpen"),
          "aria-label": t("commonOpen"),
        },
        icon("external"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-move-stash": stash.id,
          "data-write": "true",
          title: t("stashMove"),
          "aria-label": t("stashMove"),
        },
        icon("move"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-rename-stash": stash.id,
          "data-write": "true",
          title: t("stashRename"),
          "aria-label": t("stashRename"),
        },
        icon("pencil"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action",
          "data-unstash": stash.id,
          "data-write": "true",
          title: t("stashUnstash"),
          "aria-label": t("stashUnstash"),
        },
        icon("unlink"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "icon-action danger",
          "data-delete-stash": stash.id,
          "data-write": "true",
          title: t("stashDelete"),
          "aria-label": t("stashDelete"),
        },
        icon("trash"),
      ),
    ),
  );

  const list = h("ul", {
    class: "links",
    "data-link-list": "stash",
    "data-stash-id": stash.id,
    "data-sort-mode": sort.field,
  });
  if (links.length === 0) {
    list.append(
      h(
        "li",
        { class: "empty-row empty-hint" },
        h("span", { class: "hint" }, t("commonEmptyStash")),
        h(
          "button",
          {
            type: "button",
            class: "icon-action danger",
            "data-delete-stash": stash.id,
            "data-write": "true",
            title: t("stashDelete"),
            "aria-label": t("stashDelete"),
          },
          icon("trash"),
        ),
      ),
    );
  } else if (!collapsed) {
    for (const link of sortedLinks) list.append(renderLink(link));
  }

  return h(
    "section",
    { class: "stash", "data-stash-id": stash.id, "data-category-id": category.id },
    header,
    list,
  );
}

function renderLink(link: Link, opts: { path?: string } = {}): HTMLLIElement {
  let host = link.url;
  try {
    host = new URL(link.url).host;
  } catch {
    // keep raw url
  }

  const selected = state.selectedLinks.has(link.id);
  const attrs: Record<string, string | boolean> = {
    class: "link-row" + (selected ? " is-selected" : ""),
    draggable: "true",
    "data-drag-link": link.id,
    "data-link-id": link.id,
  };
  if (isRestorableUrl(link.url)) attrs["data-open-url"] = link.url;

  const meta = h(
    "div",
    { class: "link-meta" },
    h("span", { class: "link-host" }, host),
    opts.path ? h("span", { class: "hint" }, opts.path) : null,
    link.notes ? h("span", { class: "link-note", title: link.notes }, link.notes) : null,
  );

  return h(
    "li",
    attrs,
    h("span", { class: "drag-handle", "aria-hidden": "true" }, "⠿"),
    h(
      "label",
      { class: "link-check-hit", "data-link-check-hit": "true" },
      h("input", {
        type: "checkbox",
        class: "link-check",
        "data-link-check": link.id,
        "data-write": "true",
        "aria-label": link.title,
        checked: selected,
      }),
    ),
    linkIconElement(link),
    h(
      "div",
      { class: "link-main" },
      h("span", { class: "link-title", title: link.title }, link.title),
      meta,
    ),
    linkActionButtons(link, true),
  );
}

/** Virtual rows stay non-selectable; only duplicate rows expose the single-link actions. */
function linkActionButtons(link: Link, editable: boolean): HTMLElement {
  const actions = h("div", { class: "link-actions" }, starButton(link));
  if (!editable) return actions;
  actions.append(
    h(
      "button",
      {
        type: "button",
        class: "icon-action",
        "data-edit-link": link.id,
        "data-write": "true",
        title: t("commonEdit"),
        "aria-label": t("commonEdit"),
      },
      icon("pencil"),
    ),
    h(
      "button",
      {
        type: "button",
        class: "icon-action",
        "data-move-link": link.id,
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
        "data-delete-link": link.id,
        "data-write": "true",
        title: t("commonDelete"),
        "aria-label": t("commonDelete"),
      },
      icon("trash"),
    ),
  );
  return actions;
}

function renderVirtualLink(
  link: Link,
  opts: { path: string; rank?: number; openCount?: number; editable?: boolean },
): HTMLLIElement {
  const attrs: Record<string, string | boolean> = {
    class: "link-row virtual-row",
    "data-link-id": link.id,
  };
  if (opts.editable === true) attrs["data-editable-virtual"] = "true";
  if (isRestorableUrl(link.url)) attrs["data-open-url"] = link.url;
  const meta = h(
    "div",
    { class: "link-meta" },
    h("span", { class: "link-host" }, linkHost(link)),
    h("span", { class: "hint link-path", title: opts.path }, opts.path),
  );
  const children: Array<Node | string | null> = [];
  if (opts.rank !== undefined) {
    children.push(
      h(
        "span",
        {
          class: `rank${opts.rank <= 3 ? " is-top" : ""}`,
          title: t("libraryTop10Rank", [String(opts.rank)]),
        },
        String(opts.rank),
      ),
    );
  }
  children.push(
    linkIconElement(link),
    h(
      "div",
      { class: "link-main" },
      h("span", { class: "link-title", title: link.title }, link.title),
      meta,
    ),
  );
  if (opts.openCount !== undefined) {
    children.push(
      h("span", { class: "open-count" }, t("libraryOpenCount", [String(opts.openCount)])),
    );
  }
  children.push(linkActionButtons(link, opts.editable === true));
  return h("li", attrs, ...children);
}

function starredEntries(entries: LibraryLinkEntry[]): LibraryLinkEntry[] {
  return entries
    .filter(({ link }) => (link.starred_at_ms ?? 0) > 0)
    .sort((a, b) => (b.link.starred_at_ms ?? 0) - (a.link.starred_at_ms ?? 0));
}

function starredRows(starred: LibraryLinkEntry[]): HTMLUListElement {
  const list = h("ul", { class: "links" });
  for (const entry of starred) {
    list.append(renderVirtualLink(entry.link, { path: entry.path }));
  }
  return list;
}

function renderStarredBlock(entries: LibraryLinkEntry[]): HTMLElement | null {
  const starred = starredEntries(entries);
  if (starred.length === 0) return null;
  return h(
    "section",
    { class: "virtual-block star-block", "aria-label": t("libraryStarred") },
    h(
      "header",
      { class: "block-head" },
      h("span", { class: "block-icon", "aria-hidden": "true" }, icon("star")),
      h("h2", { class: "block-title" }, t("libraryStarred")),
      h("span", { class: "block-meta" }, linksLabel(starred.length)),
      h("span", { class: "block-hint" }, t("libraryStarredHint")),
    ),
    starredRows(starred),
  );
}

function renderStarredView(): HTMLElement {
  const lib = state.lib;
  if (!lib) return h("div", {});
  const starred = starredEntries(collectLibraryLinkEntries(lib));
  const header = contentHeader(t("libraryStarred"), {
    meta: linksLabel(starred.length),
  });
  return h(
    "div",
    {},
    contentTop(header),
    h(
      "section",
      { class: "virtual-block star-block star-view", "aria-label": t("libraryStarred") },
      starredRows(starred),
    ),
  );
}

function renderTopRows(ranked: ReturnType<typeof rankedTopEntries>): HTMLUListElement {
  const list = h("ul", { class: "links" });
  ranked.forEach(({ entry, row }, index) => {
    list.append(
      renderVirtualLink(entry.link, {
        path: entry.path,
        rank: index + 1,
        openCount: row.count,
      }),
    );
  });
  return list;
}

function renderTop10Block(entries: LibraryLinkEntry[]): HTMLElement | null {
  const ranked = rankedTopEntries(entries);
  if (ranked.length === 0) return null;
  return h(
    "section",
    { class: "virtual-block top10-block", "aria-label": t("libraryTop10Title") },
    h(
      "header",
      { class: "block-head" },
      h("span", { class: "block-icon top-star", "aria-hidden": "true" }, icon("star")),
      h("h2", { class: "block-title" }, t("libraryTop10Title")),
      h("span", { class: "block-hint" }, t("libraryTop10Hint")),
    ),
    renderTopRows(ranked),
  );
}

function renderTopView(): HTMLElement {
  const lib = state.lib;
  if (!lib) return h("div", {});
  const ranked = rankedTopEntries(collectLibraryLinkEntries(lib));
  const header = contentHeader(t("libraryTop10Title"), { meta: t("libraryTop10Hint") });
  const nodes: HTMLElement[] = [contentTop(header)];
  if (ranked.length === 0) {
    nodes.push(h("div", { class: "empty" }, t("libraryTop10Empty")));
  } else {
    nodes.push(
      h(
        "section",
        { class: "virtual-block top10-block top-view", "aria-label": t("libraryTop10Title") },
        renderTopRows(ranked),
      ),
    );
  }
  return h("div", {}, ...nodes);
}

function duplicateEntryPath(entry: DuplicateLinkEntry): string {
  const categoryPath = entry.categoryPath
    .map(
      (node) =>
        node.name.trim() || (node.is_system ? t("categoryUncategorized") : t("libraryUntitled")),
    )
    .join(" / ");
  const stashName = entry.link.stash_id
    ? entry.stashName?.trim() || t("libraryUntitled")
    : t("libraryNoStash");
  return `${categoryPath} / ${stashName}`;
}

function renderDuplicatesView(): HTMLElement {
  const lib = state.lib;
  if (!lib) return h("div", {});
  const groups = state.settings.detectDuplicates ? findDuplicateGroups(lib) : [];
  const duplicateLinks = groups.reduce((total, group) => total + group.entries.length, 0);
  const cleanupAttrs: Record<string, string | boolean> = {
    type: "button",
    id: "duplicates-cleanup",
    "data-cleanup-duplicates": "true",
    "data-write": "true",
    disabled: groups.length === 0,
  };
  if (groups.length === 0) cleanupAttrs["data-cleanup-empty"] = "true";
  const nodes: HTMLElement[] = [
    contentTop(
      contentHeader(t("libraryDuplicatesTitle"), {
        meta: linksLabel(duplicateLinks),
        actions: h(
          "div",
          { class: "actions" },
          h("button", cleanupAttrs, t("libraryDuplicatesCleanupButton")),
        ),
      }),
    ),
    h("p", { class: "hint duplicate-hint" }, t("libraryDuplicatesHint")),
  ];
  if (groups.length === 0) {
    nodes.push(h("div", { class: "empty" }, t("libraryDuplicatesEmpty")));
    return h("div", {}, ...nodes);
  }
  for (const group of groups) {
    const list = h("ul", { class: "links" });
    for (const entry of group.entries) {
      list.append(
        renderVirtualLink(entry.link, { path: duplicateEntryPath(entry), editable: true }),
      );
    }
    nodes.push(
      h(
        "section",
        {
          class: "virtual-block duplicate-group",
          "data-duplicate-group": group.key,
          "aria-label": t("libraryDuplicatesTitle"),
        },
        h(
          "header",
          { class: "block-head" },
          h("span", { class: "block-icon", "aria-hidden": "true" }, icon("copy")),
          h("h2", { class: "block-title duplicate-key", title: group.key }, group.key),
          h("span", { class: "block-meta" }, linksLabel(group.entries.length)),
        ),
        list,
      ),
    );
  }
  return h("div", {}, ...nodes);
}

function renderOverview(): HTMLElement {
  const lib = state.lib;
  if (!lib) return h("div", {});
  const header = contentHeader(t("libraryAllCategories"), {
    meta: t("libraryCategoryMeta", [String(totalLinks(lib))]),
    actions:
      totalLinks(lib) > 0
        ? h(
            "div",
            { class: "actions" },
            iconButton(
              { "data-refresh-icons-all": "true", "data-write": "true" },
              t("libraryRefreshIcons"),
              "rotate",
            ),
          )
        : undefined,
  });
  const entries = collectLibraryLinkEntries(lib);
  const parts: HTMLElement[] = [contentTop(header)];
  const starredBlock = state.settings.showStarred ? renderStarredBlock(entries) : null;
  if (starredBlock) parts.push(starredBlock);
  const topBlock = state.settings.showTop10 ? renderTop10Block(entries) : null;
  if (topBlock) parts.push(topBlock);
  for (const category of lib.categories) {
    if (category.is_system && categoryCount(category) === 0) continue;
    parts.push(
      h(
        "div",
        { class: "overview-category" },
        h(
          "div",
          { class: "overview-cat-head" },
          h(
            "span",
            { class: `type-icon type-category${category.is_system ? " type-virtual" : ""}` },
            icon(category.is_system ? "help" : "folder"),
          ),
          h("strong", {}, categoryLabel(category)),
          h("span", { class: "hint" }, linksLabel(categoryCount(category))),
          categoryActions(category),
        ),
        renderOutlineChildren(category, true),
      ),
    );
  }
  return h("div", {}, ...parts);
}

function renderSearchView(): HTMLElement[] {
  const lib = state.lib;
  if (!lib) return [];
  const hits = searchLinks(lib, state.query);
  const header = contentHeader(t("librarySearchTitle"), {
    meta: t("librarySearchMeta", [String(hits.length)]),
  });
  const nodes: HTMLElement[] = [contentTop(header)];
  if (hits.length === 0) {
    nodes.push(h("div", { class: "empty" }, t("librarySearchEmpty", [state.query])));
    return nodes;
  }
  const list = h("ul", { class: "links" });
  for (const hit of hits) {
    const path = [
      ...hit.categoryPath.map((node) => (node.is_system ? t("categoryUncategorized") : node.name)),
      hit.stashName ? hit.stashName.trim() || t("libraryUntitled") : t("libraryNoStash"),
    ].join(" / ");
    list.append(renderLink(hit.link, { path }));
  }
  nodes.push(list);
  return nodes;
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
      h("span", { class: "hint" }, t("libraryTrashRetention")),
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
    h("p", { class: "hint" }, t("libraryTrashRetention")),
  );

  const list = h("div", { class: "trash-list" });
  for (const entry of lib.trash) {
    const meta = t("libraryTrashMeta", [
      formatTimestamp(entry.deleted_at_ms),
      String(trashLinkCount(entry)),
    ]);
    list.append(
      h(
        "div",
        { class: "trash-row" },
        h(
          "span",
          {
            class: `type-icon ${
              entry.kind === "link"
                ? "type-link"
                : entry.kind === "stash"
                  ? "type-stash"
                  : "type-category"
            }`,
          },
          icon(entry.kind === "link" ? "globe" : entry.kind === "stash" ? "stack" : "folder"),
        ),
        h("span", { class: "kind" }, trashKind(entry)),
        h(
          "div",
          { class: "search-main" },
          h("strong", {}, trashName(entry)),
          h("span", { class: "hint" }, meta),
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
  if (entry.kind === "link") return t("libraryTrashKindLink");
  if (entry.kind === "stash") return t("libraryTrashKindStash");
  return t("libraryTrashKindCategory");
}

function trashName(entry: TrashEntry): string {
  if (entry.kind === "link") return entry.link.title;
  if (entry.kind === "stash") return stashLabel(entry.stash);
  return categoryLabel(entry.category);
}

function trashLinkCount(entry: TrashEntry): number {
  if (entry.kind === "link") return 1;
  if (entry.kind === "stash") return entry.links.length;
  return countLinks(entry.category);
}
