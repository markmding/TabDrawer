import type { Category, Page } from "./model";

export interface SearchHit {
  page: Page;
  categoryPath: string[];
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
  const walk = (list: Category[], names: string[]): void => {
    for (const category of list) {
      const path = [...names, category.name];
      for (const page of category.pages) {
        if (matches(page, needle)) hits.push({ page, categoryPath: path });
      }
      for (const group of category.groups) {
        for (const page of group.pages) {
          if (matches(page, needle)) {
            hits.push({ page, categoryPath: path, groupName: group.name });
          }
        }
      }
      walk(category.categories, path);
    }
  };

  walk(lib.categories, []);
  hits.sort((a, b) => b.page.captured_at_ms - a.page.captured_at_ms);
  return hits.slice(0, limit);
}

function matches(page: Page, needle: string): boolean {
  return page.title.toLowerCase().includes(needle) || page.url.toLowerCase().includes(needle);
}
