import type { Category, Library, Link } from "./model";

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
