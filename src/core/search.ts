import type { Category, Page } from "./model";

export interface SearchPathNode {
  name: string;
  is_system: boolean;
}

export interface SearchHit {
  page: Page;
  /** Ancestor chain with node identity, so callers can localize system names. */
  categoryPath: SearchPathNode[];
  groupName?: string;
}

export function searchPages(
  lib: { categories: Category[] },
  query: string,
  limit = 200,
): SearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const hits: SearchHit[] = [];
  const walk = (list: Category[], path: SearchPathNode[]): void => {
    for (const category of list) {
      const nextPath = [...path, { name: category.name, is_system: category.is_system }];
      for (const page of category.pages) {
        if (matches(page, needle)) hits.push({ page, categoryPath: nextPath });
      }
      for (const group of category.groups) {
        for (const page of group.pages) {
          if (matches(page, needle)) {
            hits.push({ page, categoryPath: nextPath, groupName: group.name });
          }
        }
      }
      walk(category.categories, nextPath);
    }
  };

  walk(lib.categories, []);
  hits.sort((a, b) => b.page.captured_at_ms - a.page.captured_at_ms);
  return hits.slice(0, limit);
}

function matches(page: Page, needle: string): boolean {
  return page.title.toLowerCase().includes(needle) || page.url.toLowerCase().includes(needle);
}
