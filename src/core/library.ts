import { isRestorableUrl, sanitizeFaviconUrl } from "./url";
import {
  DataError,
  MAX_IMPORT_DEPTH,
  MAX_LINK_TITLE_LENGTH,
  MAX_NOTES_LENGTH,
  TRASH_RETENTION_MS,
  cloneCategoryDeep,
  cloneLink,
  createCategory,
  newId,
  nowMs,
  type Category,
  type Library,
  type Link,
  type Stash,
  type TrashEntry,
  type TrashLinkItem,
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

export interface StashHit {
  stash: Stash;
  index: number;
}

export interface LinkHit {
  link: Link;
  category: Category;
  index: number;
  categoryPath: Category[];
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

export function collectStashLinkIds(lib: Library, stashId: string): string[] {
  const out: string[] = [];
  const visit = (category: Category): void => {
    for (const link of category.links) if (link.stash_id === stashId) out.push(link.id);
    for (const child of category.categories) visit(child);
  };
  for (const category of lib.categories) visit(category);
  return out;
}

export function findStash(lib: Library, id: string): StashHit | null {
  const index = lib.stashes.findIndex((stash) => stash.id === id);
  if (index < 0) return null;
  return { stash: lib.stashes[index]!, index };
}

export function findLink(lib: Library, id: string): LinkHit | null {
  const walk = (list: Category[], path: Category[]): LinkHit | null => {
    for (const category of list) {
      const nextPath = [...path, category];
      const index = category.links.findIndex((link) => link.id === id);
      if (index >= 0) {
        return { link: category.links[index]!, category, index, categoryPath: nextPath };
      }
      const found = walk(category.categories, nextPath);
      if (found) return found;
    }
    return null;
  };
  return walk(lib.categories, []);
}

/** Every link in the subtree, including links that belong to a stash. */
export function countLinks(category: Category): number {
  let total = category.links.length;
  for (const child of category.categories) total += countLinks(child);
  return total;
}

export function totalLinks(lib: Library): number {
  return lib.categories.reduce((sum, category) => sum + countLinks(category), 0);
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

function collectCategoryLinks(category: Category, out: Link[] = []): Link[] {
  out.push(...category.links);
  for (const child of category.categories) collectCategoryLinks(child, out);
  return out;
}

/** Drops stash records that neither live links nor the trash reference. */
export function pruneEmptyStashes(lib: Library): void {
  const used = new Set<string>();
  for (const category of lib.categories) {
    for (const link of collectCategoryLinks(category)) {
      if (link.stash_id) used.add(link.stash_id);
    }
  }
  // A stash still referenced by a trash entry must survive: restoring that
  // entry has to bring the link back with its original stash.
  for (const entry of lib.trash) {
    if (entry.kind === "link") {
      if (entry.link.stash_id) used.add(entry.link.stash_id);
    } else if (entry.kind === "stash") {
      used.add(entry.stash.id);
    } else {
      for (const stash of entry.stashes) used.add(stash.id);
    }
  }
  lib.stashes = lib.stashes.filter((stash) => used.has(stash.id));
}

/** Moves a link to another category; its stash stays attached. */
export function moveLink(
  lib: Library,
  linkId: string,
  target: { kind: "category"; id: string },
  index?: number,
): void {
  const hit = findLink(lib, linkId);
  if (!hit) throw new MoveError("E_TARGET_GONE");
  const category = findCategory(lib, target.id);
  if (!category) throw new MoveError("E_TARGET_GONE");

  const targetLinks = category.category.links;
  if (targetLinks === hit.category.links) {
    reinsert(targetLinks, hit.index, hit.link, index);
    return;
  }

  const [moved] = hit.category.links.splice(hit.index, 1);
  if (!moved) throw new MoveError("E_TARGET_GONE");
  insertAt(targetLinks, moved, index);
}

/**
 * Reorders a link among the slots a stash occupies inside one category.
 * Other links keep their positions, and the category's stored array is not
 * otherwise reordered by a stash's manual sort.
 */
export function moveLinkInStash(
  lib: Library,
  linkId: string,
  categoryId: string,
  stashId: string,
  index?: number,
): void {
  const hit = findLink(lib, linkId);
  if (!hit || hit.category.id !== categoryId || !findStash(lib, stashId)) {
    throw new MoveError("E_TARGET_GONE");
  }
  const category = hit.category;
  const stashLinks = category.links.filter((link) => link.stash_id === stashId);
  const from = stashLinks.findIndex((link) => link.id === linkId);
  if (from < 0) throw new MoveError("E_MOVE_INVALID");
  const reordered = stashLinks.filter((link) => link.id !== linkId);
  let target = index === undefined ? reordered.length : index;
  if (index !== undefined && index > from) target -= 1;
  target = Math.max(0, Math.min(target, reordered.length));
  reordered.splice(target, 0, hit.link);
  let cursor = 0;
  for (let i = 0; i < category.links.length; i += 1) {
    if (category.links[i]!.stash_id === stashId) {
      category.links[i] = reordered[cursor]!;
      cursor += 1;
    }
  }
}

/** Adds a link to a stash (or clears the stash when `stashId` is null). */
export function assignStash(lib: Library, linkId: string, stashId: string | null): void {
  const hit = findLink(lib, linkId);
  if (!hit) throw new MoveError("E_TARGET_GONE");
  if (stashId !== null && !findStash(lib, stashId)) throw new MoveError("E_TARGET_GONE");
  hit.link.stash_id = stashId;
  pruneEmptyStashes(lib);
}

/** Moves every link of a stash into a category; the stash label stays. */
export function moveStash(lib: Library, stashId: string, targetCategoryId: string): void {
  if (!findStash(lib, stashId)) throw new MoveError("E_TARGET_GONE");
  const target = findCategory(lib, targetCategoryId);
  if (!target) throw new MoveError("E_TARGET_GONE");

  for (const category of lib.categories) {
    moveStashFromCategory(category, stashId, target.category);
  }
}

function moveStashFromCategory(category: Category, stashId: string, target: Category): void {
  for (const child of category.categories) moveStashFromCategory(child, stashId, target);
  if (category === target) return;
  const moved = category.links.filter((link) => link.stash_id === stashId);
  if (moved.length === 0) return;
  category.links = category.links.filter((link) => link.stash_id !== stashId);
  target.links.push(...moved);
}

function clearCategoryStashRefs(category: Category, stashId: string): void {
  for (const link of category.links) {
    if (link.stash_id === stashId) link.stash_id = null;
  }
  for (const child of category.categories) clearCategoryStashRefs(child, stashId);
}

/** Clears references to a deleted/dissolved stash from every trash entry. */
function clearStashRefsInTrash(lib: Library, stashId: string): void {
  for (const entry of lib.trash) {
    if (entry.kind === "link") {
      if (entry.link.stash_id === stashId) entry.link.stash_id = null;
    } else if (entry.kind === "stash") {
      for (const item of entry.links) {
        if (item.link.stash_id === stashId) item.link.stash_id = null;
      }
    } else {
      clearCategoryStashRefs(entry.category, stashId);
      entry.stashes = entry.stashes.filter((stash) => stash.id !== stashId);
    }
  }
}

/** Clears the stash label on all its links and removes the stash record. */
export function unstash(lib: Library, stashId: string): void {
  const hit = findStash(lib, stashId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  for (const category of lib.categories) {
    for (const link of collectCategoryLinks(category)) {
      if (link.stash_id === stashId) link.stash_id = null;
    }
  }
  // Keep trashed links/categories/stashes consistent: a dissolved stash must
  // not dangle there or be resurrected when a deleted category is restored.
  clearStashRefsInTrash(lib, stashId);
  lib.stashes.splice(hit.index, 1);
}

function containsCategory(category: Category, id: string): boolean {
  for (const child of category.categories) {
    if (child.id === id || containsCategory(child, id)) return true;
  }
  return false;
}

function categorySubtreeHeight(category: Category): number {
  let height = 1;
  for (const child of category.categories) {
    height = Math.max(height, 1 + categorySubtreeHeight(child));
  }
  return height;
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
  const height = categorySubtreeHeight(hit.category);

  let targetList: Category[];
  if (target.kind === "root") {
    if (height > MAX_IMPORT_DEPTH) throw new MoveError("E_MOVE_INVALID");
    targetList = lib.categories;
  } else {
    if (target.id === categoryId) throw new MoveError("E_CYCLE");
    const parent = findCategory(lib, target.id);
    if (!parent) throw new MoveError("E_TARGET_GONE");
    if (containsCategory(hit.category, target.id)) throw new MoveError("E_CYCLE");
    // path.length is the parent's 1-based depth; the moved subtree's deepest
    // node ends up at parentDepth + height.
    if (parent.path.length + height > MAX_IMPORT_DEPTH) {
      throw new MoveError("E_MOVE_INVALID");
    }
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

export function deleteLink(lib: Library, linkId: string, at = nowMs()): TrashEntry {
  const hit = findLink(lib, linkId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  hit.category.links.splice(hit.index, 1);
  const entry: TrashEntry = {
    id: newId(),
    kind: "link",
    deleted_at_ms: at,
    origin: { categoryIds: hit.categoryPath.map((category) => category.id) },
    link: hit.link,
  };
  lib.trash.unshift(entry);
  pruneEmptyStashes(lib);
  return entry;
}

/** Deletes a stash together with all of its links (one restorable entry). */
export function deleteStash(lib: Library, stashId: string, at = nowMs()): TrashEntry {
  const hit = findStash(lib, stashId);
  if (!hit) throw new DataError("E_TARGET_GONE");

  const links: TrashLinkItem[] = [];
  const walk = (list: Category[], path: Category[]): void => {
    for (const category of list) {
      const nextPath = [...path, category];
      category.links = category.links.filter((link) => {
        if (link.stash_id !== stashId) return true;
        links.push({
          link,
          origin: { categoryIds: nextPath.map((node) => node.id) },
        });
        return false;
      });
      walk(category.categories, nextPath);
    }
  };
  walk(lib.categories, []);

  // Existing trash entries may still reference this stash; clear those before
  // adding the new entry (whose own links must keep pointing at its record).
  clearStashRefsInTrash(lib, stashId);
  lib.stashes.splice(hit.index, 1);
  const entry: TrashEntry = {
    id: newId(),
    kind: "stash",
    deleted_at_ms: at,
    stash: hit.stash,
    links,
  };
  lib.trash.unshift(entry);
  return entry;
}

export function deleteCategory(lib: Library, categoryId: string, at = nowMs()): TrashEntry {
  const hit = findCategory(lib, categoryId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  if (hit.category.is_system) throw new DataError("E_MOVE_INVALID");
  const list = hit.parent ? hit.parent.categories : lib.categories;
  list.splice(hit.index, 1);

  const referenced = new Set<string>();
  for (const link of collectCategoryLinks(hit.category)) {
    if (link.stash_id) referenced.add(link.stash_id);
  }
  // Stashes are global: keep records still referenced outside the deleted
  // subtree (by live links or by other trash entries).
  const usedElsewhere = new Set<string>();
  for (const category of lib.categories) {
    for (const link of collectCategoryLinks(category)) {
      if (link.stash_id) usedElsewhere.add(link.stash_id);
    }
  }
  for (const other of lib.trash) {
    if (other.kind === "link") {
      if (other.link.stash_id) usedElsewhere.add(other.link.stash_id);
    } else if (other.kind === "stash") {
      usedElsewhere.add(other.stash.id);
    } else {
      for (const stash of other.stashes) usedElsewhere.add(stash.id);
    }
  }
  const removed = lib.stashes.filter(
    (stash) => referenced.has(stash.id) && !usedElsewhere.has(stash.id),
  );
  const removedIds = new Set(removed.map((stash) => stash.id));
  lib.stashes = lib.stashes.filter((stash) => !removedIds.has(stash.id));

  const entry: TrashEntry = {
    id: newId(),
    kind: "category",
    deleted_at_ms: at,
    origin: { categoryIds: hit.path.slice(0, -1).map((category) => category.id) },
    category: hit.category,
    stashes: removed,
  };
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

/** Re-inserts a restored link; re-keys it when the id is already taken. */
function placeLink(lib: Library, link: Link, originIds: string[]): void {
  const placed = findLink(lib, link.id) ? cloneLink(link) : link;
  // A stash may have been deleted while the link sat in the trash.
  if (placed.stash_id && !findStash(lib, placed.stash_id)) placed.stash_id = null;
  const category = resolveCategory(lib, originIds) ?? systemCategory(lib);
  category.links.push(placed);
}

export function restoreTrashEntry(lib: Library, entryId: string): TrashEntry {
  const index = lib.trash.findIndex((entry) => entry.id === entryId);
  if (index < 0) throw new DataError("E_TARGET_GONE");
  const entry = lib.trash[index]!;

  if (entry.kind === "link") {
    placeLink(lib, entry.link, entry.origin.categoryIds);
  } else if (entry.kind === "stash") {
    // Reuse the record when the same stash already exists (e.g. restored from
    // a backup); only a missing one is re-created.
    const existing = findStash(lib, entry.stash.id);
    const stash: Stash = existing ? existing.stash : entry.stash;
    if (!existing) lib.stashes.push(stash);
    for (const item of entry.links) {
      const placed = findLink(lib, item.link.id) ? cloneLink(item.link) : item.link;
      placed.stash_id = stash.id;
      const category = resolveCategory(lib, item.origin.categoryIds) ?? systemCategory(lib);
      category.links.push(placed);
    }
  } else {
    for (const stored of entry.stashes) {
      // Shared stashes may still exist; restoring must reuse them so links in
      // the restored subtree keep pointing at the same stash.
      if (!findStash(lib, stored.id)) lib.stashes.push(stored);
    }
    const category = findCategory(lib, entry.category.id)
      ? cloneCategoryDeep(entry.category)
      : entry.category;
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
  pruneEmptyStashes(lib);
  return before - lib.trash.length;
}

export function emptyTrash(lib: Library): number {
  const removed = lib.trash.length;
  lib.trash = [];
  pruneEmptyStashes(lib);
  return removed;
}

export function findSystemCategory(lib: Library): Category | undefined {
  return lib.categories.find((category) => category.is_system);
}

/** Star or unstar a live link. Starring records when it was marked. */
export function setLinkStar(lib: Library, linkId: string, starred: boolean, at = nowMs()): Link {
  const hit = findLink(lib, linkId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  if (starred) hit.link.starred_at_ms = at;
  else delete hit.link.starred_at_ms;
  return hit.link;
}

/** Patches user-editable link fields. Empty title falls back to the URL. */
export function updateLink(
  lib: Library,
  linkId: string,
  patch: {
    title?: string;
    url?: string;
    notes?: string;
    icon?: string | null;
    favicon_url?: string;
  },
): Link {
  const hit = findLink(lib, linkId);
  if (!hit) throw new DataError("E_TARGET_GONE");
  const link = hit.link;
  if (patch.url !== undefined) {
    const url = patch.url.trim();
    if (!isRestorableUrl(url)) throw new DataError("E_BAD_FILE");
    link.url = url;
  }
  if (patch.title !== undefined) {
    const title = patch.title.trim().slice(0, MAX_LINK_TITLE_LENGTH);
    link.title = title || link.url;
  }
  if (patch.notes !== undefined) link.notes = patch.notes.trim().slice(0, MAX_NOTES_LENGTH);
  if (patch.icon !== undefined) link.icon = patch.icon;
  if (patch.favicon_url !== undefined) link.favicon_url = sanitizeFaviconUrl(patch.favicon_url);
  return link;
}
