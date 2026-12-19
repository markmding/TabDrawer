import type { Category, Link, Stash } from "./model";

export interface SearchPathNode {
  name: string;
  is_system: boolean;
}

export interface SearchHit {
  link: Link;
  /** Ancestor chain with node identity, so callers can localize system names. */
  categoryPath: SearchPathNode[];
  stashName?: string;
}

export function searchLinks(
  lib: { categories: Category[]; stashes: Stash[] },
  query: string,
  limit = 200,
): SearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const stashNames = new Map(lib.stashes.map((stash) => [stash.id, stash.name]));
  const hits: SearchHit[] = [];
  const walk = (list: Category[], path: SearchPathNode[]): void => {
    for (const category of list) {
      const nextPath = [...path, { name: category.name, is_system: category.is_system }];
      for (const link of category.links) {
        if (!matches(link, needle)) continue;
        const stashName = link.stash_id ? stashNames.get(link.stash_id) : undefined;
        hits.push({
          link,
          categoryPath: nextPath,
          ...(stashName ? { stashName } : {}),
        });
      }
      walk(category.categories, nextPath);
    }
  };

  walk(lib.categories, []);
  hits.sort((a, b) => b.link.captured_at_ms - a.link.captured_at_ms);
  return hits.slice(0, limit);
}

function matches(link: Link, needle: string): boolean {
  return (
    link.title.toLowerCase().includes(needle) ||
    link.url.toLowerCase().includes(needle) ||
    (link.notes || "").toLowerCase().includes(needle)
  );
}
