import { deleteStash, pruneEmptyStashes } from "./library";
import { createStash, nowMs, type Category, type Library, type Link } from "./model";

/** Query keys that only identify a campaign/referrer, not the page itself. */
const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "yclid",
  "_ga",
]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

/**
 * Conservative URL identity used only for grouping visible duplicates:
 * trim/case-normalize host, sort query parameters, drop fragments, default
 * ports and known tracking parameters. Never equates different schemes,
 * hosts, paths, or meaningful query values; there is no fuzzy matching.
 */
export function canonicalUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  url.hash = "";
  url.search = [...url.searchParams]
    .filter(([name]) => !isTrackingParam(name))
    .sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.href;
}

export interface DuplicatePathNode {
  name: string;
  is_system: boolean;
}

export interface DuplicateLinkEntry {
  link: Link;
  categoryId: string;
  categoryPath: DuplicatePathNode[];
  stashName: string | null;
}

export interface DuplicateGroup {
  /** Canonical URL shared by every entry in the group. */
  key: string;
  entries: DuplicateLinkEntry[];
}

export interface DuplicateCleanupResult {
  /** Number of duplicate groups found when the cleanup ran. */
  groups: number;
  /** One link kept in each group. */
  kept: number;
  /** Duplicate links moved to the trash stash. */
  removed: number;
  /** The single restorable trash entry, or null when there was nothing to clean. */
  trashEntryId: string | null;
}

/**
 * Group live links whose conservative canonical URL is exactly the same.
 * Links in the trash are not part of the library view. Order is deterministic:
 * larger groups first, then by canonical URL; entries stay in tree order.
 */
export function findDuplicateGroups(lib: Library): DuplicateGroup[] {
  const groups = new Map<string, DuplicateLinkEntry[]>();
  const stashNames = new Map(lib.stashes.map((stash) => [stash.id, stash.name] as const));
  const walk = (category: Category, parents: DuplicatePathNode[]): void => {
    const path = [...parents, { name: category.name, is_system: category.is_system }];
    for (const link of category.links) {
      const key = canonicalUrl(link.url);
      if (!key) continue;
      let entries = groups.get(key);
      if (!entries) {
        entries = [];
        groups.set(key, entries);
      }
      const stashName = link.stash_id ? (stashNames.get(link.stash_id) ?? null) : null;
      entries.push({ link, categoryId: category.id, categoryPath: path, stashName });
    }
    for (const child of category.categories) walk(child, path);
  };
  for (const category of lib.categories) walk(category, []);
  return [...groups]
    .filter(([, entries]) => entries.length > 1)
    .map(([key, entries]) => ({ key, entries }))
    .sort((a, b) => b.entries.length - a.entries.length || a.key.localeCompare(b.key));
}

/**
 * Keep the first link of every duplicate group and move all later entries to
 * Trash as one new stash. The whole selection is made from one snapshot of the
 * library, so a group with several extras contributes every extra exactly once.
 */
export function cleanupDuplicateLinks(
  lib: Library,
  name: string,
  at = nowMs(),
): DuplicateCleanupResult {
  const groups = findDuplicateGroups(lib);
  const duplicates = groups.flatMap((group) => group.entries.slice(1));
  if (duplicates.length === 0) {
    return { groups: groups.length, kept: groups.length, removed: 0, trashEntryId: null };
  }

  // Reuse the ordinary stash deletion path: it removes the links from their
  // original categories, records their origins and creates one trash entry.
  const stash = createStash(name.trim() || "Duplicate links", at);
  lib.stashes.unshift(stash);
  for (const { link } of duplicates) link.stash_id = stash.id;
  const entry = deleteStash(lib, stash.id, at);
  pruneEmptyStashes(lib);

  return {
    groups: groups.length,
    kept: groups.length,
    removed: duplicates.length,
    trashEntryId: entry.id,
  };
}
