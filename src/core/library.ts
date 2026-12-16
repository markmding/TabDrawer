import {
  DataError,
  TRASH_RETENTION_MS,
  cloneCategoryDeep,
  clonePage,
  createCategory,
  newId,
  nowMs,
  type Category,
  type Group,
  type Library,
  type Page,
  type TrashEntry,
} from "./model";

export type MoveErrorCode = "E_MOVE_INVALID" | "E_CYCLE" | "E_TARGET_GONE";

export class MoveError extends Error {
  readonly code: MoveErrorCode;

  constructor(code: MoveErrorCode, message = code) {
    super(message);
    this.name = "MoveError";
    this.code = code;
  }
}

export interface CategoryHit {
  category: Category;
  parent: Category | null;
  index: number;
  path: Category[];
}

export interface GroupHit {
  group: Group;
  category: Category;
  index: number;
  categoryPath: Category[];
}

export interface PageHit {
  page: Page;
  container: Category | Group;
  index: number;
  category: Category;
  categoryPath: Category[];
  group?: Group;
}

export function findCategory(lib: Library, id: string): CategoryHit | null {
  const walk = (
    list: Category[],
    parent: Category | null,
    path: Category[],
  ): CategoryHit | null => {
    for (let index = 0; index < list.length; index += 1) {
      const category = list[index]!;
      const nextPath = [...path, category];
      if (category.id === id) return { category, parent, index, path: nextPath };
      const found = walk(category.categories, category, nextPath);
      if (found) return found;
    }
    return null;
  };
  return walk(lib.categories, null, []);
}

export function findGroup(lib: Library, id: string): GroupHit | null {
  const walk = (list: Category[], path: Category[]): GroupHit | null => {
    for (const category of list) {
      const nextPath = [...path, category];
      const index = category.groups.findIndex((group) => group.id === id);
      if (index >= 0) {
        return { group: category.groups[index]!, category, index, categoryPath: nextPath };
      }
      const found = walk(category.categories, nextPath);
      if (found) return found;
    }
    return null;
  };
  return walk(lib.categories, []);
}

export function findPage(lib: Library, id: string): PageHit | null {
  const walk = (list: Category[], path: Category[]): PageHit | null => {
    for (const category of list) {
      const nextPath = [...path, category];
      const directIndex = category.pages.findIndex((page) => page.id === id);
      if (directIndex >= 0) {
        return {
          page: category.pages[directIndex]!,
          container: category,
          index: directIndex,
          category,
          categoryPath: nextPath,
        };
      }
      for (const group of category.groups) {
        const index = group.pages.findIndex((page) => page.id === id);
        if (index >= 0) {
          return {
            page: group.pages[index]!,
            container: group,
            index,
            category,
            categoryPath: nextPath,
            group,
          };
        }
      }
      const found = walk(category.categories, nextPath);
      if (found) return found;
    }
    return null;
  };
  return walk(lib.categories, []);
}

export function countPages(category: Category): number {
  let total = category.pages.length;
  for (const group of category.groups) total += group.pages.length;
  for (const child of category.categories) total += countPages(child);
  return total;
}

export function totalPages(lib: Library): number {
  return lib.categories.reduce((sum, category) => sum + countPages(category), 0);
}

export function systemCategory(lib: Library): Category {
  const existing = lib.categories.find((category) => category.is_system);
  if (existing) return existing;
  const created = createCategory("", { is_system: true });
  lib.categories.unshift(created);
  return created;
}

function insertAt<T>(list: T[], item: T, index?: number): void {
  const target = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  list.splice(target, 0, item);
}

function reinsert<T>(list: T[], from: number, item: T, index?: number): void {
  let target = index === undefined ? list.length : index;
  if (index !== undefined && index > from) target -= 1;
  list.splice(from, 1);
  target = Math.max(0, Math.min(target, list.length));
  list.splice(target, 0, item);
}

export function movePage(
  lib: Library,
  pageId: string,
  target: { kind: "category" | "group"; id: string },
  index?: number,
): void {
  const hit = findPage(lib, pageId);
  if (!hit) throw new MoveError("E_TARGET_GONE");

  let targetPages: Page[];
  if (target.kind === "group") {
    const group = findGroup(lib, target.id);
    if (!group) throw new MoveError("E_TARGET_GONE");
    targetPages = group.group.pages;
  } else {
    const category = findCategory(lib, target.id);
    if (!category) throw new MoveError("E_TARGET_GONE");
    targetPages = category.category.pages;
  }

  if (targetPages === hit.container.pages) {
    reinsert(targetPages, hit.index, hit.page, index);
    return;
  }

  const [moved] = hit.container.pages.splice(hit.index, 1);
  if (!moved) throw new MoveError("E_TARGET_GONE");
  insertAt(targetPages, moved, index);
}

export function moveGroup(
  lib: Library,
  groupId: string,
  targetCategoryId: string,
  index?: number,
): void {
  const hit = findGroup(lib, groupId);
  const target = findCategory(lib, targetCategoryId);
  if (!hit || !target) throw new MoveError("E_TARGET_GONE");

  if (hit.category.groups === target.category.groups) {
    reinsert(hit.category.groups, hit.index, hit.group, index);
    return;
  }

  const [moved] = hit.category.groups.splice(hit.index, 1);
  if (!moved) throw new MoveError("E_TARGET_GONE");
  insertAt(target.category.groups, moved, index);
}

function containsCategory(category: Category, id: string): boolean {
  for (const child of category.categories) {
    if (child.id === id || containsCategory(child, id)) return true;
  }
  return false;
}

export function moveCategory(
  lib: Library,
  categoryId: string,
  target: { kind: "root" } | { kind: "category"; id: string },
  index?: number,
): void {
  const hit = findCategory(lib, categoryId);
  if (!hit) throw new MoveError("E_TARGET_GONE");
  if (hit.category.is_system) throw new MoveError("E_MOVE_INVALID");

  let targetList: Category[];
  if (target.kind === "root") {
    targetList = lib.categories;
  } else {
    if (target.id === categoryId) throw new MoveError("E_CYCLE");
    const parent = findCategory(lib, target.id);
    if (!parent) throw new MoveError("E_TARGET_GONE");
    if (containsCategory(hit.category, target.id)) throw new MoveError("E_CYCLE");
    targetList = parent.category.categories;
  }

  const sourceList = hit.parent ? hit.parent.categories : lib.categories;
  if (sourceList === targetList) {
    reinsert(targetList, hit.index, hit.category, index);
    return;
  }

  const [moved] = sourceList.splice(hit.index, 1);
  if (!moved) throw new MoveError("E_TARGET_GONE");
  insertAt(targetList, moved, index);
}

function makeTrashEntry(
  kind: TrashEntry["kind"],
  item: Page | Group | Category,
  origin: TrashEntry["origin"],
  at: number,
): TrashEntry {
  return { id: newId(), kind, deleted_at_ms: at, origin, item };
}

export function deletePage(lib: Library, pageId: string, at = nowMs()): TrashEntry {
  const hit = findPage(lib, pageId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  hit.container.pages.splice(hit.index, 1);
  const entry = makeTrashEntry(
    "page",
    hit.page,
    {
      categoryIds: hit.categoryPath.map((category) => category.id),
      ...(hit.group ? { groupId: hit.group.id } : {}),
    },
    at,
  );
  lib.trash.unshift(entry);
  return entry;
}

export function deleteGroup(lib: Library, groupId: string, at = nowMs()): TrashEntry {
  const hit = findGroup(lib, groupId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  hit.category.groups.splice(hit.index, 1);
  const entry = makeTrashEntry(
    "group",
    hit.group,
    { categoryIds: hit.categoryPath.map((category) => category.id) },
    at,
  );
  lib.trash.unshift(entry);
  return entry;
}

export function deleteCategory(lib: Library, categoryId: string, at = nowMs()): TrashEntry {
  const hit = findCategory(lib, categoryId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  if (hit.category.is_system) throw new DataError("E_MOVE_INVALID");
  const list = hit.parent ? hit.parent.categories : lib.categories;
  list.splice(hit.index, 1);
  const entry = makeTrashEntry(
    "category",
    hit.category,
    { categoryIds: hit.path.slice(0, -1).map((category) => category.id) },
    at,
  );
  lib.trash.unshift(entry);
  return entry;
}

function resolveCategory(lib: Library, ids: string[]): Category | null {
  for (let index = ids.length - 1; index >= 0; index -= 1) {
    const hit = findCategory(lib, ids[index]!);
    if (hit) return hit.category;
  }
  return null;
}

export function restoreTrashEntry(lib: Library, entryId: string): TrashEntry {
  const index = lib.trash.findIndex((entry) => entry.id === entryId);
  if (index < 0) throw new DataError("E_TARGET_GONE");
  const entry = lib.trash[index]!;

  // A backup restore can bring the same id back while it still sits in the
  // trash; re-key on collision so the tree never holds duplicate ids.
  if (entry.kind === "page") {
    const stored = entry.item as Page;
    const page = findPage(lib, stored.id) ? clonePage(stored) : stored;
    const group = entry.origin.groupId ? findGroup(lib, entry.origin.groupId) : null;
    if (group) {
      group.group.pages.push(page);
    } else {
      const category = resolveCategory(lib, entry.origin.categoryIds) ?? systemCategory(lib);
      category.pages.push(page);
    }
  } else if (entry.kind === "group") {
    const stored = entry.item as Group;
    const group = findGroup(lib, stored.id)
      ? {
          id: newId(),
          name: stored.name,
          created_at_ms: stored.created_at_ms,
          pages: stored.pages.map((page) => clonePage(page)),
        }
      : stored;
    const category = resolveCategory(lib, entry.origin.categoryIds) ?? systemCategory(lib);
    category.groups.push(group);
  } else {
    const stored = entry.item as Category;
    const category = findCategory(lib, stored.id) ? cloneCategoryDeep(stored) : stored;
    category.is_system = false;
    const parent = resolveCategory(lib, entry.origin.categoryIds);
    if (parent) parent.categories.push(category);
    else lib.categories.push(category);
  }

  lib.trash.splice(index, 1);
  return entry;
}

export function purgeTrash(lib: Library, at = nowMs(), retention = TRASH_RETENTION_MS): number {
  const before = lib.trash.length;
  lib.trash = lib.trash.filter((entry) => at - entry.deleted_at_ms < retention);
  return before - lib.trash.length;
}

export function emptyTrash(lib: Library): number {
  const removed = lib.trash.length;
  lib.trash = [];
  return removed;
}

export function findSystemCategory(lib: Library): Category | undefined {
  return lib.categories.find((category) => category.is_system);
}
