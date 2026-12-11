import { DataError, createCategory, createGroup, createPage, nowMs, type Library } from "./model";
import { isRestorableUrl } from "./url";

export interface OneTabPageInput {
  title: string;
  url: string;
  favicon?: string;
}

export interface OneTabGroup {
  name: string;
  pages: OneTabPageInput[];
}

export interface OneTabParseResult {
  groups: OneTabGroup[];
  total: number;
  skipped: number;
}

export interface OneTabImportSummary {
  groups: number;
  pages: number;
  skipped: number;
}

export function parseOneTabText(
  text: string,
  nameFor: (index: number) => string,
): OneTabParseResult {
  const blocks = text.split(/\r?\n\s*\r?\n/);
  const groups: OneTabGroup[] = [];
  let total = 0;
  let skipped = 0;

  for (const block of blocks) {
    const pages: OneTabPageInput[] = [];
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      const separator = line.indexOf("|");
      const url = (separator >= 0 ? line.slice(0, separator) : line).trim();
      const title = separator >= 0 ? line.slice(separator + 1).trim() : "";

      if (!isRestorableUrl(url)) {
        skipped += 1;
        continue;
      }

      pages.push({ url, title: title || url });
      total += 1;
    }

    if (pages.length > 0) {
      groups.push({ name: nameFor(groups.length + 1), pages });
    }
  }

  return { groups, total, skipped };
}

export function importOneTabGroups(
  lib: Library,
  groups: OneTabGroup[],
  at = nowMs(),
  categoryName = `导入 ${new Date(at).toLocaleString()}`,
): OneTabImportSummary {
  if (!Array.isArray(groups)) throw new DataError("E_BAD_FILE");

  const category = createCategory(categoryName, { createdAt: at });
  let groupCount = 0;
  let pageCount = 0;
  let skipped = 0;

  for (const group of groups) {
    if (!group || !Array.isArray(group.pages)) continue;

    const pages = [];
    for (const page of group.pages) {
      if (!page || !isRestorableUrl(page.url)) {
        skipped += 1;
        continue;
      }
      pages.push(
        createPage({
          title: page.title || page.url,
          url: page.url,
          favicon: page.favicon,
          captured_at_ms: at,
        }),
      );
    }

    if (pages.length === 0) continue;
    category.groups.push(createGroup(group.name || "导入组", pages, at));
    groupCount += 1;
    pageCount += pages.length;
  }

  if (pageCount === 0) throw new DataError("E_IMPORT_EMPTY");
  lib.categories.push(category);
  return { groups: groupCount, pages: pageCount, skipped };
}
